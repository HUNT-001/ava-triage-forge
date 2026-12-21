import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { foreignReport, looksLikeXml } from '../src/core/adapters.js';
import { unitOf } from '../src/core/admin.js';
import { diagnose } from '../src/core/diagnose.js';
import { reportEvents } from '../src/core/lifecycle.js';
import {
  TriageError, findings, isGenericType, issueDescription, labels, parseReport, signature, summaryLine,
} from '../src/core/triage.js';

const xml = readFileSync(new URL('./fixtures/junit-sample.xml', import.meta.url), 'utf8');

test('JUnit: failures and errors become findings, passes and skips do not', () => {
  const r = parseReport(xml);
  assert.equal(r.status, 'failed');
  assert.equal(r.passed, false);
  assert.deepEqual(r.mismatches.map((m) => [m.mismatch_type, m.differing_field, m.subject]), [
    ['TESTFAIL', 'alu.add', 'test_add_carry'], ['TESTERROR', 'alu.shift', 'test_sra_neg'],
  ]);
  assert.match(r.mismatches[0].description, /expected 0x1 <got> 0x0: AssertionError: assert a \+ b == 1/);
  assert.equal(r.incomplete_reasons, undefined);
});

test('JUnit: the signature is stable and uses the same formula as AVA', () => {
  const [a, b] = findings(parseReport(xml), 'r1');
  assert.equal(a.sig, signature('TESTFAIL', 'alu.add', 'test_add_carry'));
  assert.equal(b.sig, signature('TESTERROR', 'alu.shift', 'test_sra_neg'));
  assert.deepEqual(findings(parseReport(xml), 'r2').map((f) => f.sig), [a.sig, b.sig]);
});

test('JUnit: an all-passing suite is a passing report and a fully skipped one is incomplete', () => {
  const ok = parseReport('<testsuite name="s"><testcase classname="c" name="a"/></testsuite>');
  assert.equal(ok.passed, true);
  assert.deepEqual(ok.mismatches, []);
  const skipped = parseReport('<testsuite name="s"><testcase classname="c" name="a"><skipped/></testcase></testsuite>');
  assert.deepEqual(skipped.incomplete_reasons, ['every test was skipped']);
});

test('JUnit: no test cases is a 400', () => {
  assert.throws(() => parseReport('<testsuite name="s"></testsuite>'), (e) => e instanceof TriageError && e.status === 400);
});

test('JSON test reports: statuses are checked, names are required', () => {
  const r = parseReport(JSON.stringify({ suite: 'smoke', tests: [
    { name: 'boot', status: 'passed' }, { name: 'uart', status: 'failed', message: 'no echo', repro: 'make uart' },
  ] }));
  assert.equal(r.mismatches.length, 1);
  assert.equal(r.mismatches[0].subject, 'uart');
  assert.equal(r.mismatches[0].repro_cmd, 'make uart');
  assert.throws(() => parseReport(JSON.stringify({ tests: [{ name: 'x', status: 'weird' }] })), /status must be/);
  assert.throws(() => parseReport(JSON.stringify({ tests: [{ status: 'passed' }] })), /needs a "name"/);
});

test('AVA reports and bad bodies are unchanged by the adapters', () => {
  assert.equal(foreignReport('{"status":"failed","mismatches":[]}'), null);
  assert.equal(looksLikeXml('{"a":1}'), false);
  assert.throws(() => parseReport('not json'), /not JSON, JUnit XML or a test report/);
});

test('a suite is one test: same key every run, so a clean run fixes the failures', () => {
  const a = reportEvents(parseReport(xml), 'r1');
  const clean = parseReport(xml.replace(/<failure[\s\S]*?<\/failure>/, '').replace(/<error[^>]*\/>/, ''));
  const b = reportEvents(clean, 'r2');
  assert.equal(a.testKey, b.testKey);
  assert.equal(b.events.filter((e) => e.kind === 'finding').length, 0);
});

test('generic findings read as tests in Jira and stay off the hardware twin', () => {
  const [f] = findings(parseReport(xml), 'r1');
  assert.equal(isGenericType(f.type), true);
  assert.equal(summaryLine(f), '[AVA] Failure in test test_add_carry (alu.add)');
  assert.deepEqual(labels(f).slice(0, 3), ['ava', 'ava-test', 'ava-testfail']);
  const table = JSON.stringify(issueDescription(f));
  assert.match(table, /"Message"/);
  assert.doesNotMatch(table, /Spike ISS|"ISS"/);
  assert.equal(unitOf({ mnemonic: f.mnemonic, type: f.type }), 'other');
  assert.equal(diagnose(f, { rtl_value: 'failed', iss_value: 'passed' }), null);
});
