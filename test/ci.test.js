import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ciLinks, ciRows, ciSummary, parseCi } from '../src/core/ci.js';
import { reportEvents } from '../src/core/lifecycle.js';
import { pageBody } from '../src/core/signoff.js';
import {
  TriageError, avaProperty, ciParagraph, findings, fixedComment, issueDescription, parseReport, recurrenceComment,
} from '../src/core/triage.js';
import { evidenceView } from '../src/core/panel.js';
import { fixture } from './support/world.js';

const fail = (m) => new TriageError(m);
const BB = {
  provider: 'bitbucket', workspace: 'acme', repo_full_name: 'acme/chip', commit: '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d',
  branch: 'feature/mul-fix', pr_id: '7', pipeline_uuid: '{1111-2222}', build_number: '42',
};
const withCi = (ci) => JSON.stringify({ ...fixture('reg'), ci });

test('a report without ci is accepted unchanged', () => {
  const r = parseReport(JSON.stringify(fixture('reg')));
  assert.equal('ci' in r, false);
  assert.equal(parseCi(undefined, fail), null);
  assert.equal(parseCi(null, fail), null);
  assert.equal(parseCi({}, fail), null);
  assert.equal(parseCi({ commit: '', branch: null }, fail), null);
});

test('a full Bitbucket ci object is kept, and numbers become strings', () => {
  assert.deepEqual(parseReport(withCi(BB)).ci, BB);
  assert.deepEqual(parseCi({ provider: 'bitbucket', pr_id: 7, build_number: 42 }, fail), { provider: 'bitbucket', pr_id: '7', build_number: '42' });
});

test('unknown ci keys are dropped, not stored', () => {
  assert.deepEqual(parseCi({ provider: 'github', secret: 'x', token: 'y' }, fail), { provider: 'github' });
});

test('a bad ci object is a 400, never silently kept', () => {
  const bad = [
    'text', ['a'], { provider: 'gitlab' }, { provider: 'Bitbucket' }, { commit: 'not-a-hash' }, { commit: 'ab' },
    { repo_full_name: 'no-slash' }, { repo_full_name: 'a/b/c' }, { pr_id: 'seven' }, { build_number: -1 },
    { branch: 'x'.repeat(251) }, { branch: 'a<script>' }, { pipeline_uuid: 'a b' }, { commit: { a: 1 } },
    { workspace: 'x'.repeat(101) }, { build_number: '1'.repeat(13) },
    // a branch must not steer the link to another path on the host
    { branch: '../../other' }, { branch: 'a/../b' }, { branch: './x' },
  ];
  for (const ci of bad) {
    assert.throws(() => parseReport(withCi(ci)), (e) => e instanceof TriageError && e.status === 400, JSON.stringify(ci));
  }
});

test('an oversized ci object is rejected before anything is stored', () => {
  const huge = Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`k${i}`, 'v'.repeat(20)]));
  assert.throws(() => parseCi(huge, fail), /too large/);
});

test('Bitbucket links come only from the documented patterns', () => {
  assert.deepEqual(ciLinks(BB), {
    commit: 'https://bitbucket.org/acme/chip/commits/1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d',
    pr: 'https://bitbucket.org/acme/chip/pull-requests/7',
    branch: 'https://bitbucket.org/acme/chip/branch/feature/mul-fix',
  });
});

test('a missing field omits its link and invents nothing', () => {
  assert.deepEqual(ciLinks({ provider: 'bitbucket', commit: '1a2b3c4d' }), {}, 'no repo, no links');
  assert.deepEqual(ciLinks({ provider: 'bitbucket', repo_full_name: 'acme/chip' }), {});
  assert.deepEqual(Object.keys(ciLinks({ provider: 'bitbucket', repo_full_name: 'acme/chip', commit: '1a2b3c4d' })), ['commit']);
  assert.deepEqual(ciLinks({ repo_full_name: 'acme/chip', commit: '1a2b3c4d' }), {}, 'no provider, no links');
  assert.deepEqual(ciLinks(null), {});
  const rows = ciRows({ provider: 'bitbucket', build_number: '42' });
  assert.deepEqual(rows.map((r) => r.label), ['CI', 'Pipeline']);
  assert.ok(rows.every((r) => !r.href));
});

