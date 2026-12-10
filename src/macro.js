// Backend for the "AVA sign-off" Confluence macro.
import ResolverModule from '@forge/resolver';
import { RUN_ID_RE } from './core/triage.js';
import { signoffStatus } from './signoff-data.js';

const Resolver = ResolverModule.default ?? ResolverModule;
const resolver = new Resolver();

resolver.define('getSignoff', async ({ payload }) => {
  const runId = String(payload?.runId || '').trim();
  if (runId && !RUN_ID_RE.test(runId)) return { found: false, runId };
  const status = await signoffStatus(runId || undefined);
  return status ? { found: true, ...status } : { found: false, runId };
});

export const handler = resolver.getDefinitions();
