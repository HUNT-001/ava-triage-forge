// Bundles the dashboard (Forge Custom UI) into static/dashboard/build, the folder the
// manifest points at. The build output is committed so `forge deploy` works as is.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('static/dashboard/build', { recursive: true });
await build({
  entryPoints: ['static/dashboard/src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  outfile: 'static/dashboard/build/app.js',
});
for (const f of ['index.html', 'style.css']) copyFileSync(`static/dashboard/src/${f}`, `static/dashboard/build/${f}`);
console.log('dashboard built');
