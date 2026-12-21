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

test('readiness: the gate, its checks and the headline follow the bugs', async () => {
  const { readiness } = await import('../src/core/admin.js');
  const run = (status, extra = {}) => ({ run_id: 'r', status, new_count: 0, recurring_count: 0, regressed_count: 0, fixed_count: 0, ...extra });
  const bug = (key, state, type = 'REGMISMATCH', hits = 1) => ({ key, state, type, mnemonic: 'mul', hits });
  const blocked = readiness([run('failed')], [bug('AVA-1', 'regressed'), bug('AVA-2', 'open'), bug('AVA-3', 'fixed')]);
  assert.equal(blocked.verdict, 'blocked');
  assert.equal(blocked.headline, 'Not ready for sign-off');
  assert.match(blocked.sub, /2 of 3 known bugs still open, 1 of them back after a fix/);
  assert.deepEqual(blocked.checks.map((c) => c.pass), [false, false, false]);
  assert.ok(Math.abs(blocked.fixedShare - 1 / 3) < 1e-9);
  const clear = readiness([run('passed')], [bug('AVA-1', 'fixed')]);
  assert.equal(clear.headline, 'Ready for sign-off');
  assert.deepEqual(clear.checks.map((c) => c.pass), [true, true, true]);
  const empty = readiness([], []);
  assert.deepEqual([empty.verdict, empty.checks.length, empty.fixedShare, empty.runCount], ['none', 0, 0, '0']);
});

test('readiness: a run still counting is not the latest result', async () => {
  const { readiness } = await import('../src/core/admin.js');
  const r = readiness([{ run_id: 'b', status: 'failed', inFlight: true }, { run_id: 'a', status: 'passed' }], [{ key: 'A-1', state: 'fixed', type: 'T', hits: 1 }]);
  assert.equal(r.checks.find((c) => c.id === 'run').pass, true);
});

test('bug list: regressed first, then open, then fixed, capped with a count of the rest', async () => {
  const { bugRows, byType } = await import('../src/core/admin.js');
  const bugs = [
    { key: 'AVA-9', state: 'fixed', type: 'A', hits: 5 },
    { key: 'AVA-2', state: 'open', type: 'B', hits: 1 },
    { key: 'AVA-10', state: 'regressed', type: 'A', hits: 1 },
    { key: 'AVA-3', state: 'regressed', type: 'A', hits: 3 },
    { key: 'AVA-4', state: 'weird', type: 'A', hits: 1 },
  ];
  const { rows, more } = bugRows(bugs, 3);
  assert.deepEqual(rows.map((b) => b.key), ['AVA-3', 'AVA-10', 'AVA-2']);
  assert.equal(more, 1);
  assert.deepEqual(byType(bugs), [{ type: 'A', value: 3 }, { type: 'B', value: 1 }]);
});

test('timeline: finished runs only, oldest first, numbered, capped', async () => {
  const { timeline } = await import('../src/core/admin.js');
  const runs = [{ status: 'failed', inFlight: true }, ...[3, 2, 1].map((n) => ({ status: n === 1 ? 'passed' : 'failed', new_count: n, regressed_count: 0, fixed_count: 1 }))];
  const t = timeline(runs);
  assert.deepEqual(t.map((m) => m.label), ['Run 1', 'Run 2', 'Run 3']);
  assert.deepEqual(t.map((m) => m.status), ['passed', 'failed', 'failed']);
  assert.equal(t[0].news, 1);
  const many = Array.from({ length: 9 }, () => ({ status: 'passed' }));
  assert.equal(timeline(many).length, 6);
  assert.equal(timeline(many).at(-1).label, 'Run 9');
});

