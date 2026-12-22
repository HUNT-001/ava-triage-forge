// Thin Jira REST v3 client on Forge's app identity, with 429 backoff.
import api, { route } from '@forge/api';
import { pickDone } from './core/lifecycle.js';
import { backoffSeconds } from './core/retry.js';
import { PROPERTY_KEY, avaProperty } from './core/triage.js';

// Still rate limited after the in-process retries: the queue consumer turns
// this into an InvocationError so the platform retries the event later.
export class RateLimited extends Error {
  constructor(retryAfter) { super(`Jira rate limited; retry after ${retryAfter}s`); this.retryAfter = retryAfter; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_TRIES = 4;

async function call(path, init = {}, as = api.asApp()) {
  for (let attempt = 0; ; attempt++) {
    const res = await as.requestJira(path, {
      ...init,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers || {}) },
    });
    if (res.status === 429 || res.status === 503) {
      const wait = backoffSeconds(attempt, res.headers.get('retry-after'));
      if (attempt + 1 >= MAX_TRIES) throw new RateLimited(Math.ceil(Math.max(wait, 5)));
      await sleep(wait * 1000);
      continue;
    }
    if (!res.ok) {
      const body = await res.text();
      const error = new Error(`Jira ${init.method || 'GET'} failed: ${res.status} ${body.slice(0, 300)}`);
      error.status = res.status;
      throw error;
    }
    return res.status === 204 ? null : res.json().catch(() => null);
  }
}

export async function createIssue({ projectKey, issueTypeId, issueTypeName, summary, description, labels, finding, ci = null }) {
  const out = await call(route`/rest/api/3/issue`, {
    method: 'POST',
    body: JSON.stringify({
      fields: {
        project: { key: projectKey },
        issuetype: issueTypeId ? { id: issueTypeId } : { name: issueTypeName || 'Bug' },
        summary, description, labels,
      },
      properties: [{ key: PROPERTY_KEY, value: avaProperty(finding, ci) }],
    }),
  });
  return out.key;
}

export async function addComment(issueKey, body) {
  await call(route`/rest/api/3/issue/${issueKey}/comment`, { method: 'POST', body: JSON.stringify({ body }) });
}

export async function setAvaProperty(issueKey, finding, ci = null) {
  await call(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`, {
    method: 'PUT', body: JSON.stringify(avaProperty(finding, ci)),
  });
}

// Undo what makes an issue match a signature. A deleted issue is fine.
export async function detachAvaIssue(issueKey, sig) {
  const ignoreMissing = (e) => { if (e.status !== 404) throw e; };
  await call(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`, { method: 'DELETE' }).catch(ignoreMissing);
  await call(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT', body: JSON.stringify({ update: { labels: [{ remove: `ava-sig-${sig}` }] } }),
  }).catch(ignoreMissing);
}

async function firstKey(jql) {
  const out = await call(route`/rest/api/3/search/jql?jql=${jql}&fields=key&maxResults=1`);
  return out?.issues?.[0]?.key ?? null;
}

// Dedup when SQL has no record (fresh install, cleared storage): the issue
// property first (indexed by jira:entityProperty), then the signature label
// that older issues carry.
export async function findAvaIssue(projectKey, sig) {
  if (!/^[0-9a-f]{12}$/.test(sig)) throw new Error(`bad signature ${sig}`);
  return (await firstKey(`project = "${projectKey}" AND issue.property[${PROPERTY_KEY}].sig = "${sig}" ORDER BY created ASC`))
    ?? firstKey(`project = "${projectKey}" AND labels = "ava-sig-${sig}" ORDER BY created ASC`);
}

// Move a done issue back to a To Do or In Progress status, if the workflow
// allows it. Returns the status name it moved to, or null.
export async function reopen(issueKey) {
  const issue = await call(route`/rest/api/3/issue/${issueKey}?fields=status`);
  if (issue?.fields?.status?.statusCategory?.key !== 'done') return null;
  const { transitions = [] } = await call(route`/rest/api/3/issue/${issueKey}/transitions`);
  const t = transitions.find((x) => x.to?.statusCategory?.key === 'new')
    ?? transitions.find((x) => x.to?.statusCategory?.key === 'indeterminate');
  if (!t) return null;
  await call(route`/rest/api/3/issue/${issueKey}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: t.id } }) });
  return t.to.name;
}

// Move an issue to a done status, if the workflow allows it. Returns the status
// name it moved to, or null (already done, or no way to a done status from here).
export async function resolve(issueKey) {
  const issue = await call(route`/rest/api/3/issue/${issueKey}?fields=status`);
  if (issue?.fields?.status?.statusCategory?.key === 'done') {
    console.info(`${issueKey} is already done, left as it is`);
    return null;
  }
  const { transitions = [] } = await call(route`/rest/api/3/issue/${issueKey}/transitions`);
  const t = pickDone(transitions);
  if (!t) {
    console.info(`${issueKey}: no transition to a done status from ${issue?.fields?.status?.name}`);
    return null;
  }
  await call(route`/rest/api/3/issue/${issueKey}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: t.id } }) });
  return t.to.name;
}

