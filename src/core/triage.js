// Pure triage logic: turn one AVA bug_report.json into a plan of Jira
// changes. No Forge or Jira calls here, so all of it runs under `node --test`.
import { createHash } from 'node:crypto';
import { foreignReport } from './adapters.js';
import { ciRows, parseCi } from './ci.js';
import { mnemonic } from './isa.js';
import { isGenericType } from './kinds.js';
import { TriageError } from './triage-error.js';

export { TriageError };
export { isGenericType };

export const MAX_REPORT_BYTES = 2_000_000;

export function signature(type, field, mnem) {
  return createHash('sha256').update(`${type}|${field}|${mnem}`).digest('hex').slice(0, 12);
}

// parseReport throws a TriageError with an HTTP-ish status for anything that
// is not a usable report, so the web trigger can answer 400 instead of 500.

export function parseReport(body) {
  if (typeof body !== 'string' || body.length === 0) throw new TriageError('empty body');
  if (Buffer.byteLength(body) > MAX_REPORT_BYTES) throw new TriageError('report too large', 413);
  let d = foreignReport(body);
  if (!d) {
    try { d = JSON.parse(body); } catch { throw new TriageError('body is not JSON, JUnit XML or a test report'); }
  }
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new TriageError('not an AVA bug_report.json');
  // A passing comparison may omit mismatches; a failing one must list them.
  if (d.mismatches === undefined && d.passed === true) d.mismatches = [];
  if (!Array.isArray(d.mismatches) || (typeof d.status !== 'string' && typeof d.passed !== 'boolean')) {
    throw new TriageError('not an AVA bug_report.json (needs status or passed, and mismatches[])');
  }
  if (d.passed === true && d.mismatches.length) throw new TriageError('report says passed but lists mismatches');
  if (typeof d.status !== 'string') d.status = d.passed ? 'passed' : 'failed';
  // Optional CI provenance; a report without it is accepted as before.
  const ci = parseCi(d.ci, (m) => new TriageError(m));
  if (ci) d.ci = ci; else delete d.ci;
  return d;
}

export const RUN_ID_RE = /^[\w.:-]{1,80}$/;

// One report is one test: the same stimulus (reprocmd) on the same RTL log.
export function testKey(report) {
  const log = String(report.rtl_log || '').split(/[\\/]/).pop();
  return createHash('sha256').update(`${report.reprocmd ?? ''}|${log}`).digest('hex').slice(0, 16);
}

// A report only proves a fix when the comparison ran to the end.
export const reportComplete = (report) =>
  !(Array.isArray(report.incomplete_reasons) && report.incomplete_reasons.length);

// Commit-log records with the null and empty fields dropped.
export function compactEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(e)) {
    if (v === null || v === undefined || (Array.isArray(v) && !v.length)) continue;
    if (k === 'lineno' || k.startsWith('schema_')) continue;
    out[k] = v;
  }
  return out;
}

// The steps the issue panel shows around a divergence.
export const CONTEXT_BEFORE = 8;
export const CONTEXT_AFTER = 3;
export function trimContext(window, step) {
  if (!Array.isArray(window)) return [];
  const rows = window.map(compactEntry).filter(Boolean);
  if (typeof step !== 'number') return rows.slice(-(CONTEXT_BEFORE + 1));
  return rows.filter((r) => typeof r.step !== 'number' || (r.step >= step - CONTEXT_BEFORE && r.step <= step + CONTEXT_AFTER));
}

// One entry per distinct signature in the report. Several mismatches with
// the same signature in one report are one bug seen several times.
export function findings(report, runId) {
  const bySig = new Map();
  for (const m of report.mismatches) {
    const entry = m.rtl_entry || m.iss_entry || {};
    const type = m.mismatch_type || m.type || 'UNKNOWN';
    const field = m.differing_field || m.field || '-';
    const mnem = m.subject || mnemonic(entry);
    const sig = signature(type, field, mnem);
    const ev = {
      runId, step: m.step ?? null, pc: entry.pc ?? null, instr: entry.instr ?? null,
      disasm: entry.disasm ?? m.subject ?? null, rtl: m.rtl_value ?? null, iss: m.iss_value ?? null,
      description: m.description || '', repro: m.repro_cmd || report.comparator_repro_cmd || null,
      severity: m.severity || '',
      rtlEntry: compactEntry(m.rtl_entry), issEntry: compactEntry(m.iss_entry),
      context: trimContext(m.context_window, m.step),
    };
    if (!bySig.has(sig)) bySig.set(sig, { sig, type, field, mnemonic: mnem, evidence: [] });
    bySig.get(sig).evidence.push(ev);
  }
  return [...bySig.values()];
}