test('GitHub links', () => {
  const gh = { provider: 'github', repo_full_name: 'HUNT-001/ava', commit: 'abcdef1', branch: 'main', pr_id: '3', pipeline_uuid: '123456', build_number: '9' };
  assert.deepEqual(ciLinks(gh), {
    commit: 'https://github.com/HUNT-001/ava/commit/abcdef1', pipeline: 'https://github.com/HUNT-001/ava/actions/runs/123456',
    pr: 'https://github.com/HUNT-001/ava/pull/3', branch: 'https://github.com/HUNT-001/ava/tree/main',
  });
});

test('the summary line has the short commit and the build number', () => {
  assert.equal(ciSummary(BB), 'Bitbucket Pipelines · acme/chip · 1a2b3c4d · feature/mul-fix · #7 · #42');
});

test('ci travels on every queue event and into the issue property', () => {
  const { events } = reportEvents(parseReport(withCi(BB)), 'run-1');
  assert.ok(events.every((e) => e.ci?.build_number === '42'));
  const [f] = findings(parseReport(withCi(BB)), 'run-1');
  assert.deepEqual(avaProperty(f, BB).ci, BB);
  assert.equal('ci' in avaProperty(f), false);
  const none = reportEvents(parseReport(JSON.stringify(fixture('reg'))), 'run-1').events;
  assert.ok(none.every((e) => !('ci' in e)));
});

test('the Jira description and comments show the build, with links', () => {
  const [f] = findings(parseReport(withCi(BB)), 'run-1');
  const json = JSON.stringify(issueDescription(f, BB));
  assert.match(json, /Found in CI/);
  assert.match(json, /https:\/\/bitbucket\.org\/acme\/chip\/commits\/1a2b3c4d/);
  assert.match(json, /pull-requests\/7/);
  assert.match(JSON.stringify(recurrenceComment(f, BB)), /Found in CI/);
  assert.match(JSON.stringify(fixedComment('run-2', 'abc', BB)), /Found in CI/);
  // Without ci nothing about CI appears.
  assert.doesNotMatch(JSON.stringify(issueDescription(f)), /Found in CI/);
  assert.equal(ciParagraph(null), null);
});

test('the sign-off page has a Build table with the run id and commit', () => {
  const groups = { new: [], regressed: [], recurring: [], fixed: [] };
  const base = { runId: 'bb-42', receivedAt: '2026-12-01T10:00:00Z', testCount: 1, groups, open: [], tests: [], siteUrl: 'https://x', updatedAt: '2026-12-01T10:00:00Z' };
  const html = pageBody({ ...base, ci: BB });
  assert.match(html, /<h2>Build<\/h2>/);
  assert.match(html, /<code>bb-42<\/code>/);
  assert.match(html, /<a href="https:\/\/bitbucket\.org\/acme\/chip\/commits\/1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d">1a2b3c4d<\/a>/);
  assert.match(html, /<h2>New bugs \(0\)<\/h2>/);
  assert.doesNotMatch(pageBody(base), /<h2>Build<\/h2>/);
});

test('the panel view carries first and last seen, occurrences, regressions and the build', () => {
  const finding = { sig: 'd31618c58a41', type: 'REGMISMATCH', field: 'rd_val', mnemonic: 'mul', state: 'regressed', hits: 5, firstRunId: 'r1', lastRunId: 'r4', fixedRunId: null, regressedRunId: 'r4' };
  const events = [
    { runId: 'r4', kind: 'regressed', at: '2026-12-04T00:00:00Z' }, { runId: 'r3', kind: 'fixed', at: '2026-12-03T00:00:00Z' },
    { runId: 'r2', kind: 'recurring', at: '2026-12-02T00:00:00Z' }, { runId: 'r1', kind: 'new', at: '2026-12-01T00:00:00Z' },
  ];
  const span = { firstSeen: '2026-12-01T00:00:00Z', lastSeen: '2026-12-04T00:00:00Z', runs: 3 };
  const v = evidenceView({ finding, latest: { run_id: 'r4', ci_json: JSON.stringify(BB) }, seen: [], events, span });
  assert.equal(v.firstSeenAt, span.firstSeen);
  assert.equal(v.lastSeenAt, span.lastSeen);
  assert.equal(v.runsSeen, 3);
  assert.equal(v.hits, 5);
  assert.equal(v.regressionCount, 1);
  assert.deepEqual(v.regressions.map((r) => r.runId), ['r4']);
  assert.ok(v.ci.some((r) => r.label === 'Commit' && r.href));
  const bare = evidenceView({ finding, latest: null, seen: [], events: [], span: null });
  assert.deepEqual(bare.ci, []);
  assert.equal(bare.regressionCount, 0);
});
