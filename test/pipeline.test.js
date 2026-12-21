// The real ingest path and the real queue consumer, against in-memory fakes
// (test/support/world.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleIngest } from '../src/core/http.js';
import { MAX_REPORT_BYTES } from '../src/core/triage.js';
import { processEvent } from '../src/consumer.js';
import { ingestReport, runStatus } from '../src/pipeline.js';
import { comments, fixture, makeWorld, reverse, text } from './support/world.js';

const SIG = 'd31618c58a41';
const CI = (n) => ({
  provider: 'bitbucket', workspace: 'acme', repo_full_name: 'acme/chip', commit: `${String(n).padStart(2, '0')}2b3c4d5e6f`,
  branch: 'main', build_number: String(n),
});
const withCi = (report, n) => ({ ...report, ci: CI(n) });
const token = 'ava_secret';

// The web trigger the way Forge calls it.
const request = (w, { body, headers = { 'x-ava-token': [token] }, query = { run: ['run-1'] }, method = 'POST' } = {}) =>
  handleIngest(
    { method, headers, queryParameters: query, body },
    {
      checkToken: async (got) => got === token,
      ingestReport: (b, run) => ingestReport(b, run, w.ingestDeps),
      runStatus: (run) => runStatus(run, w.ingestDeps),
      log: { error() {} },
    },
  );

const world = makeWorld;

// ---- the web trigger --------------------------------------------------------
test('unauthorized: no token or a wrong token is a 401 and queues nothing', async () => {
  const w = world();
  const body = JSON.stringify(fixture('reg'));
  assert.equal((await request(w, { body, headers: {} })).statusCode, 401);
  assert.equal((await request(w, { body, headers: { 'x-ava-token': ['nope'] } })).statusCode, 401);
  assert.equal(w.runs.size, 0);
  assert.equal((await request(w, { body, headers: { 'x-ava-token': [token] } })).statusCode, 202);
  assert.equal(w.runs.size, 1);
});

test('bad schema: every malformed body is a 400 and queues nothing', async () => {
  const bad = [
    '', 'not json', '[]', '42', '"x"', JSON.stringify({ hello: 'world' }),
    JSON.stringify({ status: 'failed' }), JSON.stringify({ mismatches: [] }),
    JSON.stringify({ passed: true, mismatches: [{ type: 'X' }] }),
    JSON.stringify({ ...fixture('reg'), ci: 'x' }), JSON.stringify({ ...fixture('reg'), ci: { commit: 'zzz' } }),
  ];
  for (const body of bad) {
    const w = world();
    const res = await request(w, { body });
    assert.equal(res.statusCode, 400, body.slice(0, 40));
    assert.equal(w.queue.length, 0);
    assert.equal(w.runs.size, 0);
  }
});

test('oversize: a body above the limit is a 413 and nothing is stored', async () => {
  const w = world();
  const res = await request(w, { body: JSON.stringify({ ...fixture('reg'), pad: 'x'.repeat(MAX_REPORT_BYTES) }) });
  assert.equal(res.statusCode, 413);
  assert.equal(w.queue.length + w.runs.size, 0);
  // Multi-byte text counts in bytes, not characters.
  const wide = JSON.stringify({ ...fixture('reg'), pad: 'é'.repeat(MAX_REPORT_BYTES / 2) });
  assert.equal((await request(w, { body: wide })).statusCode, 413);
});

test('other refusals: wrong method, bad run id, no project configured', async () => {
  const w = world();
  const body = JSON.stringify(fixture('reg'));
  assert.equal((await request(w, { body, method: 'PUT' })).statusCode, 405);
  assert.equal((await request(w, { body, method: 'DELETE' })).statusCode, 405);
  assert.equal((await request(w, { body, query: { run: ['bad run!'] } })).statusCode, 400);
  const unconfigured = world({ config: {} });
  assert.equal((await request(unconfigured, { body })).statusCode, 409);
  assert.equal(w.queue.length, 0);
});

test('a good report is a 202 with the run and test', async () => {
  const w = world();
  const res = await request(w, { body: JSON.stringify(withCi(fixture('reg'), 1)) });
  assert.equal(res.statusCode, 202);
  const out = JSON.parse(res.body);
  assert.equal(out.status, 'queued');
  assert.equal(out.run, 'run-1');
  assert.equal(out.findings, 1);
  assert.equal(out.ci, true);
});

// ---- the read-only run status ------------------------------------------------
const status = (w, run, headers) => request(w, { method: 'GET', query: run === undefined ? {} : { run: [run] }, ...(headers ? { headers } : {}) });

