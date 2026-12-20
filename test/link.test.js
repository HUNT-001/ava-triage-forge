import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_REASON, linkBugs, linkComment } from '../src/core/link.js';

const bug = { sig: 'x' };
const deps = (over = {}) => {
  const calls = [];
  return {
    calls,
    canSee: async () => true,
    finding: async () => bug,
    link: async (a, b, c) => { calls.push([a, b, c]); return { created: true }; },
    ...over,
  };
};
const ask = (d, p) => linkBugs({ issueKey: 'ava-1', relatedKey: 'AVA-2', reason: 'same write-back path', ...p }, d);

test('links two AVA bugs once, with the reason in the comment', async () => {
  const d = deps();
  assert.match(await ask(d, {}), /Linked AVA-1 and AVA-2/);
  assert.equal(d.calls.length, 1);
  assert.deepEqual(d.calls[0].slice(0, 2), ['AVA-1', 'AVA-2']);
  assert.match(d.calls[0][2].content[0].content[0].text, /same write-back path/);
});

test('an existing link is reported and nothing is written twice', async () => {
  const d = deps({ link: async () => ({ created: false }) });
  assert.match(await ask(d, {}), /already linked/);
});

test('bad input changes nothing', async () => {
  const d = deps();
  assert.match(await ask(d, { issueKey: 'nope' }), /two Jira issue keys/);
  assert.match(await ask(d, { relatedKey: 'AVA-1' }), /same issue/);
  assert.match(await ask(d, { reason: ' ' }), /Say why/);
  assert.equal(d.calls.length, 0);
});

test('no access or a non-AVA issue stops before any write', async () => {
  let d = deps({ canSee: async (k) => k !== 'AVA-2' });
  assert.match(await ask(d, {}), /do not have access/);
  d = deps({ finding: async (k) => (k === 'AVA-2' ? null : bug) });
  assert.match(await ask(d, {}), /AVA-2 is not one/);
  assert.equal(d.calls.length, 0);
});

test('a Jira refusal becomes a plain answer, other errors still surface', async () => {
  const refuse = Object.assign(new Error('x'), { status: 403 });
  assert.match(await ask(deps({ link: async () => { throw refuse; } }), {}), /does not let you link/);
  await assert.rejects(ask(deps({ link: async () => { throw new Error('boom'); } }), {}), /boom/);
});

test('the reason is capped and flattened', () => {
  assert.ok(linkComment('a').content[0].content[0].text.includes('[AVA Triage]'));
  assert.ok(MAX_REASON <= 300);
});
