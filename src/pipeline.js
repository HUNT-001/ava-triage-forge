// Ingest: validate, parse, record the run, enqueue compact events. Shared by
// the web trigger and the admin page's "Load sample run", so the sample goes
// through exactly the same path as a real AVA post.
import { Queue } from '@forge/events';
import { batches, reportEvents, runStatusBody } from './core/lifecycle.js';
import { RUN_ID_RE, TriageError, parseReport } from './core/triage.js';
import { getConfig } from './config.js';
import * as realDb from './db.js';

export const QUEUE_KEY = 'ava-findings';
// One key, limit 1: events are processed one at a time, so the consumer's
// read-then-write dedup cannot race with itself.
const CONCURRENCY = { key: 'ava-findings-serial', limit: 1 };
const queue = new Queue({ key: QUEUE_KEY });

export const defaultRunId = () => `run-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}`;

// Replaceable so the whole ingest path runs under `node --test`.
export const realIngest = { db: realDb, getConfig, push: (batch) => queue.push(batch) };

export async function ingestReport(body, runId = defaultRunId(), { db, getConfig: config_, push } = realIngest) {
  if (!RUN_ID_RE.test(runId)) throw new TriageError('run id must be 1-80 chars of [A-Za-z0-9_.:-]');
  const config = await config_();
  if (!config.projectKey) {
    throw new TriageError('AVA Triage is not configured yet: a Jira admin must pick a project on the app\'s admin page', 409);
  }
  const report = parseReport(body);
  const { testKey, events } = reportEvents(report, runId);
  await db.ensureSchema();
  await db.recordReport(runId, report.status, testKey, { ci: report.ci ?? null, expected: events.length });
  const jobIds = [];
  for (const batch of batches(events)) {
    const { jobId } = await push(batch.map((e) => ({ body: e, concurrency: CONCURRENCY })));
    jobIds.push(jobId);
  }
  return {
    run: runId, test: testKey, findings: events.length - 1, passed: report.passed === true,
    ...(report.ci ? { ci: true } : {}), jobIds,
  };
}

// The stored status of one run, or null if there is none. Counts and issues
// come from what the consumer already wrote; nothing is triaged again here.
export async function runStatus(runId, { db } = realIngest) {
  await db.ensureSchema();
  const run = await db.getRun(runId);
  if (!run) return null;
  const [pending, issues] = await Promise.all([db.pendingTests(runId), db.issuesForRuns([runId])]);
  return runStatusBody(run, { pending, issues: issues[runId] ?? [] });
}