test('status unauthorized: no token or a wrong one is a 401 that says nothing about the run', async () => {
  const w = world();
  await w.post(fixture('reg'), 'run-1');
  for (const headers of [{}, { 'x-ava-token': ['nope'] }, { 'x-ava-token': [''] }]) {
    const res = await status(w, 'run-1', headers);
    assert.equal(res.statusCode, 401);
    assert.deepEqual(JSON.parse(res.body), { error: 'missing or wrong x-ava-token' });
  }
  // The same answer for a run that does not exist: a bad token learns nothing.
  assert.equal((await status(w, 'no-such-run', {})).body, (await status(w, 'run-1', {})).body);
  // The token is checked by the same function as for POST.
  let checked = 0;
  await handleIngest({ method: 'GET', headers: { 'x-ava-token': ['t'] }, queryParameters: { run: ['run-1'] } },
    { checkToken: async (t) => { checked += 1; return t === 't'; }, runStatus: async () => null, log: { error() {} } });
  assert.equal(checked, 1);
});

test('status: an unknown run is a 404, a bad request a 400, and a run never shows another run', async () => {
  const w = world();
  assert.equal((await status(w, 'run-1')).statusCode, 404, 'nothing stored yet');
  await w.post(fixture('reg'), 'run-1');
  await w.drain();
  assert.equal((await status(w, 'run-2')).statusCode, 404, 'only run-1 exists');
  assert.deepEqual(JSON.parse((await status(w, 'run-2')).body), { error: 'unknown run' });
  assert.equal((await status(w, undefined)).statusCode, 400);
  assert.equal((await status(w, 'bad run!')).statusCode, 400);
  // A second run is reported on its own: it does not carry run-1's counts or issues.
  await w.post(fixture('mem'), 'run-2');
  await w.drain();
  const one = JSON.parse((await status(w, 'run-1')).body);
  const two = JSON.parse((await status(w, 'run-2')).body);
  assert.equal(one.run, 'run-1');
  assert.deepEqual(one.issues, ['AVA-1']);
  assert.equal(two.run, 'run-2');
  assert.deepEqual(two.issues, ['AVA-2']);
  assert.equal(two.new, 1);
  assert.equal(JSON.stringify(two).includes('AVA-1'), false);
});

test('status: queued until every event is done, then processed with the counts and issues', async () => {
  const w = world();
  const posted = await request(w, { body: JSON.stringify(fixture('reg')) });
  assert.equal(JSON.parse(posted.body).run, 'run-1', 'the 202 names the run');
  let res = await status(w, 'run-1');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { run: 'run-1', state: 'queued', new: 0, known: 0, regressed: 0, fixed: 0, issues: [] });
  // One of the two events done is still queued.
  const [first, ...rest] = w.queue.splice(0);
  await processEvent(first, w.deps);
  assert.equal(JSON.parse((await status(w, 'run-1')).body).state, 'queued');
  for (const e of rest) await processEvent(e, w.deps);
  res = await status(w, 'run-1');
  assert.deepEqual(JSON.parse(res.body), { run: 'run-1', state: 'processed', new: 1, known: 0, regressed: 0, fixed: 0, issues: ['AVA-1'] });
  assert.equal(res.headers['Content-Type'][0], 'application/json');
  // Reading changes nothing.
  assert.equal(w.queue.length + w.issues.size, 1);
});

test('status lists at most 100 issues and says when it cut the list', async () => {
  const w = world();
  await w.post(fixture('reg'), 'run-1');
  await w.drain();
  const keys = (n) => Array.from({ length: n }, (_, i) => `AVA-${i + 1}`);
  const body = async (n) => {
    w.ingestDeps.db = { ...w.db, issuesForRuns: async () => ({ 'run-1': keys(n) }) };
    return JSON.parse((await status(w, 'run-1')).body);
  };
  const exact = await body(100);
  assert.equal(exact.issues.length, 100);
  assert.equal('truncated' in exact, false, '100 is not cut');
  const cut = await body(101);
  assert.equal(cut.issues.length, 100);
  assert.deepEqual(cut.issues.slice(-1), ['AVA-100']);
  assert.equal(cut.truncated, true);
  const big = await body(5000);
  assert.equal(big.issues.length, 100);
  assert.equal(big.truncated, true);
});

