// Answer for the "triage a run" Rovo action: the run's bugs grouped by the hardware
// unit that executes the instruction, plus a draft comment the user can approve.
// Pure; no Forge calls. The grouping is a reading of the instruction and the mismatch
// type (see unitOf), not something the report states.
import { UNITS, unitOf } from './admin.js';

const STATES = ['new', 'regressed', 'recurring'];

// found: runFindings() from the database: { new, regressed, recurring, fixed } rows with
// issue_key, type, mnemonic, field.
export function triageRunText(runId, found) {
  const bugs = STATES.flatMap((state) => (found[state] || []).map((r) => ({
    key: r.issue_key, type: r.type, mnemonic: r.mnemonic, state,
  })));
  const fixed = (found.fixed || []).map((r) => r.issue_key);
  if (!bugs.length) {
    return fixed.length
      ? `Run ${runId} shows no bug. It fixed ${fixed.join(', ')}.`
      : `Run ${runId} shows no bug.`;
  }

  const label = (id) => UNITS.find((u) => u.id === id)?.label || 'Other';
  const groups = new Map();
  for (const b of bugs) {
    const id = unitOf(b);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(b);
  }
  // Regressions first, then the biggest group.
  const order = [...groups.entries()].sort((a, b) => {
    const reg = (g) => g.filter((x) => x.state === 'regressed').length;
    return reg(b[1]) - reg(a[1]) || b[1].length - a[1].length || label(a[0]).localeCompare(label(b[0]));
  });

  const lines = order.map(([id, g]) => {
    const hint = g.length > 1 ? ' Probably one root cause: check the shared path first.' : '';
    return `- ${label(id)}: ${g.map((b) => `${b.key} (${b.type} on ${b.mnemonic}, ${b.state})`).join(', ')}.${hint}`;
  });

  const regressed = bugs.filter((b) => b.state === 'regressed').map((b) => b.key);
  const draft = [
    `AVA run ${runId}: ${bugs.length} bug${bugs.length === 1 ? '' : 's'} across ${groups.size} unit${groups.size === 1 ? '' : 's'}.`,
    ...order.map(([id, g]) => `${label(id)}: ${g.map((b) => b.key).join(', ')}.`),
    regressed.length ? `Back after a fix: ${regressed.join(', ')}.` : null,
    fixed.length ? `Fixed in this run: ${fixed.join(', ')}.` : null,
  ].filter(Boolean).join(' ');

  return [
    `Run ${runId}: ${bugs.length} bug(s) in ${groups.size} unit(s), grouped by the unit that executes the instruction:`,
    ...lines,
    fixed.length ? `Fixed in this run: ${fixed.join(', ')}.` : null,
    '',
    'Draft comment (not posted; show it to the user and let them edit or approve it before they post it):',
    draft,
  ].filter((l) => l !== null).join('\n');
}
