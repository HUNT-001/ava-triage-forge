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

// The one line below is the single intentional difference between BITBUCKET_SCRIPT
// (src/core/admin.js, owned by another session right now -- not edited here) and the
// example file: the find is scoped to $AVA_REPORT_DIR (default ".", so unset it behaves
// exactly as before) instead of always searching the whole repo from "." literally.
// When admin.js is updated to match, this carve-out, and OLD_FIND/NEW_FIND, should go.
const SCOPED = new Map([
  ['find . -name \'bug_report*.json\' -not -path \'./.git/*\' -not -path \'./node_modules/*\' | sort > "$LIST"',
    'find "$AVA_REPORT_DIR" -name \'bug_report*.json\' -not -path \'./.git/*\' -not -path \'./node_modules/*\' | sort > "$LIST"'],
  ['[ -s "$LIST" ] || { echo "no bug_report*.json found, nothing to send" >&2; status FAILED "No AVA report found"; exit 1; }',
    '[ -s "$LIST" ] || { echo "no bug_report*.json found under $AVA_REPORT_DIR, nothing to send" >&2; status FAILED "No AVA report found"; exit 1; }'],
]);

test('the Bitbucket example carries the script the admin page shows, scoped to AVA_REPORT_DIR', () => {
  const yml = read('bitbucket-pipelines.yml');
  for (const old of SCOPED.keys()) {
    assert.ok(BITBUCKET_SCRIPT.includes(old), `admin.js no longer has this line; update the carve-out above: ${old.slice(0, 60)}`);
  }
  for (const line of BITBUCKET_SCRIPT.split('\n').filter(Boolean)) {
    assert.ok(yml.includes(SCOPED.get(line) ?? line), `missing: ${line.slice(0, 60)}`);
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
  // AVA_REPORT_DIR defaults to "." (unchanged behaviour: search the whole repo) and a
  // missing directory fails clearly instead of silently sending nothing or someone
  // else's bug_report*.json fixtures.
  assert.match(yml, /AVA_REPORT_DIR="\$\{AVA_REPORT_DIR:-\.\}"/);
  assert.match(yml, /does not exist/);
});

test('every bash <<\'TAG\' block in the Bitbucket example is syntactically valid', async () => {
  const { spawnSync } = await import('node:child_process');
  const yml = read('bitbucket-pipelines.yml');
  const blocks = [...yml.matchAll(/bash <<'(\w+)'\n([\s\S]*?)\n            \1\n/g)];
  assert.ok(blocks.length >= 2, 'expected at least the AVA_POST and AVA_FEEDBACK blocks');
  for (const [, tag, body] of blocks) {
    const script = body.split('\n').map((l) => l.replace(/^ {12}/, '')).join('\n');
    const r = spawnSync('bash', ['-n'], { input: script, encoding: 'utf8' });
    if (r.error) return; // no bash on this machine
    assert.equal(r.status, 0, `${tag}: ${r.stderr}`);
  }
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