// Issue property `ava` on every issue the app creates; JQL dedup reads it.
export const PROPERTY_KEY = 'ava';
export const avaProperty = (f, ci = null) => ({
  sig: f.sig, type: f.type, field: f.field, mnemonic: f.mnemonic, ...(ci ? { ci } : {}),
});

export function summaryLine(f) {
  const ev = f.evidence[0];
  if (isGenericType(f.type)) return `[AVA] ${f.type === 'TESTERROR' ? 'Error' : 'Failure'} in test ${f.mnemonic} (${f.field})`.slice(0, 250);
  const where = ev.pc ? ` at ${ev.pc}` : '';
  return `[AVA] ${f.type} on ${f.mnemonic} (${f.field})${where}`.slice(0, 250);
}

export function labels(f) {
  if (isGenericType(f.type)) {
    return ['ava', 'ava-test', `ava-${f.type.toLowerCase()}`, `ava-sig-${f.sig}`].map((l) => l.replace(/[^a-zA-Z0-9_.-]/g, '-'));
  }
  return ['ava', `ava-${f.type.toLowerCase()}`, `ava-instr-${f.mnemonic}`, `ava-sig-${f.sig}`]
    .map((l) => l.replace(/[^a-zA-Z0-9_.-]/g, '-'));
}

// --- Atlassian Document Format -------------------------------------------
const text = (t, marks) => (marks ? { type: 'text', text: String(t), marks } : { type: 'text', text: String(t) });
const para = (...c) => ({ type: 'paragraph', content: c });
const code = (t) => ({ type: 'codeBlock', attrs: { language: 'bash' }, content: [text(t)] });
const link = (t, href) => text(t, [{ type: 'link', attrs: { href } }]);
const heading = (t, level = 3) => ({ type: 'heading', attrs: { level }, content: [text(t)] });

function evidenceTable(evs, generic = false) {
  const cell = (t, header = false) => ({
    type: header ? 'tableHeader' : 'tableCell',
    content: [para(text(t ?? '-'))],
  });
  const head = generic ? ['Run', 'Test', 'Result', 'Message'] : ['Run', 'Step', 'PC', 'Instruction', 'RTL', 'ISS'];
  return {
    type: 'table',
    content: [
      { type: 'tableRow', content: head.map((h) => cell(h, true)) },
      ...evs.map((e) => ({ type: 'tableRow', content: generic
        ? [cell(e.runId), cell(e.disasm), cell(e.rtl), cell(String(e.description || '').slice(0, 300))]
        : [cell(e.runId), cell(e.step), cell(e.pc), cell(e.disasm || e.instr), cell(e.rtl), cell(e.iss)] })),
    ],
  };
}

// "Found in CI: Bitbucket Pipelines · repo · commit · branch · pipeline", with
// links only where the report carried what the link needs. Null without ci.
export function ciParagraph(ci) {
  const rows = ciRows(ci);
  if (!rows.length) return null;
  const parts = [text('Found in CI: ', [{ type: 'strong' }])];
  rows.forEach((r, i) => {
    if (i) parts.push(text(' · '));
    parts.push(r.href ? link(r.text, r.href) : text(r.text));
  });
  return para(...parts);
}

