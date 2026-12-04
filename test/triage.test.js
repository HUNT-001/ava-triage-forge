import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode, mnemonic } from '../src/core/isa.js';
import {
  TriageError, evidenceText, findings, issueDescription, labels, parseReport, plan,
  signature, summaryLine,
} from '../src/core/triage.js';

const fixture = (n) => readFileSync(new URL(`../fixtures/bug_report_${n}.json`, import.meta.url), 'utf8');

test('decoder and disasm agree on the words AVA logs', () => {
  assert.equal(decode(0x02208533), 'mul');
  assert.equal(decode(0x00100093), 'addi');
  assert.equal(mnemonic({ disasm: 'nop' }), 'addi');
  assert.equal(mnemonic({ instr: '0x02208533' }), 'mul');
  assert.equal(mnemonic({}), 'unknown');
});

test('signature matches ava-relate-graph for the same bug', () => {
  // python: sha256(b"REGMISMATCH|rd_val|mul").hexdigest()[:12]
  assert.equal(signature('REGMISMATCH', 'rd_val', 'mul'), 'd31618c58a41');
});

test('bad bodies are 400s, not crashes', () => {
  for (const body of ['', 'not json', '{}', '{"status":"failed"}']) {
    assert.throws(() => parseReport(body), TriageError);
  }
  assert.throws(() => parseReport('x'.repeat(2_000_001)), (e) => e.status === 413);
});

test('a new report plans one issue per signature', () => {
  const steps = plan(parseReport(fixture('reg')), 'run-1', new Map());
  assert.equal(steps.length, 1);
  const [s] = steps;
  assert.equal(s.action, 'create');
  assert.equal(s.sig, 'd31618c58a41');
  assert.equal(summaryLine(s), '[AVA] REGMISMATCH on mul (rd_val) at 0x0000100c');
  assert.deepEqual(labels(s), ['ava', 'ava-regmismatch', 'ava-instr-mul', 'ava-sig-d31618c58a41']);
});

test('a known signature in a new run recurs; the same run re-sent is a duplicate', () => {
  const report = parseReport(fixture('reg'));
  const known = new Map([['d31618c58a41', { issueKey: 'AVA-1', runs: ['run-1'], hits: 1 }]]);
  assert.equal(plan(report, 'run-2', known)[0].action, 'recur');
  assert.equal(plan(report, 'run-1', known)[0].action, 'duplicate');
  assert.equal(plan(report, 'run-2', known)[0].issueKey, 'AVA-1');
});

test('repeated mismatches with one signature collapse into one finding', () => {
  const r = parseReport(fixture('reg'));
  r.mismatches.push({ ...r.mismatches[0], step: 9 });
  const f = findings(r, 'run-1');
  assert.equal(f.length, 1);
  assert.equal(f[0].evidence.length, 2);
});

test('issue description is valid-looking ADF with evidence and repro', () => {
  const [f] = findings(parseReport(fixture('mem')), 'run-1');
  const doc = issueDescription(f);
  assert.equal(doc.type, 'doc');
  assert.equal(doc.version, 1);
  const kinds = doc.content.map((n) => n.type);
  assert.ok(kinds.includes('table'));
  assert.ok(kinds.includes('codeBlock'));
  const json = JSON.stringify(doc);
  assert.ok(json.includes('0x80000004') || json.includes('MEMMISMATCH'));
});

test('evidence text for the agent names values and runs', () => {
  const txt = evidenceText({
    sig: 'abc', type: 'REGMISMATCH', mnemonic: 'mul', field: 'rd_val', hits: 2,
    runs: ['r1', 'r2'], recent: [{ runId: 'r2', step: 4, pc: '0x100c', disasm: 'mul x10,x1,x2', rtl: '0x0', iss: '0x2', description: 'x10 differs' }],
    repro: 'python compare.py',
  });
  assert.match(txt, /2 run\(s\): r1, r2/);
  assert.match(txt, /rtl=0x0 iss=0x2/);
  assert.match(txt, /Reproduce: python compare.py/);
});
