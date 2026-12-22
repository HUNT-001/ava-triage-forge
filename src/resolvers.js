// Resolvers for the setup UI (Jira admin page and global page).
// @forge/resolver is CommonJS (exports.default); the Forge ESM bundle hands back the
// namespace object, so take .default when it is there.
import ResolverModule from '@forge/resolver';
const Resolver = ResolverModule.default ?? ResolverModule;
import { webTrigger } from '@forge/api';
import { avaFilters } from './core/filters.js';
import { getConfig, rotateToken, saveConfig, tokenMeta } from './config.js';
import { countStates, impact, withProgress } from './core/admin.js';
import { nextStep, storyReports, storyRunId } from './core/story.js';
import { TriageError } from './core/triage.js';
import * as db from './db.js';
import * as jira from './jira.js';
import { resetDemoData } from './reset.js';
import { defaultRunId, ingestReport } from './pipeline.js';
import { SAMPLE_REPORTS } from './samples.js';

const resolver = new Resolver();

async function requireAdmin() {
  if (!(await jira.isJiraAdmin())) throw new Error('Only Jira administrators can view or change AVA Triage settings.');
}

// Runs, bug counts and the bug list, for the admin page and the dashboard.
export async function loadOverview(config) {
  let runs = [];
  let states = countStates();
  let bugs = [];
  let totals = { occurrences: 0, tests: 0 };
  try {
    await db.ensureSchema();
    runs = await db.recentRuns(10);
    const issues = await db.issuesForRuns(runs.map((r) => r.run_id));
    runs = runs.map((r) => ({ ...r, issues: issues[r.run_id] || [] }));
    // Only the newest runs can still be queued; one cheap query each.
    const pending = Object.fromEntries(await Promise.all(
      runs.slice(0, 3).map(async (r) => [r.run_id, await db.pendingTests(r.run_id)]),
    ));
    runs = withProgress(runs, pending, { spaceConfigured: Boolean(config.spaceId) });
    const found = await db.allFindings();
    states = countStates(found);
    totals = await db.occurrenceTotals();
    bugs = found.map((f) => ({ sig: f.sig, key: f.issueKey, type: f.type, mnemonic: f.mnemonic, state: f.state, hits: f.hits }));
  } catch (e) {
    console.warn('could not read runs', e.message);
  }
  return { runs, states, bugs, impact: impact(totals, bugs.length) };
}

resolver.define('getState', async () => {
  await requireAdmin();
  const [config, token, url, spaces] = await Promise.all([
    getConfig(), tokenMeta(), webTrigger.getUrl('ava-ingest'), jira.listSpaces(),
  ]);
  const { runs, states, bugs } = await loadOverview(config);
  return { config, token: token || null, url, spaces, runs, states, bugs };
});

// The dashboard page gets the same numbers but never the token or the web trigger URL.
resolver.define('getOverview', async () => {
  await requireAdmin();
  return loadOverview(await getConfig());
});

// Everything stored about one bug, for the dashboard's detail panel.
export async function bugDetail(sigIn) {
  const sig = String(sigIn ?? '');
  if (!/^[0-9a-f]{12}$/.test(sig)) throw new Error('Unknown bug.');
  const finding = await db.getFinding(sig);
  if (!finding) throw new Error('Unknown bug.');
  const [events, occurrences, span] = await Promise.all([db.eventsForSig(sig), db.recentOccurrences(sig, 3), db.occurrenceSpan(sig)]);
  return { finding, events, occurrences, span };
}

resolver.define('getBugDetail', async ({ payload }) => {
  await requireAdmin();
  return bugDetail(payload?.sig);
});

resolver.define('searchProjects', async ({ payload }) => {
  await requireAdmin();
  return jira.searchProjects(String(payload?.query || '').slice(0, 80));
});

resolver.define('saveProject', async ({ payload }) => {
  await requireAdmin();
  const projects = await jira.searchProjects(String(payload.projectKey));
  const p = projects.find((x) => x.key === payload.projectKey);
  if (!p) throw new Error(`Project ${payload.projectKey} not found`);
  const { chosen, available } = await jira.pickIssueType(p.key);
  if (!chosen) {
    return { ok: false, error: `${p.key} has neither a Bug nor a Task issue type (it has: ${available.join(', ') || 'none'}).` };
  }
  const config = await saveConfig({
    projectKey: p.key, projectId: p.id, projectName: p.name, issueTypeId: chosen.id, issueTypeName: chosen.name,
  });
  return { ok: true, config };
});

resolver.define('saveSpace', async ({ payload }) => {
  await requireAdmin();
  const s = payload?.space;
  const config = await saveConfig(s ? { spaceId: s.id, spaceKey: s.key, spaceName: s.name } : { spaceId: null, spaceKey: null, spaceName: null });
  return { ok: true, config };
});

resolver.define('saveAutoClose', async ({ payload }) => {
  await requireAdmin();
  return { ok: true, config: await saveConfig({ autoClose: payload?.on === true }) };
});

resolver.define('createFilters', async () => {
  await requireAdmin();
  const config = await getConfig();
  if (!config.projectKey) return { ok: false, error: 'Pick a project first.' };
  return { ok: true, filters: await jira.ensureFilters(avaFilters(config.projectKey), config.projectId) };
});

resolver.define('rotateToken', async () => {
  await requireAdmin();
  return rotateToken();
});

// The sample runs through ingestReport, the same path as a real AVA post.
resolver.define('loadSample', async () => {
  await requireAdmin();
  const runId = `sample-${defaultRunId().slice(4)}`;
  try {
    const results = [];
    for (const r of SAMPLE_REPORTS) results.push(await ingestReport(JSON.stringify(r), runId));
    return { ok: true, run: runId, reports: results.length, findings: results.reduce((n, r) => n + r.findings, 0) };
  } catch (e) {
    if (e instanceof TriageError) return { ok: false, error: e.message };
    throw e;
  }
});

// One step of the demo story (found, fixed, regressed), through the real ingest path.
resolver.define('loadStory', async () => {
  await requireAdmin();
  const step = nextStep(await db.recentRuns(1));
  const runId = storyRunId(step, defaultRunId().slice(4));
  try {
    const results = [];
    for (const r of storyReports(step, SAMPLE_REPORTS)) results.push(await ingestReport(JSON.stringify(r), runId));
    return { ok: true, run: runId, step, reports: results.length, findings: results.reduce((n, r) => n + r.findings, 0) };
  } catch (e) {
    if (e instanceof TriageError) return { ok: false, error: e.message };
    throw e;
  }
});

resolver.define('resetDemoData', async () => {
  await requireAdmin();
  return resetDemoData();
});

export const handler = resolver.getDefinitions();
