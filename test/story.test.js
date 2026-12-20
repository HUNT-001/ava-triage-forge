import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORY_STEPS, cleanReport, nextStep, storyReports, storyRunId } from '../src/core/story.js';
import { findings, reportComplete, testKey } from '../src/core/triage.js';
import reg from '../fixtures/bug_report_reg.json' with { type: 'json' };

test('the story starts at step 1 and cycles', () => {
  assert.equal(nextStep([]), 1);
  assert.equal(nextStep([{ run_id: 'run-2026' }]), 1);
  assert.equal(nextStep([{ run_id: 'sample-2026' }]), 1);
  assert.equal(nextStep([{ run_id: storyRunId(1, 'x') }]), 2);
  assert.equal(nextStep([{ run_id: storyRunId(2, 'x') }]), 3);
  assert.equal(nextStep([{ run_id: storyRunId(3, 'x') }]), 1);
  assert.equal(STORY_STEPS.length, 3);
});

test('story run ids keep the sample prefix, so they never count as real CI runs', () => {
  assert.ok(storyRunId(2, '2026-12-20-00-00-00').startsWith('sample-'));
  assert.ok(storyRunId(1, 'x'.repeat(30)).length <= 80);
});

test('the clean report is the same test, complete, with nothing to report', () => {
  const c = cleanReport(reg);
  assert.equal(testKey(c), testKey(reg));
  assert.equal(reportComplete(c), true);
  assert.equal(c.passed, true);
  assert.deepEqual(findings(c, 'r'), []);
  assert.ok(findings(reg, 'r').length > 0);
});

test('steps 1 and 3 send the failing reports, step 2 the clean ones', () => {
  const s = [reg];
  assert.equal(storyReports(1, s), s);
  assert.equal(storyReports(3, s), s);
  assert.deepEqual(storyReports(2, s).map((r) => r.passed), [true]);
});

test('the samples include two multiplier bugs, so find-similar has a candidate', async () => {
  const { readFileSync } = await import('node:fs');
  const { findings } = await import('../src/core/triage.js');
  const read = (n) => JSON.parse(readFileSync(new URL(`../fixtures/bug_report_${n}.json`, import.meta.url), 'utf8'));
  const samples = readFileSync(new URL('../src/samples.js', import.meta.url), 'utf8');
  assert.match(samples, /\[reg, regMulh, mem, trap\]/, 'the bundle lists all four');
  const all = ['reg', 'reg_mulh', 'mem', 'trap'].flatMap((n) => findings(read(n), 'r'));
  const sigs = new Set(all.map((f) => f.sig));
  assert.equal(all.length, 4);
  assert.equal(sigs.size, 4, 'four distinct bug signatures');
  const reg = all.filter((f) => f.type === 'REGMISMATCH');
  assert.deepEqual(reg.map((f) => f.mnemonic).sort(), ['mul', 'mulh']);
});
