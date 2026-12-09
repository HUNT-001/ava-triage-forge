import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backoffSeconds } from '../src/core/retry.js';

test('backoff honours Retry-After and otherwise doubles', () => {
  assert.equal(backoffSeconds(0, '7'), 7);
  assert.equal(backoffSeconds(0, '600'), 60);
  assert.equal(backoffSeconds(0, null, () => 0.5), 1);
  assert.equal(backoffSeconds(2, null, () => 0.5), 4);
  assert.equal(backoffSeconds(1, 'soon', () => 0), 1.5);
});
