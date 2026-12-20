import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';

const manifest = parse(readFileSync('manifest.yml', 'utf8'));

test('the dashboard module points at a resource whose build folder is committed', () => {
  const page = manifest.modules['jira:adminPage'].find((m) => m.key === 'ava-dashboard');
  assert.ok(page, 'ava-dashboard module exists');
  const res = manifest.resources.find((r) => r.key === page.resource);
  assert.ok(res, 'resource is declared');
  for (const f of ['index.html', 'app.js', 'style.css']) assert.ok(existsSync(`${res.path}/${f}`), `${res.path}/${f} exists, run npm run build`);
});

test('the dashboard never uses inline styles, which the Forge CSP blocks', () => {
  const src = readFileSync('static/dashboard/src/main.js', 'utf8');
  assert.equal(/style="/.test(src), false);
  assert.equal(/setAttribute\(\s*['"]style/.test(src), false);
  assert.equal(/<style/.test(readFileSync('static/dashboard/src/index.html', 'utf8')), false);
});

test('each Jira module type that allows one entry has one', () => {
  assert.equal(manifest.modules['jira:globalPage'].length, 1);
  const admin = manifest.modules['jira:adminPage'];
  assert.equal(admin.filter((m) => m.useAsConfig || m.useAsGetStarted).length, 1);
  assert.equal(admin.filter((m) => !m.useAsConfig && !m.useAsGetStarted).length, 1);
});