test('gate stages: the first unfinished stage is current, the rest not reached', async () => {
  const { readiness } = await import('../src/core/admin.js');
  const bug = (state) => ({ key: 'A-1', state, type: 'T', hits: 1 });
  const st = (runs, bugs) => readiness(runs, bugs).stages.map((x) => x.status);
  assert.deepEqual(st([{ status: 'failed' }], [bug('open'), bug('fixed')]), ['visited', 'visited', 'current', 'unvisited']);
  assert.deepEqual(st([{ status: 'passed' }], [bug('fixed')]), ['visited', 'visited', 'visited', 'visited']);
  assert.deepEqual(st([], []), ['current', 'unvisited', 'unvisited', 'unvisited']);
  const mid = readiness([{ status: 'failed' }], [bug('open'), bug('fixed')]).stages[2];
  assert.equal(mid.percentageComplete, 50);
  assert.equal(mid.label, 'Bugs fixed (1/2)');
});

test('impact: occurrences stored against the issues they became', async () => {
  const { impact } = await import('../src/core/admin.js');
  assert.deepEqual(impact({ occurrences: 12, tests: 4 }, 4), { occurrences: 12, tests: 4, issues: 4, avoided: 8, perIssue: 3 });
  assert.deepEqual(impact({ occurrences: 0 }, 0), { occurrences: 0, tests: 0, issues: 0, avoided: 0, perIssue: 0 });
  assert.equal(impact({ occurrences: 2 }, 5).avoided, 0);
  assert.equal(impact({ occurrences: 7 }, 3).perIssue, 2.3);
  assert.equal(impact(undefined, undefined).issues, 0);
});

test('lifecycle: events oldest first with readable labels', async () => {
  const { lifecycle } = await import('../src/core/admin.js');
  const t = lifecycle([
    { kind: 'regressed', runId: 'r3', at: '2026-12-03T00:00:00Z' },
    { kind: 'new', runId: 'r1', at: '2026-12-01T00:00:00Z' },
    { kind: 'fixed', runId: 'r2', at: '2026-12-02T00:00:00Z' },
  ]);
  assert.deepEqual(t.map((e) => e.label), ['Detected', 'Fixed', 'Regressed']);
  assert.deepEqual(t.map((e) => e.runId), ['r1', 'r2', 'r3']);
});

test('unitOf puts a bug on the unit that runs its instruction', async () => {
  const { unitOf } = await import('../src/core/admin.js');
  assert.equal(unitOf({ mnemonic: 'mul', type: 'REGMISMATCH' }), 'muldiv');
  assert.equal(unitOf({ mnemonic: 'mulh', type: 'REGMISMATCH' }), 'muldiv');
  assert.equal(unitOf({ mnemonic: 'remu', type: 'REGMISMATCH' }), 'muldiv');
  assert.equal(unitOf({ mnemonic: 'sw', type: 'MEMMISMATCH' }), 'lsu');
  assert.equal(unitOf({ mnemonic: 'lbu', type: 'REGMISMATCH' }), 'lsu');
  assert.equal(unitOf({ mnemonic: 'addi', type: 'TRAPMISMATCH' }), 'csr');
  assert.equal(unitOf({ mnemonic: 'ecall', type: 'REGMISMATCH' }), 'csr');
  assert.equal(unitOf({ mnemonic: 'bne', type: 'PCMISMATCH' }), 'branch');
  assert.equal(unitOf({ mnemonic: 'add', type: 'REGMISMATCH' }), 'alu');
  assert.equal(unitOf({}), 'alu');
});

