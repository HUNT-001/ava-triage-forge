// Writes one sign-off page per run into the space picked on the admin page.
// Jira keeps working if Confluence is not connected or the space is gone.
import api, { route } from '@forge/api';
import { pageBody, pageTitle } from './core/signoff.js';
import * as db from './db.js';
import * as jira from './jira.js';

async function call(path, init = {}) {
  const res = await api.asApp().requestConfluence(path, {
    ...init, headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  });
  // Worth another try later: the queue retries the event.
  if (res.status === 429 || res.status === 503) throw new jira.RateLimited(30);
  if (!res.ok) {
    const error = new Error(`Confluence ${init.method || 'GET'} failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
    error.status = res.status;
    throw error;
  }
  return res.json();
}

const orNull = (e) => { if (e.status === 404) return null; throw e; };

// The page already written for this run, if it still exists.
async function existingPage(pageId, spaceId, title) {
  if (pageId) {
    const page = await call(route`/wiki/api/v2/pages/${pageId}`).catch(orNull);
    if (page && page.status === 'current' && page.spaceId === spaceId) return page;
  }
  // Same title left over from before a data reset, or a retried create.
  const found = await call(route`/wiki/api/v2/spaces/${spaceId}/pages?title=${title}&status=current&limit=1`);
  const id = found.results?.[0]?.id;
  return id ? call(route`/wiki/api/v2/pages/${id}`) : null;
}

export async function publishSignoff(runId, config) {
  if (!config.spaceId) return null;
  const run = await db.getRun(runId);
  if (!run) return null;
  const [groups, all, tests, siteUrl] = await Promise.all([
    db.runFindings(runId), db.allFindings(1000), db.allTests(), jira.siteUrl(),
  ]);
  const shape = (rows) => rows.map((r) => all.find((f) => f.sig === r.sig)).filter(Boolean);
  const title = pageTitle(runId);
  const value = pageBody({
    runId, receivedAt: run.received_at, testCount: run.reports, siteUrl, tests,
    groups: Object.fromEntries(Object.entries(groups).map(([k, rows]) => [k, shape(rows)])),
    open: all.filter((f) => f.state !== 'fixed'),
    updatedAt: new Date().toISOString(),
  });
  const body = { representation: 'storage', value };
  const page = await existingPage(run.confluence_page_id, config.spaceId, title);
  const saved = page
    ? await call(route`/wiki/api/v2/pages/${page.id}`, {
      method: 'PUT',
      body: JSON.stringify({ id: page.id, status: 'current', title, body, version: { number: page.version.number + 1 } }),
    })
    : await call(route`/wiki/api/v2/pages`, {
      method: 'POST', body: JSON.stringify({ spaceId: config.spaceId, status: 'current', title, body }),
    });
  await db.setRunPage(runId, saved.id);
  console.log(`run ${runId}: sign-off page ${saved.id} ${page ? 'updated' : 'created'}`);
  return saved.id;
}
