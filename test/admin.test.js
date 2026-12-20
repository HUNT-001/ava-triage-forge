import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_POLLS, TOKEN_PLACEHOLDER, checklist, formatTime, issueSearchPath, runInFlight, sendSnippets, shouldPoll, withProgress } from '../src/core/admin.js';

const done = (state) => checklist(state).filter((i) => i.done).map((i) => i.id);

test('a fresh install has nothing ticked', () => {
  assert.deepEqual(done({}), []);
  assert.deepEqual(done({ config: { projectKey: 'AVA', fromEnv: true } }), []);
});

test('the checklist follows what is stored', () => {
  const state = { config: { projectKey: 'AVA' }, token: { last4: 'abcd' }, runs: [{ run_id: 'sample-1' }] };
  assert.deepEqual(done(state), ['project', 'token', 'sample']);
  state.runs.push({ run_id: 'run-1' });
  assert.deepEqual(done(state), ['project', 'token', 'sample', 'real']);
});

test('snippets carry the URL, and the token only when it is known', () => {
  const url = 'https://x.example/trigger';
  // The Bitbucket and GitHub steps read the URL and token from repository variables.
  for (const s of sendSnippets(url, 'ava_secret')) assert.ok(s.id === 'bitbucket' || s.text.includes(url), s.id);
  const [bash, ps, bb, gh] = sendSnippets(url, 'ava_secret');
  assert.ok(!bb.text.includes('ava_secret') && !bb.text.includes(url));
  assert.ok(bash.text.includes("AVA_INGEST_TOKEN='ava_secret'"));
  assert.ok(ps.text.includes("$env:AVA_INGEST_TOKEN = 'ava_secret'"));
  assert.ok(!gh.text.includes('ava_secret'), 'the workflow file reads a repository secret');
  assert.ok(sendSnippets(url)[0].text.includes(TOKEN_PLACEHOLDER));
});

test('a run links to a search for its issues', () => {
  assert.equal(decodeURIComponent(issueSearchPath(['AVA-1', 'AVA-2'])), '/issues/?jql=key in (AVA-1, AVA-2) ORDER BY key ASC');
});

test('times are shown in the viewer zone', () => {
  assert.match(formatTime('2026-12-10T02:03:00Z', 'en_US', 'Asia/Kolkata'), /Dec 10, 2026.*7:33/);
  assert.match(formatTime('2026-12-10T02:03:00Z', 'en_US', 'Not/AZone'), /2026/);
  assert.equal(formatTime(null), '-');
});

test('a run with queue events waiting is in flight', () => {
  assert.equal(runInFlight({ run_id: 'a' }, { pending: 2 }), true);
  assert.equal(runInFlight({ run_id: 'a', received_at: '2020-01-01T00:00:00Z' }, { pending: 0 }), false);
});

test('without a Confluence space a processed run is never waiting for a page', () => {
  const run = { received_at: new Date().toISOString() };
  assert.equal(runInFlight(run, { pending: 0, spaceConfigured: false }), false);
});

test('with a space, a young processed run still waits for its page, an old or paged one does not', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');
  const opts = { pending: 0, spaceConfigured: true, now };
  assert.equal(runInFlight({ received_at: '2026-12-19T11:58:00Z' }, opts), true);
  assert.equal(runInFlight({ received_at: '2026-12-19T11:50:00Z' }, opts), false);
  assert.equal(runInFlight({ received_at: '2026-12-19T11:58:00Z', confluence_page_id: '5' }, opts), false);
  assert.equal(runInFlight({ received_at: 'not a date' }, opts), false);
});

test('withProgress marks only the runs with pending tests', () => {
  const out = withProgress([{ run_id: 'r1' }, { run_id: 'r2' }], { r1: 3 });
  assert.deepEqual(out.map((r) => r.inFlight), [true, false]);
});

test('polling stops when nothing is in flight or after the cap', () => {
  assert.equal(shouldPoll([{ inFlight: true }], 0), true);
  assert.equal(shouldPoll([{ inFlight: false }], 0), false);
  assert.equal(shouldPoll([], 0), false);
  assert.equal(shouldPoll([{ inFlight: true }], MAX_POLLS), false);
});

test('the overview counts open, regressed and fixed bugs and gives the verdict', async () => {
  const { countStates, overview } = await import('../src/core/admin.js');
  const states = countStates([{ state: 'open' }, { state: 'regressed' }, { state: 'fixed' }, { state: 'fixed' }, { state: 'odd' }]);
  assert.deepEqual(states, { open: 1, regressed: 1, fixed: 2 });
  const o = overview([], states);
  assert.deepEqual([o.open, o.regressed, o.fixed, o.verdict], [2, 1, 2, 'blocked']);
  assert.equal(overview([], { fixed: 3 }).verdict, 'clear');
  assert.equal(overview([], {}).verdict, 'none');
  assert.deepEqual(o.split.map((d) => d.type), ['open', 'regressed', 'fixed']);
});

test('the trend runs oldest first, skips runs still counting and has unique labels', async () => {
  const { overview } = await import('../src/core/admin.js');
  const run = (id, n, r, f, extra = {}) => ({ run_id: id, status: 'failed', new_count: n, recurring_count: 0, regressed_count: r, fixed_count: f, ...extra });
  const runs = [run('c', 0, 0, 0, { inFlight: true }), run('b', 0, 4, 0), run('a', 4, 0, 0)];
  const o = overview(runs, { open: 4 });
  assert.equal(o.trend.length, 8, 'two finished runs, four kinds each');
  assert.deepEqual(o.trend.slice(0, 4).map((d) => [d.run, d.kind, d.value]), [['#1', 'New', 4], ['#1', 'Recurring', 0], ['#1', 'Regressed', 0], ['#1', 'Fixed', 0]]);
  assert.equal(o.trend[6].value, 4, 'the newer run regressed 4');
  assert.equal(new Set(o.trend.map((d) => `${d.run}|${d.kind}`)).size, 8);
  assert.deepEqual(overview([run('x', 1, 0, 0, { inFlight: true })], {}).trend, []);
  const many = Array.from({ length: 12 }, (_, i) => run(`r${i}`, 1, 0, 0));
  assert.equal(overview(many, {}).trend.length, 8 * 4);
});
