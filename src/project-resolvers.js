// Resolvers for the AVA Dashboard on a Jira project page. Engineers do not need to be
// Jira administrators: they need access to the project where AVA files its bugs.
import ResolverModule from '@forge/resolver';
import { getConfig } from './config.js';
import { projectPageAccess } from './core/gate.js';
import * as jira from './jira.js';
import { bugDetail, loadOverview } from './resolvers.js';

const Resolver = ResolverModule.default ?? ResolverModule;
const resolver = new Resolver();

async function requireProjectAccess(context) {
  const config = await getConfig();
  const access = projectPageAccess(config.projectKey, context?.extension?.project?.key);
  if (!access.ok) throw new Error(access.reason);
  // Read as the user: Jira says no unless they can browse the project.
  if (!(await jira.userCanSeeProject(config.projectKey))) {
    throw new Error(`You need access to project ${config.projectKey} to see AVA results.`);
  }
  return config;
}

resolver.define('getOverview', async ({ context }) => loadOverview(await requireProjectAccess(context)));

resolver.define('getBugDetail', async ({ payload, context }) => {
  await requireProjectAccess(context);
  return bugDetail(payload?.sig);
});

export const handler = resolver.getDefinitions();