test('status follows the lifecycle: known, fixed, regressed', async () => {
  const w = world();
  const run = async (report, id) => { await w.post(report, id); await w.drain(); return JSON.parse((await status(w, id)).body); };
  assert.equal((await run(fixture('reg'), 'r1')).new, 1);
  const r2 = await run(fixture('reg'), 'r2');
  assert.deepEqual([r2.new, r2.known, r2.regressed, r2.fixed, r2.issues], [0, 1, 0, 0, ['AVA-1']]);
  const r3 = await run(fixture('reg_pass'), 'r3');
  assert.deepEqual([r3.new, r3.known, r3.regressed, r3.fixed, r3.issues], [0, 0, 0, 1, ['AVA-1']]);
  const r4 = await run(fixture('reg'), 'r4');
  assert.deepEqual([r4.new, r4.known, r4.regressed, r4.fixed, r4.state], [0, 0, 1, 0, 'processed']);
});

// ---- the lifecycle ------------------------------------------------------------
test('full lifecycle new, recurring, fixed, regressed on one issue, with provenance', async () => {
  const w = world();
  const step = async (report, run, n) => { await w.post(withCi(report, n), run); await w.drain(); };

  await step(fixture('reg'), 'bb-1', 1);
  assert.equal(w.issues.size, 1);
  const [key] = w.issues.keys();
  assert.match(text(w.issues.get(key).description), /Found in CI/);
  assert.equal(w.issues.get(key).property.ci.build_number, '1');
  assert.equal(w.findings.get(SIG).state, 'open');

  await step(fixture('reg'), 'bb-2', 2);
  assert.equal(w.issues.size, 1, 'recurring: no second issue');
  assert.equal(comments(w, key).length, 1);
  assert.match(text(comments(w, key)[0]), /Seen again in run bb-2/);
  assert.match(text(comments(w, key)[0]), /2 occurrences since run bb-1/);
  assert.equal(w.issues.get(key).property.ci.build_number, '2', 'the property keeps the latest build');

  await step(fixture('reg_pass'), 'bb-3', 3);
  assert.equal(w.findings.get(SIG).state, 'fixed');
  assert.equal(w.findings.get(SIG).fixedRunId, 'bb-3');
  assert.match(text(comments(w, key).at(-1)), /Fixed in run bb-3/);

  await step(fixture('reg'), 'bb-4', 4);
  assert.equal(w.issues.size, 1, 'regressed: still one issue');
  assert.equal(w.findings.get(SIG).state, 'regressed');
  assert.equal(w.issues.get(key).status, 'reopened');
  assert.match(text(comments(w, key).at(-1)), /Regressed in run bb-4/);
  assert.equal(w.issues.get(key).property.ci.build_number, '4');

  // new, recurring, fixed, regressed: one event per run, newest kinds kept.
  const kinds = ['bb-1', 'bb-2', 'bb-3', 'bb-4'].map((r) => w.events.get(`${SIG}|${r}`).kind);
  assert.deepEqual(kinds, ['new', 'recurring', 'fixed', 'regressed']);
  assert.deepEqual(w.runs.get('bb-4').counts, { new: 0, recurring: 0, fixed: 0, regressed: 1 });
  // Each occurrence row remembers the build it came from.
  const occ = [...w.occurrences.values()];
  assert.deepEqual(occ.map((o) => o.ci.build_number).sort(), ['1', '2', '4']);
});

test('a second regression is counted in the comment history', async () => {
  const w = world();
  for (const [r, rep] of [['r1', 'reg'], ['r2', 'reg_pass'], ['r3', 'reg'], ['r4', 'reg_pass'], ['r5', 'reg']]) {
    await w.post(fixture(rep), r);
    await w.drain();
  }
  const [key] = w.issues.keys();
  assert.match(text(comments(w, key).at(-1)), /regressed 1 time before/);
});

// ---- partial and failed runs ---------------------------------------------------
test('a partial run proves nothing: the open bug stays open', async () => {
  const w = world();
  await w.post(fixture('reg'), 'r1');
  await w.drain();
  const partial = { ...fixture('reg_pass'), incomplete_reasons: ['timeout'] };
  await w.post(partial, 'r2');
  await w.drain();
  assert.equal(w.findings.get(SIG).state, 'open');
  assert.equal(w.tests.size, 1);
  assert.equal([...w.issues.values()][0].comments.length, 0, 'no "fixed" comment');
  // The same test, completed, does fix it.
  await w.post(fixture('reg_pass'), 'r3');
  await w.drain();
  assert.equal(w.findings.get(SIG).state, 'fixed');
});

test('a failed run keeps its failed status even after a passing report', async () => {
  const w = world();
  await w.post(fixture('reg'), 'r1');
  await w.post(fixture('mem'), 'r1');
  await w.post(fixture('reg_pass'), 'r1');
  await w.drain();
  assert.equal(w.runs.get('r1').status, 'failed');
  assert.equal(w.issues.size, 2);
});

