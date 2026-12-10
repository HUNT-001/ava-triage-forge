// Bundle the "Connect AVA" Custom UI frame into static/connect (not committed).
import { cp, mkdir } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir('static/connect', { recursive: true });
await build({
  entryPoints: ['src/connect/main.js'], outfile: 'static/connect/app.js',
  bundle: true, minify: true, format: 'iife', target: 'es2020', logLevel: 'info',
});
for (const f of ['index.html', 'style.css']) await cp(`src/connect/${f}`, `static/connect/${f}`);
