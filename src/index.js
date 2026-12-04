// Forge entry points: the ingest web trigger and the Rovo agent's actions.
import { timingSafeEqual } from 'node:crypto';
import * as jira from './jira.js';
import * as store from './store.js';
import {
  TriageError, evidenceText, issueDescription, labels, parseReport, plan,
  recurrenceComment, summaryLine, findings,
} from './core/triage.js';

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

function authorised(request) {
  const expected = process.env.AVA_INGEST_TOKEN;
  const got = first(request.headers, 'x-ava-token');
  if (!expected || !got) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(String(got));
  return a.length === b.length && timingSafeEqual(a, b);
}

// POST <webtrigger-url>?run=<runId>   header x-ava-token, body = bug_report.json
export async function ingest(request) {
  try {
    if (!authorised(request)) return reply(401, { error: 'missing or wrong x-ava-token' });
    const projectKey = process.env.JIRA_PROJECT_KEY;
    if (!projectKey) return reply(500, { error: 'JIRA_PROJECT_KEY is not set (forge variables set)' });
    const issueType = process.env.JIRA_ISSUE_TYPE || 'Bug';

    const report = parseReport(request.body);
    const runId = first(request.queryParameters, 'run') || `run-${new Date().toISOString().slice(0, 19)}`;
    if (!/^[\w.:-]{1,80}$/.test(runId)) throw new TriageError('run id must be 1-80 chars of [A-Za-z0-9_.:-]');

    const sigs = findings(report, runId).map((f) => f.sig);
    const steps = plan(report, runId, await store.knownSignatures(sigs));
    const run = { runId, receivedAt: new Date().toISOString(), status: report.status, created: [], recurring: [] };

    for (const step of steps) {
      if (step.action === 'duplicate') continue;               // same run re-sent: nothing new
      const prev = step.issueKey ? await store.getSig(step.sig) : null;
      // If storage has no record (fresh install, cleared storage) Jira may
      // still track the bug: the signature label recovers it.
      let issueKey = step.issueKey || await jira.findBySignatureLabel(projectKey, step.sig);
      if (issueKey) {
        await jira.addComment(issueKey, recurrenceComment(step));
        run.recurring.push(issueKey);
      } else {
        issueKey = await jira.createIssue({
          projectKey, issueType, summary: summaryLine(step),
          description: issueDescription(step), labels: labels(step),
        });
        run.created.push(issueKey);
      }
      await store.recordFinding(step, issueKey, prev);
    }
    // A run may send several reports (one per comparison); keep them all.
    const prevRun = await store.getRun(runId);
    const merged = prevRun ? {
      ...run,
      created: [...new Set([...prevRun.created, ...run.created])],
      recurring: [...new Set([...prevRun.recurring, ...run.recurring])],
      status: prevRun.status === 'failed' ? 'failed' : run.status,
    } : run;
    await store.putRun(merged);
    return reply(200, { run: runId, created: run.created, recurring: run.recurring });
  } catch (e) {
    if (e instanceof TriageError) return reply(e.status, { error: e.message });
    console.error('ingest failed', e);
    return reply(500, { error: 'ingest failed; see forge logs' });
  }
}

// ---- Rovo actions --------------------------------------------------------
const issueKeyFrom = (payload) => String(payload?.issueKey || payload?.context?.jira?.issueKey || '').trim();

export async function getAvaBug(payload) {
  const key = issueKeyFrom(payload);
  if (!key) return 'Give me a Jira issue key, for example AVA-12.';
  const sig = await store.sigForIssue(key);
  if (!sig) return `${key} was not created by AVA Triage, so I have no verification evidence for it.`;
  return evidenceText(await store.getSig(sig));
}

export async function findSimilarAvaBugs(payload) {
  const key = issueKeyFrom(payload);
  const sig = key ? await store.sigForIssue(key) : null;
  if (!sig) return 'Give me the key of an issue AVA Triage created.';
  const me = await store.getSig(sig);
  const others = (await store.allSignatures()).filter((r) => r.sig !== sig);
  const sameInstr = others.filter((r) => r.mnemonic === me.mnemonic);
  const sameType = others.filter((r) => r.type === me.type && r.mnemonic !== me.mnemonic);
  const fmt = (r) => `${r.issueKey}: ${r.type} on ${r.mnemonic} (${r.field}), ${r.hits} hit(s) in ${r.runs.length} run(s)`;
  return [
    `${key} is ${me.type} on ${me.mnemonic}.`,
    sameInstr.length ? `Same instruction, different symptom (likely the same unit):\n${sameInstr.map(fmt).join('\n')}` : 'No other bugs on this instruction.',
    sameType.length ? `Same symptom on other instructions (possibly a shared path such as write-back or the LSU):\n${sameType.map(fmt).join('\n')}` : 'No other bugs of this type.',
  ].join('\n\n');
}

export async function avaRunSummary(payload) {
  const runId = String(payload?.runId || '').trim();
  if (!runId) return 'Give me a run id, for example run-2026-12-03.';
  const run = await store.getRun(runId);
  if (!run) return `No report has been received for run ${runId}.`;
  return [
    `Run ${runId} (received ${run.receivedAt}, comparator status ${run.status}).`,
    `New bugs: ${run.created.length ? run.created.join(', ') : 'none'}.`,
    `Recurring bugs: ${run.recurring.length ? run.recurring.join(', ') : 'none'}.`,
  ].join('\n');
}
