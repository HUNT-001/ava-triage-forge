// Pure planning for the ingest web trigger and the queue consumer.
// The web trigger turns one report into compact queue events; the consumer
// decides per event what happens in Jira. No Forge calls here.
import { findings, reportComplete, testKey } from './triage.js';

// Async events: 50 events and 200 KB per push, 100 KB per event for a
// consumer with a long timeout. Stay well under both.
export const MAX_EVENTS_PER_PUSH = 50;
export const MAX_PUSH_BYTES = 180_000;
export const MAX_EVENT_BYTES = 90_000;
// Occurrences kept per finding per report. hits still counts all of them.
export const MAX_EVIDENCE_PER_EVENT = 5;

const size = (o) => Buffer.byteLength(JSON.stringify(o));

// Make a finding event fit: fewer occurrences first, then no context windows.
function fit(event, maxBytes) {
  if (size(event) <= maxBytes) return event;
  const f = event.finding;
  let evidence = f.evidence.slice(0, 1);
  let out = { ...event, finding: { ...f, evidence } };
  if (size(out) <= maxBytes) return out;
  evidence = evidence.map((e) => ({ ...e, context: [] }));
  out = { ...event, finding: { ...f, evidence } };
  if (size(out) <= maxBytes) return out;
  evidence = evidence.map((e) => ({ ...e, rtlEntry: null, issEntry: null, description: String(e.description).slice(0, 500) }));
  return { ...event, finding: { ...f, evidence } };
}

// One event per distinct signature, plus one 'test' event that carries
// everything needed to decide fixes (the full list of signatures seen).
export function reportEvents(report, runId, { maxEventBytes = MAX_EVENT_BYTES } = {}) {
  const test = testKey(report);
  const fs = findings(report, runId);
  const events = fs.map((f) => fit({
    kind: 'finding', runId, testKey: test, ...(report.ci ? { ci: report.ci } : {}),
    finding: {
      sig: f.sig, type: f.type, field: f.field, mnemonic: f.mnemonic,
      hits: f.evidence.length, evidence: f.evidence.slice(0, MAX_EVIDENCE_PER_EVENT),
    },
  }, maxEventBytes));
  events.push({
    kind: 'test', runId, testKey: test, passed: report.passed === true && fs.length === 0,
    complete: reportComplete(report), status: report.status, sigs: fs.map((f) => f.sig),
    reprocmd: report.reprocmd ?? null, rtlLog: report.rtl_log ?? null,
    ...(report.ci ? { ci: report.ci } : {}),
  });
  return { testKey: test, events };
}

// A stable name for an event inside its report, so a redelivery is recognised.
export const eventKey = (e) => (e.kind === 'finding' ? `f:${e.finding.sig}` : 'test');

// Split events into pushes that respect the count and size limits.
export function batches(events, { maxCount = MAX_EVENTS_PER_PUSH, maxBytes = MAX_PUSH_BYTES } = {}) {
  const out = [];
  let cur = [];
  let bytes = 0;
  for (const e of events) {
    const b = size(e) + 64;
    if (cur.length && (cur.length >= maxCount || bytes + b > maxBytes)) {
      out.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(e);
    bytes += b;
  }
  if (cur.length) out.push(cur);
  return out;
}

// What to do with one finding event.
//   known: the stored finding { issueKey, state, lastRunId, fixedRunId } or null
//   seenForTest: this test already reported this signature in this run
// Returns one of:
//   create      first time this signature is seen
//   duplicate   the same report was delivered or sent again: nothing to do
//   occurrence  another test hit it in this run: record it, no new comment
//   recur       seen again in a later run: comment
//   regress     it was fixed and is back: reopen and comment
//   unfix       another test of this same run still shows it after one test
//               ran clean: withdraw the fixed state, comment
export function planFinding(runId, known, seenForTest) {
  if (!known) return 'create';
  if (seenForTest) return 'duplicate';
  if (known.state === 'fixed') return known.fixedRunId === runId ? 'unfix' : 'regress';
  if (known.lastRunId === runId) return 'occurrence';
  return 'recur';
}

// The state a finding ends in after an action.
export function nextState(action, known) {
  if (action === 'create') return 'open';
  if (action === 'regress') return 'regressed';
  if (action === 'unfix') return 'open';
  return known?.state ?? 'open';
}

// Which run counter an action bumps.
export const OUTCOME = { create: 'new', recur: 'recurring', regress: 'regressed' };

// Which findings a test event fixes.
//   test: the 'test' event ({ complete, sigs })
//   prior: open or regressed findings this test showed before [{ sig, issueKey }]
//   presentElsewhere: signatures another test still shows in its latest run,
//                     or that any test showed in this run
// A finding is fixed only if this test ran to the end without it and no other
// test still shows it. A test that did not run proves nothing.
export function planFixes(test, prior, presentElsewhere) {
  if (!test.complete) return [];
  const now = new Set(test.sigs);
  return prior.filter((p) => !now.has(p.sig) && !presentElsewhere.has(p.sig));
}

// What the status endpoint says about one run, from its stored row.
//   pending: tests of the run that still have queue events waiting
// `known` is the bugs this run hit that were already open before it.
// At most MAX_STATUS_ISSUES keys are listed; `truncated: true` says there were more.
export const MAX_STATUS_ISSUES = 100;
export function runStatusBody(run, { pending = 0, issues = [] } = {}) {
  const n = (v) => Number(v ?? 0);
  return {
    run: run.run_id,
    state: pending > 0 ? 'queued' : 'processed',
    new: n(run.new_count), known: n(run.recurring_count), regressed: n(run.regressed_count), fixed: n(run.fixed_count),
    issues: issues.slice(0, MAX_STATUS_ISSUES),
    ...(issues.length > MAX_STATUS_ISSUES ? { truncated: true } : {}),
  };
}

// The transition that closes a fixed bug. A workflow can have several statuses in the
// done category (Done, Released, Won't do), so the plain closing ones come first.
export function pickDone(transitions = []) {
  const done = transitions.filter((t) => t.to?.statusCategory?.key === 'done');
  for (const name of ['done', 'closed', 'resolved', 'fixed']) {
    const t = done.find((x) => String(x.to.name).toLowerCase() === name);
    if (t) return t;
  }
  return done.length === 1 ? done[0] : null;
}
