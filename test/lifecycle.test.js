import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MAX_EVIDENCE_PER_EVENT, OUTCOME, batches, nextState, pickDone, planFinding, planFixes, reportEvents,
} from '../src/core/lifecycle.js';
import { parseReport, testKey } from '../src/core/triage.js';

const fixture = (n) => parseReport(readFileSync(new URL(`../fixtures/bug_report_${n}.json`, import.meta.url), 'utf8'));
// The same test as bug_report_reg.json, after the mul bug is fixed.
const passedReg = () => fixture('reg_pass');

test('a report becomes one event per signature plus one test event', () => {
  const { testKey: t, events } = reportEvents(fixture('reg'), 'run-1');
  assert.equal(events.length, 2);
  assert.equal(events[0].kind, 'finding');
  assert.equal(events[0].finding.sig, 'd31618c58a41');
  assert.equal(events[0].testKey, t);
  assert.deepEqual(events[1], {
    kind: 'test', runId: 'run-1', testKey: t, passed: false, complete: true, status: 'failed',
    sigs: ['d31618c58a41'], reprocmd: '--seed 7', rtlLog: 'rtl_fail_reg.commitlog.jsonl',
  });
});

test('the test key ties a passing report to the failing one it replaces', () => {
  assert.equal(testKey(passedReg()), testKey(fixture('reg')));
  assert.notEqual(testKey(fixture('reg')), testKey(fixture('mem')));
  const { events } = reportEvents(passedReg(), 'run-2');
  assert.equal(events.length, 1);
  assert.equal(events[0].passed, true);
  assert.deepEqual(events[0].sigs, []);
});

test('evidence carries trimmed context and entries without null fields', () => {
  const [ev] = reportEvents(fixture('trap'), 'run-1').events[0].finding.evidence;
  assert.ok(ev.context.length > 0 && ev.context.length <= 12);
  assert.ok(ev.context.every((c) => c.step >= ev.step - 8 && c.step <= ev.step + 3));
  assert.equal(ev.rtlEntry.rd, undefined);
  assert.equal(ev.issEntry.trap_cause, '0x00000002');
});

test('events stay under the async event size limits', () => {
  const r = fixture('reg');
  const big = { ...r.mismatches[0], description: 'x'.repeat(50_000) };
  r.mismatches = Array.from({ length: 40 }, (_, i) => ({ ...big, step: i }));
  const { events } = reportEvents(r, 'run-1');
  assert.equal(events[0].finding.hits, 40);
  assert.ok(events[0].finding.evidence.length <= MAX_EVIDENCE_PER_EVENT);
  assert.ok(Buffer.byteLength(JSON.stringify(events[0])) <= 90_000);
  const many = Array.from({ length: 120 }, (_, i) => ({ kind: 'x', i, pad: 'y'.repeat(3000) }));
  const bs = batches(many);
  assert.equal(bs.flat().length, 120);
  for (const b of bs) {
    assert.ok(b.length <= 50);
    assert.ok(Buffer.byteLength(JSON.stringify(b.map((body) => ({ body })))) <= 200 * 1024);
  }
});

test('finding planning: new, duplicate, occurrence, recurring, regressed, unfix', () => {
  const open = { issueKey: 'AVA-1', state: 'open', lastRunId: 'run-1', fixedRunId: null };
  assert.equal(planFinding('run-1', null, false), 'create');
  assert.equal(planFinding('run-1', open, true), 'duplicate');
  assert.equal(planFinding('run-1', open, false), 'occurrence');
  assert.equal(planFinding('run-2', open, false), 'recur');
  const fixed = { ...open, state: 'fixed', fixedRunId: 'run-2' };
  assert.equal(planFinding('run-3', fixed, false), 'regress');
  assert.equal(planFinding('run-2', fixed, false), 'unfix');
  assert.equal(nextState('create'), 'open');
  assert.equal(nextState('regress', fixed), 'regressed');
  assert.equal(nextState('unfix', fixed), 'open');
  assert.equal(nextState('recur', { state: 'regressed' }), 'regressed');
  assert.deepEqual(OUTCOME, { create: 'new', recur: 'recurring', regress: 'regressed' });
});

test('fix planning: fixed only when the test ran clean and no other test shows it', () => {
  const prior = [{ sig: 'aaa', issueKey: 'AVA-1' }, { sig: 'bbb', issueKey: 'AVA-2' }, { sig: 'ccc', issueKey: 'AVA-3' }];
  const ran = { complete: true, sigs: ['bbb'] };
  assert.deepEqual(planFixes(ran, prior, new Set(['ccc'])).map((f) => f.issueKey), ['AVA-1']);
  // A comparison that stopped early proves nothing.
  assert.deepEqual(planFixes({ complete: false, sigs: [] }, prior, new Set()), []);
  // A passing report fixes everything this test showed.
  assert.equal(planFixes({ complete: true, sigs: [] }, prior, new Set()).length, 3);
});

test('a full lifecycle over four runs', () => {
  // The consumer's state as a map; run the planners in order.
  const store = new Map();
  const occ = new Set();
  const apply = (report, runId) => {
    const { events } = reportEvents(report, runId);
    const out = [];
    for (const e of events.filter((x) => x.kind === 'finding')) {
      const id = `${e.finding.sig}|${runId}|${e.testKey}`;
      const k = store.get(e.finding.sig) ?? null;
      const action = planFinding(runId, k, occ.has(id));
      out.push(action);
      if (action === 'duplicate') continue;
      store.set(e.finding.sig, {
        issueKey: k?.issueKey ?? 'AVA-1', state: nextState(action, k), lastRunId: runId, fixedRunId: null, test: e.testKey,
      });
      occ.add(id);
    }
    const t = events.find((x) => x.kind === 'test');
    const prior = [...store.entries()]
      .filter(([, v]) => v.test === t.testKey && v.state !== 'fixed')
      .map(([sig, v]) => ({ sig, issueKey: v.issueKey }));
    for (const fx of planFixes(t, prior, new Set())) {
      store.set(fx.sig, { ...store.get(fx.sig), state: 'fixed', fixedRunId: runId });
      out.push('fixed');
    }
    return out;
  };
  assert.deepEqual(apply(fixture('reg'), 'r1'), ['create']);
  assert.deepEqual(apply(fixture('reg'), 'r1'), ['duplicate']);
  assert.deepEqual(apply(fixture('reg'), 'r2'), ['recur']);
  assert.deepEqual(apply(passedReg(), 'r3'), ['fixed']);
  assert.deepEqual(apply(fixture('reg'), 'r4'), ['regress']);
  assert.equal(store.get('d31618c58a41').state, 'regressed');
});

test('closing a fixed bug never picks a release status over Done', () => {
  const t = (id, name, key = 'done') => ({ id, to: { name, statusCategory: { key } } });
  assert.equal(pickDone([t('1', 'To Do', 'new'), t('2', 'Released'), t('3', 'Done')]).id, '3');
  assert.equal(pickDone([t('2', 'Shipped')]).id, '2');
  assert.equal(pickDone([t('2', 'Released'), t('4', "Won't do")]), null);
  assert.equal(pickDone([]), null);
});
