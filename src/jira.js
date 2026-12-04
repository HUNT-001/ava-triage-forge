// Thin Jira REST v3 client on Forge's app identity.
import api, { route } from '@forge/api';

async function call(path, init = {}) {
  const res = await api.asApp().requestJira(path, {
    ...init,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Jira ${init.method || 'GET'} failed: ${res.status} ${body.slice(0, 300)}`);
  }
  return res.status === 204 ? null : res.json();
}

export async function createIssue({ projectKey, issueType, summary, description, labels }) {
  const out = await call(route`/rest/api/3/issue`, {
    method: 'POST',
    body: JSON.stringify({
      fields: { project: { key: projectKey }, issuetype: { name: issueType }, summary, description, labels },
    }),
  });
  return out.key;
}

export async function addComment(issueKey, body) {
  await call(route`/rest/api/3/issue/${issueKey}/comment`, { method: 'POST', body: JSON.stringify({ body }) });
}

// Fallback dedup when storage has no record (fresh install, cleared storage):
// the signature label is on every issue this app creates.
export async function findBySignatureLabel(projectKey, sig) {
  const jql = `project = "${projectKey}" AND labels = "ava-sig-${sig}" ORDER BY created ASC`;
  const out = await call(route`/rest/api/3/search/jql?jql=${jql}&fields=key&maxResults=1`);
  return out?.issues?.[0]?.key ?? null;
}
