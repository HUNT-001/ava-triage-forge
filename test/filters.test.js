import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avaFilters, filterPath } from '../src/core/filters.js';

test('every filter is scoped to the project and uses the registered search aliases', () => {
  const defs = avaFilters('AVA');
  assert.equal(defs.length, 5);
  assert.equal(new Set(defs.map((d) => d.name)).size, 5);
  for (const d of defs) {
    assert.match(d.jql, /^project = "AVA" AND /);
    assert.match(d.jql, /\bava(Sig|Type|Instr)\b/);
    assert.ok(d.name.startsWith('AVA: ') && d.description);
  }
});

test('a project key cannot break out of the quotes', () => {
  assert.match(avaFilters('A"B')[0].jql, /^project = "AB" AND /);
  assert.equal(filterPath('10001'), '/issues/?filter=10001');
});
