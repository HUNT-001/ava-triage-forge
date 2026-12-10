// Forge entry points: the ingest web trigger, the queue consumer, schema
// migrations, the admin page resolvers and the Rovo agent's actions.
import { checkToken, getConfig } from './config.js';
import { regressionsText, signoffText } from './core/answers.js';
import { RUN_ID_RE, TriageError, evidenceText } from './core/triage.js';
import * as db from './db.js';
import * as jira from './jira.js';
import { ingestReport } from './pipeline.js';
import { signoffStatus } from './signoff-data.js';

export { consume } from './consumer.js';
export { handler as adminResolver } from './resolvers.js';
export { handler as macroResolver } from './macro.js';
export { handler as issueResolver, contextStatus } from './issue.js';

const reply = (statusCode, obj) => ({
  statusCode,
  headers: { 'Content-Type': ['application/json'] },
  body: JSON.stringify(obj),
});

// Web trigger headers and query parameters arrive as arrays of values.
const first = (bag, name) => {
  if (!bag) return undefined;
  const v = bag[name] ?? bag[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

// POST <webtrigger-url>?run=<runId>   header x-ava-token, body = bug_report.json
// Validates and enqueues, then answers 202; the consumer does the Jira work.
export async function ingest(request) {
  try {
    if (request.method && request.method !== 'POST') return reply(405, { error: 'POST a bug_report.json' });
    if (!(await checkToken(first(request.headers, 'x-ava-token')))) {
      return reply(401, { error: 'missing or wrong x-ava-token' });
    }
    const runId = first(request.queryParameters, 'run') || undefined;
    const out = await ingestReport(request.body, runId);
    return reply(202, { ...out, status: 'queued' });
  } catch (e) {
    if (e instanceof TriageError) return reply(e.status, { error: e.message });
    console.error('ingest failed', e);
    return reply(500, { error: 'ingest failed; see forge logs' });
  }
}

// Lifecycle trigger: apply the schema as soon as the app is installed or
// upgraded. Every other entry point also applies it lazily.
export async function migrate() {
  const deadline = Date.now() + 45_000;
  for (;;) {
    try {
      console.log('migrations applied:', await db.ensureSchema());
      return;
    } catch (e) {
      if (Date.now() > deadline) throw e;
      console.warn('migration attempt failed, retrying', e.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

// ---- Rovo actions and MCP tools ------------------------------------------
// They read the app's own storage, so first check that the person asking can
// see the issue, or the AVA project, in Jira.
const NO_ACCESS = 'You do not have access to this in Jira, so I cannot show its verification data.';

async function canSeeProject() {
  const { projectKey } = await getConfig();
  return Boolean(projectKey) && jira.userCanSeeProject(projectKey);
}

const issueKeyFrom = (payload) => String(payload?.issueKey || payload?.context?.jira?.issueKey || '').trim();

const fmt = (r) => `${r.issueKey}: ${r.type} on ${r.mnemonic} (${r.field}), ${r.hits} hit(s), ${r.state}`;

export async function getAvaBug(payload) {
  const key = issueKeyFrom(payload);
  if (!key) return 'Give me a Jira issue key, for example AVA-12.';
  if (!(await jira.userCanSee(key))) return NO_ACCESS;
  await db.ensureSchema();
  const f = await db.findingForIssue(key);
  if (!f) return `${key} was not created by AVA Triage, so I have no verification evidence for it.`;
  const recent = (await db.recentOccurrences(f.sig)).map((o) => ({
    runId: o.run_id, step: o.step, pc: o.pc, disasm: o.disasm, instr: o.instr,
    rtl: o.rtl_value, iss: o.iss_value, description: o.description,
  }));
  return evidenceText({ ...f, runs: await db.runsForSig(f.sig), recent });
}

export async function findSimilarAvaBugs(payload) {
  const key = issueKeyFrom(payload);
  if (!key) return 'Give me the key of an issue AVA Triage created.';
  if (!(await jira.userCanSee(key))) return NO_ACCESS;
  await db.ensureSchema();
  const me = await db.findingForIssue(key);
  if (!me) return 'Give me the key of an issue AVA Triage created.';
  const others = (await db.allFindings()).filter((r) => r.sig !== me.sig);
  const sameInstr = others.filter((r) => r.mnemonic === me.mnemonic);
  const sameType = others.filter((r) => r.type === me.type && r.mnemonic !== me.mnemonic);
  return [
    `${key} is ${me.type} on ${me.mnemonic} (${me.state}).`,
    sameInstr.length ? `Same instruction, different symptom (likely the same unit):\n${sameInstr.map(fmt).join('\n')}` : 'No other bugs on this instruction.',
    sameType.length ? `Same symptom on other instructions (possibly a shared path such as write-back or the LSU):\n${sameType.map(fmt).join('\n')}` : 'No other bugs of this type.',
  ].join('\n\n');
}

export async function avaRunSummary(payload) {
  const runId = String(payload?.runId || '').trim();
  if (!runId) return 'Give me a run id, for example run-2026-12-03.';
  if (!(await canSeeProject())) return NO_ACCESS;
  await db.ensureSchema();
  const run = await db.getRun(runId);
  if (!run) return `No report has been received for run ${runId}.`;
  const f = await db.runFindings(runId);
  const list = (rows) => (rows.length ? rows.map((r) => `${r.issue_key} (${r.type} on ${r.mnemonic})`).join(', ') : 'none');
  return [
    `Run ${runId}: ${run.reports} test(s), received ${run.received_at}, comparator status ${run.status}.`,
    `New bugs: ${list(f.new)}.`,
    `Recurring bugs: ${list(f.recurring)}.`,
    `Regressed bugs: ${list(f.regressed)}.`,
    `Fixed in this run: ${list(f.fixed)}.`,
  ].join('\n');
}

// An optional run id: undefined when not given, null when it is not one.
const optionalRunId = (payload) => {
  const id = String(payload?.runId || '').trim();
  if (!id) return undefined;
  return RUN_ID_RE.test(id) ? id : null;
};

export async function avaSignoffStatus(payload) {
  const runId = optionalRunId(payload);
  if (runId === null) return 'That is not a run id. Leave it empty for the latest run.';
  if (!(await canSeeProject())) return NO_ACCESS;
  const status = await signoffStatus(runId);
  if (status) return signoffText(status);
  return runId ? `No report has been received for run ${runId}.` : 'AVA Triage has not received a run yet.';
}

export async function avaRegressions(payload) {
  const runId = optionalRunId(payload);
  if (runId === null) return 'That is not a run id. Leave it empty for all recent regressions.';
  if (!(await canSeeProject())) return NO_ACCESS;
  await db.ensureSchema();
  return regressionsText(await db.regressions(runId), runId);
}
