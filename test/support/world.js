// An in-memory stand-in for Forge SQL, Jira and Confluence, so the real
// ingest path and the real queue consumer run under `node --test`.
// The fake database follows the semantics of src/db.js (upserts, INSERT
// IGNORE, the same filters); it is not the SQL itself, which is only
// exercised on a deployed site.
import { readFileSync } from 'node:fs';
import { eventKey } from '../../src/core/lifecycle.js';
import { avaProperty } from '../../src/core/triage.js';
import { processEvent } from '../../src/consumer.js';
import { occurrenceId } from '../../src/db.js';
import { ingestReport } from '../../src/pipeline.js';

export const fixture = (n) => JSON.parse(readFileSync(new URL(`../../fixtures/bug_report_${n}.json`, import.meta.url), 'utf8'));

class RateLimited extends Error {
  constructor(retryAfter = 5) { super('rate limited'); this.retryAfter = retryAfter; }
}

export function makeWorld({ config = { projectKey: 'AVA', issueTypeName: 'Bug', spaceId: '42' } } = {}) {
  const w = {
    runs: new Map(), runTests: new Map(), runEvents: new Set(), tests: new Map(), findings: new Map(),
    occurrences: new Map(), events: new Map(), issues: new Map(), published: [], queue: [], faults: {},
  };
  const fault = (name) => {
    const f = w.faults[name];
    if (f > 0) {
      w.faults[name] = f - 1;
      // `<name>Status` makes the failure look like an HTTP error, e.g. publishStatus: 404.
      throw Object.assign(new Error(`injected failure: ${name}`), { status: w.faults[`${name}Status`] });
    }
  };
  const now = () => new Date(Date.now() + w.occurrences.size).toISOString();

  const db = {
    ensureSchema: async () => {},
    recordReport: async (runId, status, testKey, { ci = null, expected = 0 } = {}) => {
      w.runTests.set(`${runId}|${testKey}`, { runId, testKey, expected });
      const run = w.runs.get(runId);
      if (run) {
        run.reports += 1;
        if (run.status !== 'failed') run.status = status;
        if (ci) run.ci = ci;
      } else {
        w.runs.set(runId, {
          runId, receivedAt: now(), status, reports: 1, ci, dirty: false,
          counts: { new: 0, recurring: 0, fixed: 0, regressed: 0 },
        });
      }
    },
    markEventDone: async (runId, testKey, key) => {
      const id = `${runId}|${testKey}|${key}`;
      if (w.runEvents.has(id)) return false;
      w.runs.get(runId).dirty = true;
      w.runEvents.add(id);
      return true;
    },
    pendingTests: async (runId) => [...w.runTests.values()].filter((t) => t.runId === runId).filter((t) => {
      const done = [...w.runEvents].filter((e) => e.startsWith(`${runId}|${t.testKey}|`)).length;
      return done < t.expected;
    }).length,
    pageDue: async (runId) => {
      const run = w.runs.get(runId);
      if (!run?.dirty) return false;
      return (await db.pendingTests(runId)) === 0;
    },
    // The row as Forge SQL returns it, for the status endpoint.
    getRun: async (runId) => {
      const r = w.runs.get(runId);
      return r && {
        run_id: r.runId, new_count: r.counts.new, recurring_count: r.counts.recurring,
        fixed_count: r.counts.fixed, regressed_count: r.counts.regressed,
      };
    },
    // Issues the run touched: findings it saw, and findings it fixed.
    issuesForRuns: async (runIds) => Object.fromEntries(runIds.map((id) => [id, [...new Set([
      ...[...w.occurrences.values()].filter((o) => o.runId === id).map((o) => w.findings.get(o.sig)?.issueKey),
      ...[...w.events.values()].filter((e) => e.runId === id).map((e) => w.findings.get(e.sig)?.issueKey),
    ].filter(Boolean))].sort()])),
    clearPageDirty: async (runId) => { w.runs.get(runId).dirty = false; },
    bumpRun: async (runId, outcome) => { w.runs.get(runId).counts[outcome] += 1; },
    getFinding: async (sig) => (w.findings.has(sig) ? { ...w.findings.get(sig) } : null),
    hasOccurrence: async (sig, runId, testKey) =>
      [...w.occurrences.values()].some((o) => o.sig === sig && o.runId === runId && o.testKey === testKey),
    saveFinding: async (f, { issueKey, runId, state, hits, regressed }) => {
      fault('saveFinding');
      const old = w.findings.get(f.sig);
      w.findings.set(f.sig, {
        sig: f.sig, type: f.type, field: f.field, mnemonic: f.mnemonic,
        issueKey, firstRunId: old?.firstRunId ?? runId, lastRunId: runId,
        fixedRunId: null, regressedRunId: regressed ? runId : (old?.regressedRunId ?? null),
        hits: (old?.hits ?? 0) + hits, state,
      });
    },
    addOccurrences: async (sig, runId, testKey, evidence, ci = null) => {
      for (const e of evidence) {
        const id = occurrenceId(sig, runId, testKey, e.step);
        if (!w.occurrences.has(id)) {
          w.occurrences.set(id, { id, sig, runId, testKey, step: e.step, ci, seenAt: now() });
        }
      }
    },
    removeFixedEvent: async (sig, runId) => {
      if (w.events.get(`${sig}|${runId}`)?.kind === 'fixed') w.events.delete(`${sig}|${runId}`);
    },
    addEvent: async (sig, runId, kind) => { w.events.set(`${sig}|${runId}`, { sig, runId, kind, at: now() }); },
    eventsForSig: async (sig) => [...w.events.values()].filter((e) => e.sig === sig),
    recordTest: async (testKey, runId, passed) => { w.tests.set(testKey, { testKey, lastRunId: runId, lastPassed: passed }); },
    openFindingsForTest: async (testKey) => {
      const sigs = new Set([...w.occurrences.values()].filter((o) => o.testKey === testKey).map((o) => o.sig));
      return [...sigs].map((sig) => w.findings.get(sig))
        .filter((f) => f && ['open', 'regressed'].includes(f.state)).map((f) => ({ sig: f.sig, issueKey: f.issueKey }));
    },
    presentElsewhere: async (sig, runId, testKey) => [...w.occurrences.values()].some((o) => o.sig === sig && (
      (o.testKey !== testKey && o.runId === w.tests.get(o.testKey)?.lastRunId) || (o.runId === runId && o.testKey !== testKey))),
    markFixed: async (sig, runId) => { Object.assign(w.findings.get(sig), { state: 'fixed', fixedRunId: runId }); },
  };

  let n = 0;
  const jira = {
    RateLimited,
    findAvaIssue: async (projectKey, sig) => [...w.issues.values()].find((i) => i.property?.sig === sig)?.key ?? null,
    createIssue: async ({ summary, description, labels, finding, ci }) => {
      fault('createIssue');
      n += 1;
      const key = `${config.projectKey}-${n}`;
      w.issues.set(key, { key, summary, description, labels, property: avaProperty(finding, ci), status: 'open', comments: [] });
      return key;
    },
    setAvaProperty: async (key, finding, ci) => { w.issues.get(key).property = avaProperty(finding, ci); },
    addComment: async (key, body) => { w.issues.get(key).comments.push(body); },
    reopen: async (key) => { w.issues.get(key).status = 'reopened'; },
    resolve: async (key) => { fault('resolve'); w.issues.get(key).status = 'done'; return 'Done'; },
  };

  const deps = {
    db, jira, getConfig: async () => config,
    publishSignoff: async (runId) => {
      fault('publish');
      w.published.push(runId);
      return `page-${runId}`;
    },
  };
  const ingestDeps = {
    db, getConfig: async () => config,
    push: async (batch) => { w.queue.push(...batch.map((e) => e.body)); return { jobId: `job-${w.queue.length}` }; },
  };

  // Post a report through the real ingest path.
  w.post = (report, runId) => ingestReport(typeof report === 'string' ? report : JSON.stringify(report), runId, ingestDeps);
  // Deliver every queued event, one at a time, as the queue's concurrency key does.
  // `order` may reshuffle them, because the queue keeps no order.
  w.drain = async ({ order = (events) => events } = {}) => {
    const events = order(w.queue.splice(0));
    for (const body of events) await processEvent(body, deps);
  };
  w.deps = deps;
  w.ingestDeps = ingestDeps;
  w.db = db;
  w.jira = jira;
  w.eventKey = eventKey;
  return w;
}

export const reverse = (events) => [...events].reverse();
export const comments = (w, key) => w.issues.get(key).comments;
export const text = (adf) => JSON.stringify(adf);