test('unitStats: every unit is listed, bugs sorted worst first, empty units say none', async () => {
  const { unitStats, UNITS } = await import('../src/core/admin.js');
  const bugs = [
    { key: 'AVA-9', mnemonic: 'mul', type: 'REGMISMATCH', state: 'fixed' },
    { key: 'AVA-11', mnemonic: 'mulh', type: 'REGMISMATCH', state: 'regressed' },
    { key: 'AVA-8', mnemonic: 'sw', type: 'MEMMISMATCH', state: 'open' },
    { key: 'AVA-1', mnemonic: 'sw', type: 'MEMMISMATCH', state: 'junk' },
  ];
  const u = Object.fromEntries(unitStats(bugs).map((x) => [x.id, x]));
  assert.equal(Object.keys(u).length, UNITS.length);
  assert.deepEqual(u.muldiv.bugs.map((b) => b.key), ['AVA-11', 'AVA-9']);
  assert.equal(u.muldiv.worst, 'regressed');
  assert.deepEqual(u.muldiv.counts, { regressed: 1, open: 0, fixed: 1 });
  assert.equal(u.lsu.total, 1);
  assert.equal(u.lsu.worst, 'open');
  assert.equal(u.regfile.worst, 'none');
});

// ---- diagnose ----
import { decodeInstr, bitDiff, diagnose } from '../src/core/diagnose.js';

test('decodeInstr splits an R-type word into its fields', () => {
  const d = decodeInstr('0x022095b3'); // mulh x11,x1,x2
  assert.equal(d.fmt, 'R');
  assert.equal(d.rd, 11); assert.equal(d.rs1, 1); assert.equal(d.rs2, 2);
  assert.equal(d.funct3, 1); assert.equal(d.funct7, 1); assert.equal(d.opcode, 0x33);
  assert.equal(decodeInstr('nope'), null);
  assert.equal(decodeInstr('0x00000000'), null);
});

test('bitDiff lists the differing bits and names the pattern', () => {
  const d = bitDiff('0x00000002', '0x00000000');
  assert.deepEqual(d.bits, [1]);
  assert.equal(d.pattern, 'ref-zero');
  assert.equal(bitDiff('0x80000001', '0x00000001').pattern, 'sign');
  assert.equal(bitDiff('-', '0x1'), null);
});

test('diagnose gives the expected value, the target register and hints', () => {
  const r = diagnose({ type: 'REGMISMATCH', field: 'rd_val', mnemonic: 'mulh' },
    { instr: '0x022095b3', disasm: 'mulh x11,x1,x2', pc: '0x0000100c', rtl_value: '0x00000002', iss_value: '0x00000000' });
  assert.equal(r.unit, 'muldiv');
  assert.equal(r.target, 'x11');
  assert.match(r.summary, /x11 should be 0x00000000/);
  assert.ok(r.hints.some((h) => /signedness/.test(h)));
  assert.equal(diagnose(null, null), null);
});

import { bitStrip } from '../src/core/diagnose.js';
import { evidenceView } from '../src/core/panel.js';

test('bitStrip marks only the differing bits, grouped by byte', () => {
  const strip = bitStrip(bitDiff('0x00000002', '0x00000000'));
  assert.equal(strip, '\u25A1\u25A1\u25A1\u25A1\u25A1\u25A1\u25A1\u25A1 \u25A1\u25A1\u25A1\u25A1\u25A1\u25A1\u25A1\u25A1 \u25A1\u25A1\u25A1\u25A1\u25A1\u25A1\u25A1\u25A1 \u25A1\u25A1\u25A1\u25A1\u25A1\u25A1\u25A0\u25A1');
  assert.equal(bitStrip(null), '');
});

test('evidenceView carries the diagnosis for the issue panel', () => {
  const finding = { sig: 'abcdef012345', type: 'REGMISMATCH', field: 'rd_val', mnemonic: 'mulh', state: 'regressed', hits: 2, firstRunId: 'a', lastRunId: 'b' };
  const latest = { run_id: 'b', step: 4, pc: '0x0000100c', instr: '0x022095b3', disasm: 'mulh x11,x1,x2', rtl_value: '0x00000002', iss_value: '0x00000000', description: '', repro: 'make sim' };
  const v = evidenceView({ finding, latest, seen: [], events: [] });
  assert.equal(v.diagnosis.unit, 'muldiv');
  assert.equal(v.diagnosis.target, 'x11');
  assert.equal(evidenceView({ finding, latest: null, seen: [], events: [] }).diagnosis, null);
});
