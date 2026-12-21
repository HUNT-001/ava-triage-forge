// Usage: node scripts/impact-report.mjs <folder with bug_report*.json>
// Prints how many Jira issues AVA Triage would open for those reports, against how many
// mismatches they contain. Run it on the reports of a real AVA run.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { impactOf } from '../src/core/impact-report.js';

const dir = process.argv[2];
if (!dir || !statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
  console.error('Usage: node scripts/impact-report.mjs <folder with bug_report*.json>');
  process.exit(1);
}
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const files = walk(dir).filter((f) => /bug_report.*\.json$/i.test(f)).sort();
const r = impactOf(files.map((f) => readFileSync(f, 'utf8')));
console.log(`Reports read:        ${r.reports} (${r.failing} with mismatches, ${r.passing} clean${r.skipped ? `, ${r.skipped} unreadable` : ''})`);
console.log(`Mismatches found:    ${r.mismatches}`);
console.log(`Jira issues opened:  ${r.issues}   (one per distinct type, field and instruction)`);
console.log(`Duplicates avoided:  ${r.avoided}`);
if (r.top.length) console.log(`Largest groups:      ${r.top.map((t) => `${t.sig} x${t.count}`).join(', ')}`);
