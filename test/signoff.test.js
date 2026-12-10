import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageBody, pageTitle, runStatus, verdict } from '../src/core/signoff.js';

const ran = (testKey, lastPassed = true) => ({ testKey, lastRunId: 'r2', lastPassed, reprocmd: '--seed 7' });
const bug = { issueKey: 'AVA-1', type: 'REGMISMATCH', mnemonic: 'mul', field: 'rd_val', state: 'regressed' };
const none = { new: [], regressed: [], recurring: [], fixed: [] };
const body = (over) => pageBody({
  runId: 'r2', receivedAt: '2026-12-10T02:00:00Z', testCount: 1, groups: none, open: [], tests: [ran('a')],
  siteUrl: 'https://x.atlassian.net', updatedAt: '2026-12-10T02:01:00Z', ...over,
});

test('signed off only when nothing is open and every known test ran and passed', () => {
  assert.equal(verdict('r2', [], [ran('a'), ran('b')]).signedOff, true);
  assert.deepEqual(verdict('r2', [bug], [ran('a')]).reasons, ['1 bug(s) still open']);
  assert.deepEqual(verdict('r2', [], [ran('a'), { testKey: 'b', lastRunId: 'r1', lastPassed: true }]).reasons,
    ['1 test(s) did not run']);
  assert.deepEqual(verdict('r2', [], [ran('a', false)]).reasons, ['1 test(s) did not pass']);
  assert.equal(verdict('r2', [], []).signedOff, false);
});

test('the page shows the verdict and links each bug to Jira', () => {
  const html = body({ groups: { ...none, regressed: [bug] }, open: [bug] });
  assert.ok(html.includes('Not signed off'));
  assert.ok(html.includes('href="https://x.atlassian.net/browse/AVA-1"'));
  assert.ok(html.includes('<h2>Regressed (1)</h2>'));
  assert.ok(body({}).includes('>Signed off<'));
});

test('text from a report cannot break out of the markup', () => {
  const html = body({ open: [{ ...bug, mnemonic: '<script>&"' }] });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&#60;script&#62;&#38;&#34;'));
});

test('one page per run', () => {
  assert.equal(pageTitle('run-1'), 'AVA sign-off: run-1');
});

test('only the latest run has a live verdict', () => {
  const data = {
    run: { run_id: 'r2', received_at: 'x', reports: 1, confluence_page_id: '9' },
    latestRunId: 'r2', groups: { ...none, regressed: [bug] }, open: [bug], tests: [ran('a')],
  };
  const live = runStatus(data);
  assert.equal(live.signedOff, false);
  assert.deepEqual(live.counts, { new: 0, regressed: 1, recurring: 0, fixed: 0 });
  assert.equal(live.pageId, '9');
  const old = runStatus({ ...data, latestRunId: 'r3' });
  assert.equal(old.current, false);
  assert.equal(old.signedOff, null);
});
