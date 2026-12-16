import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN_PLACEHOLDER, checklist, formatTime, issueSearchPath, sendSnippets } from '../src/core/admin.js';

const done = (state) => checklist(state).filter((i) => i.done).map((i) => i.id);

test('a fresh install has nothing ticked', () => {
  assert.deepEqual(done({}), []);
  assert.deepEqual(done({ config: { projectKey: 'AVA', fromEnv: true } }), []);
});

test('the checklist follows what is stored', () => {
  const state = { config: { projectKey: 'AVA' }, token: { last4: 'abcd' }, runs: [{ run_id: 'sample-1' }] };
  assert.deepEqual(done(state), ['project', 'token', 'sample']);
  state.runs.push({ run_id: 'run-1' });
  assert.deepEqual(done(state), ['project', 'token', 'sample', 'real']);
});

test('snippets carry the URL, and the token only when it is known', () => {
  const url = 'https://x.example/trigger';
  // The Bitbucket and GitHub steps read the URL and token from repository variables.
  for (const s of sendSnippets(url, 'ava_secret')) assert.ok(s.id === 'bitbucket' || s.text.includes(url), s.id);
  const [bash, ps, bb, gh] = sendSnippets(url, 'ava_secret');
  assert.ok(!bb.text.includes('ava_secret') && !bb.text.includes(url));
  assert.ok(bash.text.includes("AVA_INGEST_TOKEN='ava_secret'"));
  assert.ok(ps.text.includes("$env:AVA_INGEST_TOKEN = 'ava_secret'"));
  assert.ok(!gh.text.includes('ava_secret'), 'the workflow file reads a repository secret');
  assert.ok(sendSnippets(url)[0].text.includes(TOKEN_PLACEHOLDER));
});

test('a run links to a search for its issues', () => {
  assert.equal(decodeURIComponent(issueSearchPath(['AVA-1', 'AVA-2'])), '/issues/?jql=key in (AVA-1, AVA-2) ORDER BY key ASC');
});

test('times are shown in the viewer zone', () => {
  assert.match(formatTime('2026-12-10T02:03:00Z', 'en_US', 'Asia/Kolkata'), /Dec 10, 2026.*7:33/);
  assert.match(formatTime('2026-12-10T02:03:00Z', 'en_US', 'Not/AZone'), /2026/);
  assert.equal(formatTime(null), '-');
});
