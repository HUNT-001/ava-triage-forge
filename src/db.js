// Forge SQL: runs, tests, findings and occurrences. One database per install.
// KVS keeps only config and the ingest token (src/config.js).
import { createHash } from 'node:crypto';
import { migrationRunner, sql } from '@forge/sql';

migrationRunner
  .enqueue('v001_runs', `CREATE TABLE IF NOT EXISTS runs (
    run_id VARCHAR(80) PRIMARY KEY,
    received_at VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    reports INT NOT NULL DEFAULT 0,
    new_count INT NOT NULL DEFAULT 0,
    recurring_count INT NOT NULL DEFAULT 0,
    fixed_count INT NOT NULL DEFAULT 0,
    regressed_count INT NOT NULL DEFAULT 0,
    confluence_page_id VARCHAR(32) NULL
  )`)
  .enqueue('v002_tests', `CREATE TABLE IF NOT EXISTS tests (
    test_key VARCHAR(16) PRIMARY KEY,
    last_run_id VARCHAR(80) NOT NULL,
    last_passed BOOLEAN NOT NULL,
    last_seen_at VARCHAR(32) NOT NULL,
    reprocmd VARCHAR(500) NULL,
    rtl_log VARCHAR(255) NULL
  )`)
  .enqueue('v003_findings', `CREATE TABLE IF NOT EXISTS findings (
    sig VARCHAR(12) PRIMARY KEY,
    issue_key VARCHAR(32) NOT NULL,
    type VARCHAR(64) NOT NULL,
    field VARCHAR(64) NOT NULL,
    mnemonic VARCHAR(32) NOT NULL,
    first_run_id VARCHAR(80) NOT NULL,
    last_run_id VARCHAR(80) NOT NULL,
    fixed_run_id VARCHAR(80) NULL,
    regressed_run_id VARCHAR(80) NULL,
    hits INT NOT NULL DEFAULT 0,
    state VARCHAR(16) NOT NULL,
    repro TEXT NULL,
    KEY idx_findings_issue (issue_key)
  )`)
  .enqueue('v004_occurrences', `CREATE TABLE IF NOT EXISTS occurrences (
    id VARCHAR(24) PRIMARY KEY,
    sig VARCHAR(12) NOT NULL,
    run_id VARCHAR(80) NOT NULL,
    test_key VARCHAR(16) NOT NULL,
    step INT NULL,
    pc VARCHAR(32) NULL,
    instr VARCHAR(32) NULL,
    disasm VARCHAR(128) NULL,
    rtl_value VARCHAR(256) NULL,
    iss_value VARCHAR(256) NULL,
    description TEXT NULL,
    severity VARCHAR(16) NULL,
    rtl_entry_json TEXT NULL,
    iss_entry_json TEXT NULL,
    context_json MEDIUMTEXT NULL,
    repro TEXT NULL,
    seen_at VARCHAR(32) NOT NULL,
    KEY idx_occ_sig_run (sig, run_id),
    KEY idx_occ_test (test_key),
    KEY idx_occ_run (run_id)
  )`)
  .enqueue('v005_finding_events', `CREATE TABLE IF NOT EXISTS finding_events (
    sig VARCHAR(12) NOT NULL,
    run_id VARCHAR(80) NOT NULL,
    kind VARCHAR(16) NOT NULL,
    at VARCHAR(32) NOT NULL,
    PRIMARY KEY (sig, run_id),
    KEY idx_events_run (run_id)
  )`)
  .enqueue('v006_run_tests', `CREATE TABLE IF NOT EXISTS run_tests (
    run_id VARCHAR(80) NOT NULL,
    test_key VARCHAR(16) NOT NULL,
    PRIMARY KEY (run_id, test_key)
  )`)
  // CI provenance, and the bookkeeping that tells the consumer when every
  // queued event of a run's reports is done (one Confluence write per run).
  .enqueue('v007_runs_ci', 'ALTER TABLE runs ADD COLUMN ci_json TEXT NULL')
  .enqueue('v008_runs_page_dirty', 'ALTER TABLE runs ADD COLUMN page_dirty BOOLEAN NOT NULL DEFAULT 0')
  .enqueue('v009_run_tests_expected', 'ALTER TABLE run_tests ADD COLUMN expected_events INT NOT NULL DEFAULT 0')
  .enqueue('v010_run_events', `CREATE TABLE IF NOT EXISTS run_events (
    run_id VARCHAR(80) NOT NULL,
    test_key VARCHAR(16) NOT NULL,
    event_key VARCHAR(20) NOT NULL,
    PRIMARY KEY (run_id, test_key, event_key)
  )`)
  .enqueue('v011_occurrences_ci', 'ALTER TABLE occurrences ADD COLUMN ci_json TEXT NULL');