test('another test still showing the bug blocks the fix', async () => {
  const w = world();
  const other = { ...fixture('reg'), reprocmd: '--seed 99', rtl_log: 'other.commitlog.jsonl' };
  await w.post(fixture('reg'), 'r1');
  await w.post(other, 'r1');
  await w.drain();
  await w.post(fixture('reg_pass'), 'r2');
  await w.drain();
  assert.equal(w.findings.get(SIG).state, 'open', 'the other test still fails in its latest run');
  assert.equal(w.issues.size, 1);
});

// ---- duplicates and concurrency ------------------------------------------------
test('the same report posted twice makes no second issue and no second occurrence', async () => {
  const w = world();
  const report = withCi(fixture('reg'), 1);
  await w.post(report, 'r1');
  await w.drain();
  const after = { issues: w.issues.size, occ: w.occurrences.size, hits: w.findings.get(SIG).hits, published: w.published.length };
  await w.post(report, 'r1');
  await w.drain();
  assert.equal(w.issues.size, after.issues);
  assert.equal(w.occurrences.size, after.occ);
  assert.equal(w.findings.get(SIG).hits, after.hits);
  assert.equal([...w.issues.values()][0].comments.length, 0);
  assert.equal(w.published.length, after.published, 'a pure duplicate does not rewrite the page');
});

test('concurrent identical posts, delivered in any order, make one issue', async () => {
  for (const order of [(e) => e, reverse]) {
    const w = world();
    const report = withCi(fixture('reg'), 1);
    await Promise.all([w.post(report, 'r1'), w.post(report, 'r1'), w.post(report, 'r1')]);
    assert.equal(w.queue.length, 6, 'three posts of one finding and one test event');
    await w.drain({ order });
    assert.equal(w.issues.size, 1);
    assert.equal(w.occurrences.size, 1);
    assert.equal(w.findings.get(SIG).hits, 1);
    assert.equal(w.runs.get('r1').counts.new, 1);
    assert.equal([...w.issues.values()][0].comments.length, 0);
    assert.equal(w.published.length, 1, 'one page for the run');
  }
});

test('two different tests in one run each add an occurrence to the same issue', async () => {
  const w = world();
  const other = { ...fixture('reg'), reprocmd: '--seed 99', rtl_log: 'other.commitlog.jsonl' };
  await Promise.all([w.post(fixture('reg'), 'r1'), w.post(other, 'r1')]);
  await w.drain({ order: reverse });
  assert.equal(w.issues.size, 1);
  assert.equal(w.occurrences.size, 2);
  assert.equal(w.findings.get(SIG).hits, 2);
  assert.equal(w.runs.get('r1').counts.new, 1, 'new once, not once per test');
  assert.equal([...w.issues.values()][0].comments.length, 0, 'the second test is an occurrence, not a comment');
  assert.equal(w.published.length, 1);
});

test('a crash after the issue was created does not duplicate it on redelivery', async () => {
  const w = world();
  await w.post(fixture('reg'), 'r1');
  w.faults.saveFinding = 1;
  const events = w.queue.splice(0);
  await assert.rejects(async () => { for (const e of events) await processEvent(e, w.deps); }, /injected failure/);
  assert.equal(w.issues.size, 1, 'the issue exists, storage does not know it yet');
  assert.equal(w.findings.size, 0);
  for (const e of events) await processEvent(e, w.deps);
  assert.equal(w.issues.size, 1, 'found again by its ava property, not created twice');
  assert.equal(w.findings.size, 1);
  assert.equal(w.occurrences.size, 1);
});

// ---- Confluence: once per run --------------------------------------------------
test('one page write per report however many findings it has, in any order', async () => {
  for (const order of [(e) => e, reverse]) {
    const w = world();
    const many = { ...fixture('reg'), mismatches: [] };
    const reg = fixture('reg').mismatches[0];
    const mem = fixture('mem').mismatches[0];
    const trap = fixture('trap').mismatches[0];
    many.mismatches = [reg, mem, trap];
    await w.post(many, 'r1');
    assert.equal(w.queue.length, 4, 'three findings and a test event');
    await w.drain({ order });
    assert.equal(w.issues.size, 3);
    assert.deepEqual(w.published, ['r1'], 'written once, after the last event');
  }
});

test('a run with several reports is written when the last report is complete', async () => {
  const w = world();
  await Promise.all([w.post(fixture('reg'), 'r1'), w.post(fixture('mem'), 'r1')]);
  await w.drain({ order: reverse });
  assert.deepEqual(w.published, ['r1']);
  // A later report for the same run reopens the page once.
  await w.post(fixture('trap'), 'r1');
  await w.drain();
  assert.deepEqual(w.published, ['r1', 'r1']);
});