// What the issue has been through so far, for the comments.
//   known: the stored finding before this event; f: the event's finding
export function historyLine(known, f, regressions = 0) {
  if (!known) return null;
  const total = (known.hits ?? 0) + (f.hits ?? f.evidence.length);
  const parts = [`${total} occurrence${total === 1 ? '' : 's'} since run ${known.firstRunId}`];
  if (regressions) parts.push(`regressed ${regressions} time${regressions === 1 ? '' : 's'} before`);
  return para(text(`History: ${parts.join(', ')}.`, [{ type: 'em' }]));
}

const compact = (nodes) => nodes.filter(Boolean);

export function issueDescription(f, ci = null) {
  const ev = f.evidence[0];
  const content = [
    para(text(isGenericType(f.type) ? 'Found by AVA Triage in a test report (JUnit XML or JSON).' : 'Found by AVA comparing RTL against the Spike ISS.', [{ type: 'em' }])),
    para(text(ev.description || `${f.type} on ${f.mnemonic}`)),
    heading('Evidence'),
    evidenceTable(f.evidence, isGenericType(f.type)),
    ciParagraph(ci),
    para(text('Signature: '), text(f.sig, [{ type: 'code' }]),
      text(` — ${f.type} / ${f.field} / ${f.mnemonic}. Every later run that hits the same signature is added to this issue instead of opening a new one.`)),
  ];
  if (ev.repro) content.push(heading('Reproduce'), code(ev.repro));
  return { type: 'doc', version: 1, content: compact(content) };
}

export function recurrenceComment(f, ci = null, history = null) {
  return {
    type: 'doc', version: 1,
    content: compact([
      para(text(`Seen again in run ${f.evidence[0].runId} (${f.evidence.length} occurrence${f.evidence.length > 1 ? 's' : ''}).`, [{ type: 'strong' }])),
      history,
      ciParagraph(ci),
      evidenceTable(f.evidence, isGenericType(f.type)),
    ]),
  };
}

export function regressionComment(f, ci = null, history = null) {
  return {
    type: 'doc', version: 1,
    content: compact([
      para(text(`Regressed in run ${f.evidence[0].runId}: this bug was fixed and is back.`, [{ type: 'strong' }])),
      history,
      ciParagraph(ci),
      evidenceTable(f.evidence, isGenericType(f.type)),
    ]),
  };
}

export function unfixComment(f, ci = null, history = null) {
  return {
    type: 'doc', version: 1,
    content: compact([
      para(text(`Still present in run ${f.evidence[0].runId} on another test, so it is not fixed after all.`, [{ type: 'strong' }])),
      history,
      ciParagraph(ci),
      evidenceTable(f.evidence, isGenericType(f.type)),
    ]),
  };
}

export function fixedComment(runId, testKey, ci = null) {
  return {
    type: 'doc', version: 1,
    content: compact([
      para(text(`Fixed in run ${runId}.`, [{ type: 'strong' }]),
        text(' The test that showed this bug ('), text(testKey, [{ type: 'code' }]),
        text(') ran to the end without it, and no other test still shows it. If it comes back, AVA records the regression here and reopens the issue if it was closed.')),
      ciParagraph(ci),
    ]),
  };
}

// Plain-text evidence for the Rovo agent.
export function evidenceText(rec) {
  const lines = [
    `Signature ${rec.sig}: ${rec.type} on ${rec.mnemonic} (field ${rec.field})`,
    `Seen ${rec.hits} time(s) across ${rec.runs.length} run(s): ${rec.runs.join(', ')}`,
  ];
  if (rec.state) lines.push(`State: ${rec.state}${rec.fixedRunId ? ` (fixed in run ${rec.fixedRunId})` : ''}${rec.regressedRunId ? ` (regressed in run ${rec.regressedRunId})` : ''}`);
  for (const e of rec.recent || []) {
    if (isGenericType(rec.type)) {
      lines.push(`- run ${e.runId}: test ${rec.mnemonic} ${e.rtl}. ${e.description}`);
      continue;
    }
    lines.push(`- run ${e.runId} step ${e.step} pc ${e.pc} ${e.disasm || e.instr || ''}: rtl=${e.rtl} iss=${e.iss}. ${e.description}`);
  }
  if (rec.repro) lines.push(`Reproduce: ${rec.repro}`);
  return lines.join('\n');
}