// Apply pending migrations once per warm function instance. The runner
// records what it applied, so re-running is cheap and safe.
let ready;
export function ensureSchema() {
  ready ??= migrationRunner.run().catch((e) => { ready = undefined; throw e; });
  return ready;
}

const q = async (query, ...params) => (await sql.prepare(query).bindParams(...params).execute()).rows;
const now = () => new Date().toISOString();
const str = (v, n) => (v === null || v === undefined ? null : String(v).slice(0, n));

// ---- runs ------------------------------------------------------------------
// `expected` is how many queue events this report becomes. Posting the same
// report again writes the same number, so it changes nothing.
export async function recordReport(runId, status, testKey, { ci = null, expected = 0 } = {}) {
  await q(`INSERT INTO run_tests (run_id, test_key, expected_events) VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE expected_events = VALUES(expected_events)`, runId, testKey, expected);
  await q(`INSERT INTO runs (run_id, received_at, status, reports, ci_json) VALUES (?, ?, ?, 1, ?)
    ON DUPLICATE KEY UPDATE reports = reports + 1,
      status = IF(status = 'failed', 'failed', VALUES(status)),
      ci_json = COALESCE(VALUES(ci_json), ci_json)`, runId, now(), str(status, 32), ci ? JSON.stringify(ci) : null);
}

// An event is done once its Jira work and its rows are written. Returns true
// the first time, so a redelivered event does not dirty the run's page again.
export async function markEventDone(runId, testKey, eventKey) {
  const seen = await q('SELECT 1 AS hit FROM run_events WHERE run_id = ? AND test_key = ? AND event_key = ?',
    runId, testKey, eventKey);
  if (seen.length) return false;
  // Dirty first: a crash between the two statements retries the event.
  await q('UPDATE runs SET page_dirty = 1 WHERE run_id = ?', runId);
  await q('INSERT IGNORE INTO run_events (run_id, test_key, event_key) VALUES (?, ?, ?)', runId, testKey, eventKey);
  return true;
}

// The run's page is due when something changed since it was last written and
// every event of every report posted so far is done.
export async function pageDue(runId) {
  const [run] = await q('SELECT page_dirty FROM runs WHERE run_id = ?', runId);
  if (!run || !Number(run.page_dirty)) return false;
  return (await pendingTests(runId)) === 0;
}

// How many tests of the run still have queue events waiting. Runs stored
// before events were counted expect none, so they read as processed.
export async function pendingTests(runId) {
  const [open] = await q(`SELECT COUNT(*) AS n FROM run_tests t WHERE t.run_id = ?
    AND (SELECT COUNT(*) FROM run_events e WHERE e.run_id = t.run_id AND e.test_key = t.test_key) < t.expected_events`, runId);
  return Number(open.n);
}

export async function clearPageDirty(runId) {
  await q('UPDATE runs SET page_dirty = 0 WHERE run_id = ?', runId);
}

const COUNTERS = { new: 'new_count', recurring: 'recurring_count', fixed: 'fixed_count', regressed: 'regressed_count' };
export async function bumpRun(runId, outcome, by = 1) {
  const col = COUNTERS[outcome];
  if (!col) return;
  await q(`UPDATE runs SET ${col} = ${col} + ? WHERE run_id = ?`, by, runId);
}

// `reports` on the way out is the number of distinct tests in the run, so a
// report sent twice counts once. Runs stored before run_tests existed are
// counted from their occurrences, or keep the old number if they have none.
async function withTestCounts(runs) {
  if (!runs.length) return runs;
  const ids = runs.map((r) => r.run_id);
  const marks = ids.map(() => '?').join(', ');
  const rows = await q(`SELECT run_id, COUNT(*) AS n FROM (
      SELECT run_id, test_key FROM run_tests WHERE run_id IN (${marks})
      UNION SELECT run_id, test_key FROM occurrences WHERE run_id IN (${marks})
    ) t GROUP BY run_id`, ...ids, ...ids);
  const counts = new Map(rows.map((r) => [r.run_id, Number(r.n)]));
  return runs.map((r) => ({ ...r, reports: counts.get(r.run_id) ?? r.reports }));
}

