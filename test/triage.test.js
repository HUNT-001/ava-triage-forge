import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode, mnemonic } from '../src/core/isa.js';
import {
  TriageError, avaProperty, evidenceText, findings, fixedComment, issueDescription, labels, parseReport,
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

test('a new report gives one finding per signature, with summary, labels and property', () => {
  const fs = findings(parseReport(fixture('reg')), 'run-1');
  assert.equal(fs.length, 1);
  const [s] = fs;
  assert.equal(s.sig, 'd31618c58a41');
  assert.equal(summaryLine(s), '[AVA] REGMISMATCH on mul (rd_val) at 0x0000100c');
  assert.deepEqual(labels(s), ['ava', 'ava-regmismatch', 'ava-instr-mul', 'ava-sig-d31618c58a41']);
  assert.deepEqual(avaProperty(s), { sig: 'd31618c58a41', type: 'REGMISMATCH', field: 'rd_val', mnemonic: 'mul' });
});

test('passing reports are accepted, contradictory ones are not', () => {
  const r = parseReport('{"passed":true,"rtl_log":"a.jsonl"}');
  assert.deepEqual(r.mismatches, []);
  assert.equal(r.status, 'passed');
  assert.throws(() => parseReport('{"passed":true,"status":"passed","mismatches":[{}]}'), TriageError);
  assert.throws(() => parseReport('[]'), TriageError);
});

test('fixed comment names the run and the test', () => {
  const json = JSON.stringify(fixedComment('run-9', 'abcd'));
  assert.match(json, /Fixed in run run-9/);
  assert.match(json, /abcd/);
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

test('agent evidence for a failing test has no RTL or ISS wording', () => {
  const txt = evidenceText({
    sig: 'da8b59dcf98e', type: 'TESTFAIL', mnemonic: 'test_add_carry', field: 'alu.add', hits: 1, runs: ['r1'],
    recent: [{ runId: 'r1', step: null, pc: null, rtl: 'failed', iss: 'passed', description: 'assert 0 == 1' }],
  });
  assert.match(txt, /run r1: test test_add_carry failed\. assert 0 == 1/);
  assert.doesNotMatch(txt, /iss=|pc null/);
});
