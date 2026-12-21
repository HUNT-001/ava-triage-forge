import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gateVerdict, projectPageAccess } from '../src/core/gate.js';

const f = (issueKey, state) => ({ issueKey, state });

test('regressed rule: allows when nothing regressed, even if bugs are open', () => {
  assert.equal(gateVerdict([f('AVA-1', 'open'), f('AVA-2', 'fixed')], 'regressed').result, true);
  assert.equal(gateVerdict([], 'regressed').result, true);
});

test('regressed rule: blocks and names the regressed bugs', () => {
  const v = gateVerdict([f('AVA-1', 'open'), f('AVA-2', 'regressed')], 'regressed');
  assert.equal(v.result, false);
  assert.match(v.errorMessage, /AVA-2/);
  assert.doesNotMatch(v.errorMessage, /AVA-1/);
  assert.match(v.errorMessage, /1 bug is regressed/);
});

test('sign-off rule: blocks on open or regressed, allows when all fixed', () => {
  assert.equal(gateVerdict([f('AVA-1', 'open')], 'signoff').result, false);
  assert.equal(gateVerdict([f('AVA-1', 'fixed')], 'signoff').result, true);
});

test('the message lists at most five keys and counts the rest', () => {
  const many = Array.from({ length: 8 }, (_, i) => f(`AVA-${i + 1}`, 'regressed'));
  const v = gateVerdict(many, 'regressed');
  assert.match(v.errorMessage, /8 bugs are regressed/);
  assert.match(v.errorMessage, /and 3 more/);
  assert.doesNotMatch(v.errorMessage, /AVA-6/);
});

test('an unknown mode falls back to the regressed rule', () => {
  assert.equal(gateVerdict([f('AVA-1', 'open')], 'nope').result, true);
});

test('project page access: needs a configured project and the matching page', () => {
  assert.equal(projectPageAccess('', 'AVA').ok, false);
  assert.equal(projectPageAccess('AVA', 'AVA').ok, true);
  assert.equal(projectPageAccess('AVA', undefined).ok, true);
  const other = projectPageAccess('AVA', 'WEB');
  assert.equal(other.ok, false);
  assert.match(other.reason, /project AVA/);
});

import { readFileSync } from 'node:fs';
import { impactOf } from '../src/core/impact-report.js';

test('impactOf counts mismatches and distinct bugs from the real fixtures', () => {
  const names = ['bug_report_reg.json', 'bug_report_mem.json', 'bug_report_reg_mulh.json', 'bug_report_trap.json', 'bug_report_reg_pass.json'];
  const r = impactOf(names.map((n) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8')));
  assert.equal(r.reports, 5);
  assert.equal(r.issues <= r.mismatches, true);
  assert.equal(r.avoided, r.mismatches - r.issues);
  assert.equal(impactOf([]).issues, 0);
  assert.equal(impactOf(['not json']).skipped, 1);
});

test('the keys are listed in numeric order', () => {
  const v = gateVerdict([{ issueKey: 'AVA-10', state: 'regressed' }, { issueKey: 'AVA-8', state: 'regressed' }, { issueKey: 'AVA-9', state: 'regressed' }]);
  assert.deepEqual(v.blocking, ['AVA-8', 'AVA-9', 'AVA-10']);
  assert.match(v.errorMessage, /AVA-8, AVA-9, AVA-10\./);
});