export async function getRun(runId) {
  const [r] = await withTestCounts(await q('SELECT * FROM runs WHERE run_id = ?', runId));
  return r ?? null;
}

export const recentRuns = async (limit = 10) =>
  withTestCounts(await q(`SELECT * FROM runs ORDER BY received_at DESC LIMIT ${Number(limit) | 0}`));

export async function setRunPage(runId, pageId) {
  await q('UPDATE runs SET confluence_page_id = ? WHERE run_id = ?', String(pageId), runId);
}

// Issue keys each run touched (seen failing or fixed), for the admin page.
export async function issuesForRuns(runIds) {
  if (!runIds.length) return {};
  const marks = runIds.map(() => '?').join(', ');
  const rows = await q(`SELECT o.run_id, f.issue_key FROM occurrences o JOIN findings f ON f.sig = o.sig
      WHERE o.run_id IN (${marks})
    UNION SELECT e.run_id, f.issue_key FROM finding_events e JOIN findings f ON f.sig = e.sig
      WHERE e.run_id IN (${marks})
    UNION SELECT fixed_run_id AS run_id, issue_key FROM findings WHERE fixed_run_id IN (${marks})`,
  ...runIds, ...runIds, ...runIds);
  const out = {};
  for (const r of rows) (out[r.run_id] ??= []).push(r.issue_key);
  for (const keys of Object.values(out)) keys.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return out;
}

// Issues per outcome in one run, for the run summary.
export async function runFindings(runId) {
  const present = await q(`SELECT DISTINCT f.sig, f.issue_key, f.type, f.field, f.mnemonic, f.first_run_id,
      f.regressed_run_id, f.state
    FROM occurrences o JOIN findings f ON f.sig = o.sig WHERE o.run_id = ?`, runId);
  // The event survives a later regression, which clears fixed_run_id.
  const fixed = await q(`SELECT sig, issue_key, type, field, mnemonic FROM findings
    WHERE fixed_run_id = ? OR sig IN (SELECT sig FROM finding_events WHERE run_id = ? AND kind = 'fixed')`, runId, runId);
  return {
    new: present.filter((f) => f.first_run_id === runId),
    regressed: present.filter((f) => f.first_run_id !== runId && f.regressed_run_id === runId),
    recurring: present.filter((f) => f.first_run_id !== runId && f.regressed_run_id !== runId),
    fixed,
  };
}

// ---- tests -----------------------------------------------------------------
export async function recordTest(testKey, runId, passed, meta = {}) {
  await q(`INSERT INTO tests (test_key, last_run_id, last_passed, last_seen_at, reprocmd, rtl_log)
    VALUES (?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE last_run_id = VALUES(last_run_id), last_passed = VALUES(last_passed),
      last_seen_at = VALUES(last_seen_at)`,
  testKey, runId, passed ? 1 : 0, now(), str(meta.reprocmd, 500), str(meta.rtlLog, 255));
}

export const allTests = async () =>
  (await q('SELECT test_key, last_run_id, last_passed, reprocmd FROM tests ORDER BY test_key LIMIT 1000'))
    .map((t) => ({ testKey: t.test_key, lastRunId: t.last_run_id, lastPassed: Boolean(Number(t.last_passed)), reprocmd: t.reprocmd }));

// Open or regressed findings this test has shown at some point.
export const openFindingsForTest = (testKey) => q(`SELECT DISTINCT f.sig, f.issue_key AS issueKey
  FROM findings f JOIN occurrences o ON o.sig = f.sig
  WHERE o.test_key = ? AND f.state IN ('open', 'regressed')`, testKey);