test('the page is not written while events are still waiting', async () => {
  const w = world();
  await w.post(fixture('reg'), 'r1');
  const [first, ...rest] = w.queue.splice(0);
  await processEvent(first, w.deps);
  assert.deepEqual(w.published, []);
  for (const e of rest) await processEvent(e, w.deps);
  assert.deepEqual(w.published, ['r1']);
});

test('a transient page failure on the last event is retried by the queue, not lost', async () => {
  const w = world();
  w.faults.publish = 1; // no HTTP status: a network or server error
  await w.post(fixture('reg'), 'r1');
  const events = w.queue.splice(0);
  // The consumer lets the error out, so the platform redelivers that event.
  await assert.rejects(async () => { for (const e of events) await processEvent(e, w.deps); }, /injected failure: publish/);
  assert.deepEqual(w.published, [], 'the write failed, Jira work still happened');
  assert.equal(w.issues.size, 1);
  await processEvent(events.at(-1), w.deps);
  assert.deepEqual(w.published, ['r1']);
  assert.equal(w.issues.size, 1);
  assert.equal(w.occurrences.size, 1);
  assert.equal(comments(w, 'AVA-1').length, 0, 'the redelivery added no comment');
});

test('a refused page write (4xx) never blocks the Jira work or loops', async () => {
  const w = world();
  w.faults.publish = 1;
  w.faults.publishStatus = 404; // the space is gone
  await w.post(fixture('reg'), 'r1');
  await w.drain(); // does not throw
  assert.deepEqual(w.published, []);
  assert.equal(w.issues.size, 1);
  // The next report for the run finds it still marked as changed and writes it.
  await w.post(fixture('mem'), 'r1');
  await w.drain();
  assert.deepEqual(w.published, ['r1']);
});

test('without a Confluence space nothing is written and nothing breaks', async () => {
  const w = world({ config: { projectKey: 'AVA', issueTypeName: 'Bug' } });
  w.deps.publishSignoff = async () => null;
  await w.post(fixture('reg'), 'r1');
  await w.drain();
  assert.equal(w.issues.size, 1);
});

test('the demo story: four tests found, fixed, then regressed', async () => {
  const { cleanReport, storyReports } = await import('../src/core/story.js');
  const w = world();
  const samples = ['reg', 'reg_mulh', 'mem', 'trap'].map(fixture);
  const play = async (n, id) => {
    for (const r of storyReports(n, samples)) await w.post(r, id);
    await w.drain();
    return JSON.parse((await status(w, id)).body);
  };
  const s1 = await play(1, 'sample-story-1-a');
  assert.deepEqual([s1.new, s1.fixed, s1.regressed], [4, 0, 0]);
  const s2 = await play(2, 'sample-story-2-a');
  assert.deepEqual([s2.new, s2.fixed, s2.regressed], [0, 4, 0]);
  assert.ok([...w.findings.values()].every((f) => f.state === 'fixed'));
  const s3 = await play(3, 'sample-story-3-a');
  assert.deepEqual([s3.new, s3.fixed, s3.regressed], [0, 0, 4]);
  assert.ok([...w.findings.values()].every((f) => f.state === 'regressed'));
  assert.equal(w.issues.size, 4, 'one issue per bug the whole way through');
  assert.equal(cleanReport(samples[0]).passed, true);
});

// ---- closing fixed bugs ------------------------------------------------------
test('a fix closes the issue only when the admin turned it on', async () => {
  for (const autoClose of [false, true]) {
    const w = world({ config: { projectKey: 'AVA', issueTypeName: 'Bug', autoClose } });
    await w.post(fixture('reg'), 'r1'); await w.drain();
    await w.post(fixture('reg_pass'), 'r2'); await w.drain();
    const [key] = w.issues.keys();
    assert.equal(w.findings.get(SIG).state, 'fixed');
    assert.equal(w.issues.get(key).status, autoClose ? 'done' : 'open');
  }
});

test('a Jira refusal to close never fails the run, and the bug is still fixed', async () => {
  const w = world({ config: { projectKey: 'AVA', issueTypeName: 'Bug', autoClose: true } });
  await w.post(fixture('reg'), 'r1'); await w.drain();
  w.faults.resolve = 1;
  await w.post(fixture('reg_pass'), 'r2'); await w.drain();
  assert.equal(w.findings.get(SIG).state, 'fixed');
  assert.equal(w.issues.get([...w.issues.keys()][0]).status, 'open');
});
