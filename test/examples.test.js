import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { BITBUCKET_SCRIPT } from '../src/core/admin.js';

const read = (n) => readFileSync(new URL(`../examples/${n}`, import.meta.url), 'utf8');

// A `|` block scalar is indent-sensitive: a line inside one that lands at or
// left of the block's own indent silently ends it early, so a shell snippet
// with an embedded blank line at column 0 can look fine to `bash -n` (which
// only ever sees the extracted text) while being invalid YAML. Catches that.
for (const file of ['bitbucket-pipelines.yml', 'ava-github-action.yml']) {
  test(`${file} parses as YAML`, () => {
    assert.doesNotThrow(() => parseYaml(read(file)));
  });
}

test('the Bitbucket example carries exactly the script the admin page shows', () => {
  const yml = read('bitbucket-pipelines.yml');
  for (const line of BITBUCKET_SCRIPT.split('\n').filter(Boolean)) {
    assert.ok(yml.includes(line), `missing: ${line.slice(0, 60)}`);
  }
});

test('the Bitbucket example uses the documented variables and keeps its promises', () => {
  const yml = read('bitbucket-pipelines.yml');
  for (const v of ['BITBUCKET_WORKSPACE', 'BITBUCKET_REPO_FULL_NAME', 'BITBUCKET_COMMIT', 'BITBUCKET_BRANCH',
    'BITBUCKET_PR_ID', 'BITBUCKET_PIPELINE_UUID', 'BITBUCKET_BUILD_NUMBER']) assert.ok(yml.includes(v), v);
  assert.match(yml, /set -euo pipefail/, 'a failed post stops the step');
  assert.match(yml, /Secured/, 'the token is a secured variable');
  assert.doesNotMatch(yml, /ava_[A-Za-z0-9_-]{20,}/, 'no token in the file');
  assert.match(yml, /key: "ava-triage"/, 'the status has its own key');
  assert.match(yml, /statuses\/build"/);
  // A status problem is a warning; a post problem exits 1.
  assert.match(yml, /\|\| echo "warning: could not set the AVA Triage commit status"/);
  assert.match(yml, /status FAILED "Could not send the AVA reports to Jira"\n\s+exit 1/);
});

test('the GitHub example reads the token from secrets and fails on a failed post', () => {
  const yml = read('ava-github-action.yml');
  assert.match(yml, /secrets\.AVA_INGEST_TOKEN/);
  assert.match(yml, /set -euo pipefail/);
  assert.match(yml, /--fail-with-body/);
  assert.match(yml, /provider github/);
});

test('the script is valid bash', async () => {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync('bash', ['-n'], { input: BITBUCKET_SCRIPT, encoding: 'utf8' });
  if (r.error) return; // no bash on this machine
  assert.equal(r.status, 0, r.stderr);
});
