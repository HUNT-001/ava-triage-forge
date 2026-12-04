// Pure triage logic: turn one AVA bug_report.json into a plan of Jira
// changes. No Forge or Jira calls here, so all of it runs under `node --test`.
import { createHash } from 'node:crypto';
import { mnemonic } from './isa.js';

export const MAX_REPORT_BYTES = 2_000_000;

export function signature(type, field, mnem) {
  return createHash('sha256').update(`${type}|${field}|${mnem}`).digest('hex').slice(0, 12);
}

// Throws a TriageError with an HTTP-ish status for anything that is not a
// usable AVA report, so the web trigger can answer 400 instead of 500.
export class TriageError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function parseReport(body) {
  if (typeof body !== 'string' || body.length === 0) throw new TriageError('empty body');
  if (body.length > MAX_REPORT_BYTES) throw new TriageError('report too large', 413);
  let d;
  try { d = JSON.parse(body); } catch { throw new TriageError('body is not JSON'); }
  if (!d || typeof d !== 'object' || !Array.isArray(d.mismatches) || typeof d.status !== 'string') {
    throw new TriageError('not an AVA bug_report.json (needs status and mismatches[])');
  }
  return d;
}

// One entry per distinct signature in the report. Several mismatches with
// the same signature in one report are one bug seen several times.
export function findings(report, runId) {
  const bySig = new Map();
  for (const m of report.mismatches) {
    const entry = m.rtl_entry || m.iss_entry || {};
    const type = m.mismatch_type || m.type || 'UNKNOWN';
    const field = m.differing_field || m.field || '-';
    const mnem = mnemonic(entry);
    const sig = signature(type, field, mnem);
    const ev = {
      runId, step: m.step ?? null, pc: entry.pc ?? null, instr: entry.instr ?? null,
      disasm: entry.disasm ?? null, rtl: m.rtl_value ?? null, iss: m.iss_value ?? null,
      description: m.description || '', repro: m.repro_cmd || report.comparator_repro_cmd || null,
      severity: m.severity || '',
    };
    if (!bySig.has(sig)) bySig.set(sig, { sig, type, field, mnemonic: mnem, evidence: [] });
    bySig.get(sig).evidence.push(ev);
  }
  return [...bySig.values()];
}

// known: Map<sig, {issueKey, hits, runs}> as read from storage.
// Returns [{action: 'create'|'recur', ...finding, issueKey?}].
export function plan(report, runId, known) {
  return findings(report, runId).map((f) => {
    const k = known.get(f.sig);
    if (!k) return { action: 'create', ...f };
    const sameRun = (k.runs || []).includes(runId);
    return { action: sameRun ? 'duplicate' : 'recur', issueKey: k.issueKey, ...f };
  });
}

export function summaryLine(f) {
  const ev = f.evidence[0];
  const where = ev.pc ? ` at ${ev.pc}` : '';
  return `[AVA] ${f.type} on ${f.mnemonic} (${f.field})${where}`.slice(0, 250);
}

export function labels(f) {
  return ['ava', `ava-${f.type.toLowerCase()}`, `ava-instr-${f.mnemonic}`, `ava-sig-${f.sig}`]
    .map((l) => l.replace(/[^a-zA-Z0-9_.-]/g, '-'));
}

// --- Atlassian Document Format -------------------------------------------
const text = (t, marks) => (marks ? { type: 'text', text: String(t), marks } : { type: 'text', text: String(t) });
const para = (...c) => ({ type: 'paragraph', content: c });
const code = (t) => ({ type: 'codeBlock', attrs: { language: 'bash' }, content: [text(t)] });
const heading = (t, level = 3) => ({ type: 'heading', attrs: { level }, content: [text(t)] });

function evidenceTable(evs) {
  const cell = (t, header = false) => ({
    type: header ? 'tableHeader' : 'tableCell',
    content: [para(text(t ?? '-'))],
  });
  const head = ['Run', 'Step', 'PC', 'Instruction', 'RTL', 'ISS'];
  return {
    type: 'table',
    content: [
      { type: 'tableRow', content: head.map((h) => cell(h, true)) },
      ...evs.map((e) => ({ type: 'tableRow', content: [
        cell(e.runId), cell(e.step), cell(e.pc), cell(e.disasm || e.instr), cell(e.rtl), cell(e.iss),
      ] })),
    ],
  };
}

export function issueDescription(f) {
  const ev = f.evidence[0];
  const content = [
    para(text('Found by AVA comparing RTL against the Spike ISS.', [{ type: 'em' }])),
    para(text(ev.description || `${f.type} on ${f.mnemonic}`)),
    heading('Evidence'),
    evidenceTable(f.evidence),
    para(text('Signature: '), text(f.sig, [{ type: 'code' }]),
      text(` — ${f.type} / ${f.field} / ${f.mnemonic}. Every later run that hits the same signature is added to this issue instead of opening a new one.`)),
  ];
  if (ev.repro) content.push(heading('Reproduce'), code(ev.repro));
  return { type: 'doc', version: 1, content };
}

export function recurrenceComment(f) {
  return {
    type: 'doc', version: 1,
    content: [
      para(text(`Seen again in run ${f.evidence[0].runId} (${f.evidence.length} occurrence${f.evidence.length > 1 ? 's' : ''}).`, [{ type: 'strong' }])),
      evidenceTable(f.evidence),
    ],
  };
}

// Plain-text evidence for the Rovo agent.
export function evidenceText(rec) {
  const lines = [
    `Signature ${rec.sig}: ${rec.type} on ${rec.mnemonic} (field ${rec.field})`,
    `Seen ${rec.hits} time(s) across ${rec.runs.length} run(s): ${rec.runs.join(', ')}`,
  ];
  for (const e of rec.recent || []) {
    lines.push(`- run ${e.runId} step ${e.step} pc ${e.pc} ${e.disasm || e.instr || ''}: rtl=${e.rtl} iss=${e.iss}. ${e.description}`);
  }
  if (rec.repro) lines.push(`Reproduce: ${rec.repro}`);
  return lines.join('\n');
}