export async function siteUrl() {
  return (await call(route`/rest/api/3/serverInfo`)).baseUrl;
}

// ---- issue panel -------------------------------------------------------------
export async function userCanSee(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=key`, {
    headers: { Accept: 'application/json' },
  });
  return res.ok;
}

export async function userCanSeeProject(projectKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/project/${projectKey}`, {
    headers: { Accept: 'application/json' },
  });
  return res.ok;
}

// ---- admin page --------------------------------------------------------------
export async function searchProjects(query = '') {
  const out = await call(route`/rest/api/3/project/search?maxResults=50&orderBy=name&query=${query}`);
  return (out?.values || []).map((p) => ({ id: p.id, key: p.key, name: p.name }));
}

// Bug if the project has it, else Task. Sub-tasks never qualify.
export async function pickIssueType(projectKey) {
  const out = await call(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=100`);
  const types = (out?.issueTypes || out?.values || []).filter((t) => !t.subtask);
  const byName = (n) => types.find((t) => t.name.toLowerCase() === n);
  const chosen = byName('bug') || byName('task');
  return { chosen: chosen ? { id: chosen.id, name: chosen.name } : null, available: types.map((t) => t.name) };
}

// The global page is open to anyone with its URL, so every resolver asks.
export async function isJiraAdmin() {
  const out = await call(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, {}, api.asUser());
  return out?.permissions?.ADMINISTER?.havePermission === true;
}

// Saved filters, owned by the person who presses the button. A filter that already
// exists (same name, same owner) is kept as it is. Shared with the project when we
// know its id, so the engineers it is for can open them.
export async function ensureFilters(defs, projectId) {
  const as = api.asUser();
  const mine = await call(route`/rest/api/3/filter/my?maxResults=200`, {}, as);
  const have = new Map((Array.isArray(mine) ? mine : mine?.values || []).map((f) => [f.name, f.id]));
  const out = [];
  for (const d of defs) {
    if (have.has(d.name)) {
      out.push({ name: d.name, id: have.get(d.name), created: false });
      continue;
    }
    const body = { name: d.name, description: d.description, jql: d.jql };
    if (projectId) body.sharePermissions = [{ type: 'project', project: { id: String(projectId) } }];
    let made;
    try {
      made = await call(route`/rest/api/3/filter`, { method: 'POST', body: JSON.stringify(body) }, as);
    } catch (e) {
      if (!body.sharePermissions) throw e;
      delete body.sharePermissions;
      made = await call(route`/rest/api/3/filter`, { method: 'POST', body: JSON.stringify(body) }, as);
    }
    out.push({ name: d.name, id: made.id, created: true });
  }
  return out;
}

// Confluence spaces, when the app is also installed on Confluence (M3).
export async function listSpaces() {
  try {
    const res = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?limit=100&sort=name`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { available: false, reason: `Confluence answered ${res.status}` };
    const out = await res.json();
    return { available: true, spaces: (out.results || []).map((s) => ({ id: s.id, key: s.key, name: s.name })) };
  } catch (e) {
    return { available: false, reason: e.message };
  }
}

// ---- the write tool ------------------------------------------------------------
// Links run as the invoking user, so Jira's own link permission applies.
export async function linkIssues(a, b, comment) {
  const as = api.asUser();
  const have = await call(route`/rest/api/3/issue/${a}?fields=issuelinks`, {}, as);
  const linked = (have?.fields?.issuelinks || []).some((l) => l.inwardIssue?.key === b || l.outwardIssue?.key === b);
  if (linked) return { created: false };
  const types = (await call(route`/rest/api/3/issueLinkType`, {}, as))?.issueLinkTypes || [];
  const type = types.find((t) => t.name === 'Relates') || types[0];
  if (!type) throw new Error('This site has no issue link types.');
  await call(route`/rest/api/3/issueLink`, {
    method: 'POST',
    body: JSON.stringify({ type: { name: type.name }, inwardIssue: { key: a }, outwardIssue: { key: b }, comment: { body: comment } }),
  }, as);
  return { created: true };
}
