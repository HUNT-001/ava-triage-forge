import { diagnose } from './diagnose.js';
import { ciRows, parseStoredCi } from './ci.js';

// Pure view models for the issue panel and the issue context: turn stored rows
// into the tables the UI draws. No Forge calls here.

// Commit-log fields in the order an engineer reads them.
const FIELD_ORDER = [
  'pc', 'instr', 'disasm', 'rd', 'rd_val', 'rs1', 'rs1_val', 'rs2', 'rs2_val',
  'mem_op', 'mem_addr', 'mem_val', 'mem_size', 'trap', 'trap_cause', 'trap_tval', 'trap_pc', 'privilege', 'csr_writes',
];

const shown = (v) => {
  if (v === null || v === undefined || v === '') return '-';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
};

// One row per field either side logged. `primary` is the field AVA reported,
// `differs` marks every field where the two sides disagree.
export function diffRows(rtlEntry, issEntry, field, rtlValue, issValue) {
  const rtl = rtlEntry || {};
  const iss = issEntry || {};
  const keys = new Set([...Object.keys(rtl), ...Object.keys(iss)]);
  keys.delete('step');
  const rank = (k) => (FIELD_ORDER.includes(k) ? FIELD_ORDER.indexOf(k) : FIELD_ORDER.length);
  const rows = [...keys].sort((a, b) => rank(a) - rank(b)).map((k) => ({
    field: k,
    rtl: shown(rtl[k]),
    iss: shown(iss[k]),
    differs: shown(rtl[k]) !== shown(iss[k]),
    primary: k === field,
  }));
  // The reported field is not always a log column, and the entries may have
  // been dropped to fit the queue: still show the two values AVA reported.
  if (!rows.some((r) => r.primary)) {
    rows.unshift({ field, rtl: shown(rtlValue), iss: shown(issValue), differs: true, primary: true });
  }
  return rows;
}

const writeText = (r) => (r.rd !== undefined && r.rd !== null && r.rd_val ? `x${r.rd} = ${r.rd_val}` : '-');
const memText = (r) => (r.mem_addr ? `${r.mem_op || 'mem'} ${r.mem_addr}${r.mem_val ? ` = ${r.mem_val}` : ''}` : '-');

// The steps around the divergence, with the diverging one marked.
export function contextRows(context, step) {
  return (context || []).map((r) => ({
    step: shown(r.step),
    pc: shown(r.pc),
    disasm: shown(r.disasm || r.instr),
    write: writeText(r),
    memory: memText(r),
    trap: r.trap ? `trap${r.trap_cause ? ` ${r.trap_cause}` : ''}` : '-',
    diverges: step !== null && step !== undefined && r.step === step,
  }));
}

export const STATE_LOZENGE = {
  open: { label: 'Open', type: 'inprogress' },
  regressed: { label: 'Regressed', type: 'removed' },
  fixed: { label: 'Fixed', type: 'success' },
};

// What happened to the finding in each run, newest first.
//   seen:   [{ runId, at, occurrences }]  runs that showed the bug
//   events: [{ runId, at, kind }]         kind: new | recurring | regressed | fixed
// Data stored before events existed falls back to the finding's own columns.
export function historyRows(finding, seen, events) {
  const byRun = new Map(seen.map((s) => [s.runId, { runId: s.runId, at: s.at, occurrences: s.occurrences, result: null }]));
  for (const e of events) {
    const row = byRun.get(e.runId) ?? { runId: e.runId, at: e.at, occurrences: 0, result: null };
    row.result = e.kind;
    byRun.set(e.runId, row);
  }
  for (const row of byRun.values()) {
    if (row.result) continue;
    if (row.runId === finding.regressedRunId) row.result = 'regressed';
    else row.result = row.runId === finding.firstRunId ? 'new' : 'recurring';
  }
  if (finding.fixedRunId && !byRun.has(finding.fixedRunId)) {
    byRun.set(finding.fixedRunId, { runId: finding.fixedRunId, at: null, occurrences: 0, result: 'fixed' });
  }
  const when = (r) => r.at ?? '9999'; // an undated fix is the latest thing that happened
  return [...byRun.values()].sort((a, b) => when(b).localeCompare(when(a)));
}

export function evidenceView({ finding, latest, seen, events, span = null }) {
  const parse = (s, fallback) => {
    try { return s ? JSON.parse(s) : fallback; } catch { return fallback; }
  };
  const history = historyRows(finding, seen, events);
  const regressions = events.filter((e) => e.kind === 'regressed').map((e) => ({ runId: e.runId, at: e.at }));
  return {
    found: true,
    sig: finding.sig,
    type: finding.type,
    field: finding.field,
    mnemonic: finding.mnemonic,
    state: finding.state,
    hits: finding.hits,
    firstRunId: finding.firstRunId,
    lastRunId: finding.lastRunId,
    fixedRunId: finding.state === 'fixed' ? finding.fixedRunId : null,
    regressedRunId: finding.state === 'regressed' ? finding.regressedRunId : null,
    runsSeen: span?.runs || seen.length,
    firstSeenAt: span?.firstSeen ?? null,
    lastSeenAt: span?.lastSeen ?? null,
    regressions,
    regressionCount: regressions.length,
    ci: ciRows(parseStoredCi(latest?.ci_json)),
    latest: latest && {
      runId: latest.run_id,
      step: latest.step,
      pc: latest.pc,
      instr: latest.instr,
      disasm: latest.disasm,
      description: latest.description,
      diff: diffRows(parse(latest.rtl_entry_json, null), parse(latest.iss_entry_json, null),
        finding.field, latest.rtl_value, latest.iss_value),
      context: contextRows(parse(latest.context_json, []), latest.step),
    },
    repro: latest?.repro || finding.repro || null,
    diagnosis: latest ? diagnose(finding, latest) : null,
    history,
  };
}
