// Per-install config in KVS, set from the Jira admin page.
//   config        -> { projectKey, projectId, projectName, issueTypeId, issueTypeName, spaceId, spaceKey, spaceName }
//   token-meta    -> { createdAt, last4 }
//   secret ingest-token -> the token itself (kvs.setSecret, never returned by queries)
// Forge variables JIRA_PROJECT_KEY / JIRA_ISSUE_TYPE / AVA_INGEST_TOKEN still
// work as a development override when nothing is configured.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { kvs } from '@forge/kvs';

const TOKEN_SECRET = 'ingest-token';

export async function getConfig() {
  const c = (await kvs.get('config')) || {};
  if (!c.projectKey && process.env.JIRA_PROJECT_KEY) {
    return { ...c, projectKey: process.env.JIRA_PROJECT_KEY, issueTypeName: process.env.JIRA_ISSUE_TYPE || 'Bug', fromEnv: true };
  }
  return c;
}

export async function saveConfig(patch) {
  const c = (await kvs.get('config')) || {};
  const next = { ...c, ...patch, updatedAt: new Date().toISOString() };
  await kvs.set('config', next);
  return next;
}

export const tokenMeta = () => kvs.get('token-meta');

// New random token; the old one stops working at once. Returned only here.
export async function rotateToken() {
  const token = `ava_${randomBytes(24).toString('base64url')}`;
  await kvs.setSecret(TOKEN_SECRET, token);
  const meta = { createdAt: new Date().toISOString(), last4: token.slice(-4) };
  await kvs.set('token-meta', meta);
  return { token, ...meta };
}

const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

export async function checkToken(got) {
  if (!got) return false;
  const stored = await kvs.getSecret(TOKEN_SECRET);
  if (stored) return same(stored, got);
  const dev = process.env.AVA_INGEST_TOKEN;   // only until a token is generated
  return Boolean(dev) && same(dev, got);
}
