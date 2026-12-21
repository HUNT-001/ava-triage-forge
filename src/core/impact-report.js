// Counts what the app would do with a set of AVA reports, using the same signature logic as
// the ingest path. Nothing here is estimated: every number is a count of the input.
import { findings, parseReport } from './triage.js';

// reports: array of parsed or raw JSON bodies, in the order the runs happened.
export function impactOf(reports) {
  let mismatches = 0;
  let failing = 0;
  let passing = 0;
  let skipped = 0;
  const sigs = new Map();
  for (const body of reports) {
    let report;
    try { report = parseReport(typeof body === 'string' ? body : JSON.stringify(body)); } catch { skipped += 1; continue; }
    const list = findings(report, 'x');
    const n = report.mismatches.length;
    if (n) failing += 1; else passing += 1;
    mismatches += n;
    for (const f of list) sigs.set(f.sig, (sigs.get(f.sig) || 0) + f.evidence.length);
  }
  const issues = sigs.size;
  const top = [...sigs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([sig, count]) => ({ sig, count }));
  return { reports: reports.length - skipped, skipped, failing, passing, mismatches, issues, avoided: Math.max(0, mismatches - issues), top };
}
