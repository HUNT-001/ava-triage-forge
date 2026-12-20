import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { regressionsText, signoffText } from '../src/core/answers.js';

const bug = { issueKey: 'AVA-2', type: 'MEMMISMATCH', mnemonic: 'sw', state: 'open' };
const status = {
  runId: 'r2', latestRunId: 'r2', current: true, signedOff: false, reasons: ['1 bug(s) still open'],
  testCount: 3, counts: { new: 0, regressed: 0, recurring: 1, fixed: 0 }, open: [bug],
};

test('the sign-off answer leads with the verdict and names the blockers', () => {
  const text = signoffText(status);
  assert.match(text, /^Run r2 \(latest\): NOT SIGNED OFF: 1 bug\(s\) still open\./);
  assert.match(text, /AVA-2 \(MEMMISMATCH on sw, open\)/);
  assert.match(signoffText({ ...status, signedOff: true, open: [] }), /SIGNED OFF\. No bug is open/);
  assert.match(signoffText({ ...status, current: false, latestRunId: 'r3' }), /superseded by r3/);
});

test('regressions say whether they are still broken', () => {
  assert.equal(regressionsText([], 'r1'), 'No bug has regressed in run r1.');
  const row = { ...bug, runId: 'r2', state: 'regressed' };
  assert.match(regressionsText([row]), /^1 regression\(s\), 1 not fixed again yet:\n- AVA-2/);
  assert.match(regressionsText([{ ...row, state: 'fixed' }]), /all fixed again since/);
});

// The manifest, the skill and the agent have to agree on the tool keys.
test('skill and MCP server only name actions that exist', () => {
  const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
  const skill = readFileSync(new URL('../skills/ava-triage-playbook/SKILL.md', import.meta.url), 'utf8');
  const actions = [...manifest.matchAll(/^ {4}- key: ([\w-]+)\n {6}name: .+\n {6}function:/gm)].map((m) => m[1]);
  assert.equal(actions.length, 6);
  // Exactly one action may write, and it must say so.
  const verbs = [...manifest.matchAll(/^ {6}actionVerb: (\w+)$/gm)].map((m) => m[1]);
  assert.deepEqual(verbs.filter((v) => v !== 'GET'), ['UPDATE']);
  for (const a of actions) {
    assert.ok(skill.includes(`\`${a}\``), `skill explains ${a}`);
    assert.equal(manifest.split(`        - ${a}\n`).length - 1, 3, `${a} is on the agent, the skill and the MCP server`);
  }
  assert.match(skill, /^---\nname: ava-triage-playbook\n/);
});
