// Backend for the issue panel and the issue context.
import ResolverModule from '@forge/resolver';
import { STATE_LOZENGE, evidenceView } from './core/panel.js';
import * as db from './db.js';
import * as jira from './jira.js';

const Resolver = ResolverModule.default ?? ResolverModule;
const resolver = new Resolver();

resolver.define('getEvidence', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  // The data is read as the app, so first check that this user can see the issue.
  if (!issueKey || !(await jira.userCanSee(issueKey))) return { found: false };
  await db.ensureSchema();
  const finding = await db.findingForIssue(issueKey);
  if (!finding) return { found: false };
  const [latest, seen, events, span] = await Promise.all([
    db.latestOccurrence(finding.sig), db.seenRuns(finding.sig), db.eventsForSig(finding.sig), db.occurrenceSpan(finding.sig),
  ]);
  return evidenceView({ finding, latest, seen, events, span });
});

export const handler = resolver.getDefinitions();

// Lozenge on the collapsed issue context: the finding's state and hit count.
export async function contextStatus(payload) {
  const issueKey = payload?.extension?.issue?.key;
  if (!issueKey) return {};
  await db.ensureSchema();
  const f = await db.findingForIssue(issueKey);
  const state = f && STATE_LOZENGE[f.state];
  if (!state) return {};
  return { status: { type: 'lozenge', value: { label: `${state.label} · ${f.hits}`, type: state.type } } };
}
