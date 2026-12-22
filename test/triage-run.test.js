import { test } from 'node:test';
import assert from 'node:assert/strict';
import { triageRunText } from '../src/core/triage-run.js';

const row = (issue_key, type, mnemonic) => ({ issue_key, type, mnemonic, field: 'rd_val' });

test('bugs are grouped by unit, regressions first, with a draft comment', () => {
  const text = triageRunText('r5', {
    new: [row('AVA-10', 'TRAPMISMATCH', 'addi')],
    regressed: [row('AVA-9', 'REGMISMATCH', 'mul'), row('AVA-11', 'REGMISMATCH', 'mulh')],
    recurring: [row('AVA-8', 'MEMMISMATCH', 'sw')],
    fixed: [row('AVA-2', 'REGMISMATCH', 'add')],
  });
  assert.match(text, /4 bug\(s\) in 3 unit\(s\)/);
  assert.ok(text.indexOf('- MUL / DIV: AVA-9') < text.indexOf('- Load / Store: AVA-8'));
  assert.match(text, /MUL \/ DIV: AVA-9 .*AVA-11 .*Probably one root cause/);
  assert.match(text, /Fixed in this run: AVA-2\./);
  assert.match(text, /not posted/);
  assert.match(text, /Back after a fix: AVA-9, AVA-11\./);
});

test('a run with no bugs says so', () => {
  assert.equal(triageRunText('r6', { new: [], regressed: [], recurring: [], fixed: [] }), 'Run r6 shows no bug.');
  assert.equal(triageRunText('r6', { fixed: [row('AVA-2', 'X', 'add')] }), 'Run r6 shows no bug. It fixed AVA-2.');
});

test('generic test failures group under Other', () => {
  const text = triageRunText('r7', { new: [row('AVA-12', 'TESTFAIL', 'test_add_carry')] });
  assert.match(text, /- Other: AVA-12/);
});