// Does another test still show this signature in its latest run, or did any
// test show it in this run?
export async function presentElsewhere(sig, runId, testKey) {
  const rows = await q(`SELECT 1 AS hit FROM occurrences o JOIN tests t ON t.test_key = o.test_key
    WHERE o.sig = ? AND ((o.test_key <> ? AND o.run_id = t.last_run_id) OR (o.run_id = ? AND o.test_key <> ?))
    LIMIT 1`, sig, testKey, runId, testKey);
  return rows.length > 0;
}

// ---- findings --------------------------------------------------------------
const findingRow = (r) => r && ({
  sig: r.sig, issueKey: r.issue_key, type: r.type, field: r.field, mnemonic: r.mnemonic,
  firstRunId: r.first_run_id, lastRunId: r.last_run_id, fixedRunId: r.fixed_run_id,
  regressedRunId: r.regressed_run_id, hits: Number(r.hits), state: r.state, repro: r.repro,
});

export async function getFinding(sig) {
  const [r] = await q('SELECT * FROM findings WHERE sig = ?', sig);
  return findingRow(r) ?? null;
}

export async function findingForIssue(issueKey) {
  const [r] = await q('SELECT * FROM findings WHERE issue_key = ?', issueKey.toUpperCase());
  return findingRow(r) ?? null;
}

export const allFindings = async (limit = 200) =>
  (await q(`SELECT * FROM findings ORDER BY last_run_id DESC LIMIT ${Number(limit) | 0}`)).map(findingRow);

// Findings that can block a release gate (open or regressed), all of them, not a page.
export const blockingFindings = async () =>
  (await q("SELECT sig, issue_key, state FROM findings WHERE state IN ('open', 'regressed') ORDER BY issue_key")).map((r) => ({
    sig: r.sig, issueKey: r.issue_key, state: r.state,
  }));

// Write the finding after a create/recur/regress/unfix/occurrence.
export async function saveFinding(f, { issueKey, runId, state, hits, regressed }) {
  const repro = f.evidence.find((e) => e.repro)?.repro ?? null;
  await q(`INSERT INTO findings (sig, issue_key, type, field, mnemonic, first_run_id, last_run_id, hits, state, repro,
      regressed_run_id, fixed_run_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    ON DUPLICATE KEY UPDATE issue_key = VALUES(issue_key), last_run_id = VALUES(last_run_id),
      hits = hits + VALUES(hits), state = VALUES(state), repro = COALESCE(VALUES(repro), repro),
      regressed_run_id = COALESCE(VALUES(regressed_run_id), regressed_run_id), fixed_run_id = NULL`,
  f.sig, issueKey, str(f.type, 64), str(f.field, 64), str(f.mnemonic, 32), runId, runId, hits, state,
  repro, regressed ? runId : null);
}

export async function markFixed(sig, runId) {
  await q(`UPDATE findings SET state = 'fixed', fixed_run_id = ? WHERE sig = ?`, runId, sig);
}

export async function setIssueKey(sig, issueKey) {
  await q('UPDATE findings SET issue_key = ? WHERE sig = ?', issueKey, sig);
}

// ---- occurrences -----------------------------------------------------------
export const occurrenceId = (sig, runId, testKey, step) =>
  createHash('sha256').update(`${sig}|${runId}|${testKey}|${step ?? ''}`).digest('hex').slice(0, 24);

export async function hasOccurrence(sig, runId, testKey) {
  const rows = await q('SELECT 1 AS hit FROM occurrences WHERE sig = ? AND run_id = ? AND test_key = ? LIMIT 1',
    sig, runId, testKey);
  return rows.length > 0;
}

