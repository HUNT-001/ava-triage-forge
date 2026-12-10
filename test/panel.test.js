import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contextRows, diffRows, evidenceView, historyRows } from '../src/core/panel.js';
import { findings, parseReport } from '../src/core/triage.js';

const first = (n) => {
  const [f] = findings(parseReport(readFileSync(new URL(`../fixtures/bug_report_${n}.json`, import.meta.url), 'utf8')), 'run-1');
  return { f, e: f.evidence[0] };
};
const diff = (n) => {
  const { f, e } = first(n);
  return diffRows(e.rtlEntry, e.issEntry, f.field, e.rtl, e.iss);
};

test('the diff highlights the reported field', () => {
  const rows = diff('reg');
  assert.deepEqual(rows.filter((r) => r.differs), [
    { field: 'rd_val', rtl: '0x00000000', iss: '0x00000002', differs: true, primary: true },
  ]);
  assert.equal(rows[0].field, 'pc');
});

test('a trap mismatch also marks the other fields that differ', () => {
  const rows = diff('trap');
  assert.equal(rows.find((r) => r.primary).field, 'trap');
  assert.deepEqual(rows.filter((r) => r.differs).map((r) => r.field), ['disasm', 'trap', 'trap_cause', 'trap_pc']);
  assert.equal(rows.find((r) => r.field === 'trap_cause').rtl, '-');
});

test('without log entries the reported values still show', () => {
  assert.deepEqual(diffRows(null, null, 'rd_val', '0x0', '0x2'),
    [{ field: 'rd_val', rtl: '0x0', iss: '0x2', differs: true, primary: true }]);
});

test('the context window marks the diverging step', () => {
  const { e } = first('mem');
  const rows = contextRows(e.context, e.step);
  assert.deepEqual(rows.filter((r) => r.diverges).map((r) => r.step), ['7']);
  assert.equal(rows.at(-1).memory, 'store 0x80000004 = 0x0000dead');
});

test('history shows each run once, newest first, including the fix', () => {
  const finding = { firstRunId: 'a', regressedRunId: 'c', fixedRunId: null };
  const seen = [{ runId: 'a', at: '1', occurrences: 1 }, { runId: 'c', at: '3', occurrences: 2 }];
  const events = [{ runId: 'a', at: '1', kind: 'new' }, { runId: 'b', at: '2', kind: 'fixed' }, { runId: 'c', at: '3', kind: 'regressed' }];
  assert.deepEqual(historyRows(finding, seen, events).map((r) => [r.runId, r.result, r.occurrences]),
    [['c', 'regressed', 2], ['b', 'fixed', 0], ['a', 'new', 1]]);
});

test('history works for findings stored before events existed', () => {
  const finding = { firstRunId: 'a', regressedRunId: null, fixedRunId: 'c' };
  const seen = [{ runId: 'a', at: '1', occurrences: 1 }, { runId: 'b', at: '2', occurrences: 1 }];
  assert.deepEqual(historyRows(finding, seen, []).map((r) => r.result), ['fixed', 'recurring', 'new']);
});

test('the view survives a finding with no occurrence rows', () => {
  const v = evidenceView({ finding: { sig: 's', state: 'open', repro: 'make x' }, latest: null, seen: [], events: [] });
  assert.equal(v.latest, null);
  assert.equal(v.repro, 'make x');
});