export async function addOccurrences(sig, runId, testKey, evidence, ci = null) {
  for (const e of evidence) {
    await q(`INSERT IGNORE INTO occurrences (id, sig, run_id, test_key, step, pc, instr, disasm, rtl_value, iss_value,
        description, severity, rtl_entry_json, iss_entry_json, context_json, repro, seen_at, ci_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    occurrenceId(sig, runId, testKey, e.step), sig, runId, testKey,
    Number.isInteger(e.step) ? e.step : null, str(e.pc, 32), str(e.instr, 32), str(e.disasm, 128),
    str(e.rtl, 256), str(e.iss, 256), str(e.description, 4000), str(e.severity, 16),
    e.rtlEntry ? JSON.stringify(e.rtlEntry) : null, e.issEntry ? JSON.stringify(e.issEntry) : null,
    JSON.stringify(e.context || []), str(e.repro, 2000), now(), ci ? JSON.stringify(ci) : null);
  }
}

export async function recentOccurrences(sig, limit = 5) {
  return q(`SELECT run_id, test_key, step, pc, instr, disasm, rtl_value, iss_value, description, repro
    FROM occurrences WHERE sig = ? ORDER BY seen_at DESC LIMIT ${Number(limit) | 0}`, sig);
}

export async function runsForSig(sig) {
  return (await q(`SELECT run_id, MIN(seen_at) AS first_seen FROM occurrences WHERE sig = ?
    GROUP BY run_id ORDER BY first_seen ASC`, sig)).map((r) => r.run_id);
}

export async function latestOccurrence(sig) {
  const [r] = await q(`SELECT run_id, step, pc, instr, disasm, rtl_value, iss_value, description, repro,
      rtl_entry_json, iss_entry_json, context_json, ci_json
    FROM occurrences WHERE sig = ? ORDER BY seen_at DESC, step ASC LIMIT 1`, sig);
  return r ?? null;
}

// First and last time any test showed the bug, and in how many runs.
export async function occurrenceSpan(sig) {
  const [r] = await q(`SELECT MIN(seen_at) AS first_seen, MAX(seen_at) AS last_seen, COUNT(DISTINCT run_id) AS runs
    FROM occurrences WHERE sig = ?`, sig);
  return { firstSeen: r?.first_seen ?? null, lastSeen: r?.last_seen ?? null, runs: Number(r?.runs ?? 0) };
}

// How many mismatch occurrences are stored, and from how many different tests.
export async function occurrenceTotals() {
  const [r] = await q('SELECT COUNT(*) AS n, COUNT(DISTINCT test_key) AS tests FROM occurrences');
  return { occurrences: Number(r?.n ?? 0), tests: Number(r?.tests ?? 0) };
}

export async function seenRuns(sig) {
  const rows = await q(`SELECT run_id, MIN(seen_at) AS at, COUNT(*) AS n FROM occurrences WHERE sig = ?
    GROUP BY run_id ORDER BY at DESC LIMIT 50`, sig);
  return rows.map((r) => ({ runId: r.run_id, at: r.at, occurrences: Number(r.n) }));
}

// ---- finding events ----------------------------------------------------------
// What happened to a finding in a run: new, recurring, regressed or fixed.
export async function addEvent(sig, runId, kind) {
  await q(`INSERT INTO finding_events (sig, run_id, kind, at) VALUES (?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE kind = VALUES(kind)`, sig, runId, kind, now());
}

// A fix that another test of the same run disproved.
export async function removeFixedEvent(sig, runId) {
  await q(`DELETE FROM finding_events WHERE sig = ? AND run_id = ? AND kind = 'fixed'`, sig, runId);
}

export async function eventsForSig(sig) {
  const rows = await q('SELECT run_id, kind, at FROM finding_events WHERE sig = ? ORDER BY at DESC LIMIT 50', sig);
  return rows.map((r) => ({ runId: r.run_id, kind: r.kind, at: r.at }));
}

// Every time a bug came back after a fix, newest first.
export async function regressions(runId) {
  const rows = await q(`SELECT e.run_id, f.issue_key, f.type, f.mnemonic, f.state
    FROM finding_events e JOIN findings f ON f.sig = e.sig
    WHERE e.kind = 'regressed' ${runId ? 'AND e.run_id = ?' : ''} ORDER BY e.at DESC LIMIT 25`, ...(runId ? [runId] : []));
  return rows.map((r) => ({ runId: r.run_id, issueKey: r.issue_key, type: r.type, mnemonic: r.mnemonic, state: r.state }));
}

// ---- reset -------------------------------------------------------------------
export async function deleteFinding(sig) {
  await q('DELETE FROM occurrences WHERE sig = ?', sig);
  await q('DELETE FROM finding_events WHERE sig = ?', sig);
  await q('DELETE FROM findings WHERE sig = ?', sig);
}

// Everything that is left once the findings are gone.
export async function clearRuns() {
  for (const table of ['occurrences', 'finding_events', 'run_events', 'run_tests', 'tests', 'runs']) {
    await q(`DELETE FROM ${table}`);
  }
}
