// Plain-text answers for the Rovo actions and MCP tools. Pure; no Forge calls.
import { ciSummary } from './ci.js';

const bug = (f) => `${f.issueKey} (${f.type} on ${f.mnemonic}, ${f.state})`;
const list = (bugs) => (bugs.length ? bugs.map(bug).join(', ') : 'none');

// `s` is runStatus() from signoff.js.
export function signoffText(s) {
  const verdict = s.current
    ? `Run ${s.runId} (latest): ${s.signedOff ? 'SIGNED OFF. No bug is open and every known test ran and passed.' : `NOT SIGNED OFF: ${s.reasons.join(', ')}.`}`
    : `Run ${s.runId} was superseded by ${s.latestRunId}, so it has no live verdict. Ask about ${s.latestRunId} for the current one.`;
  const c = s.counts;
  return [
    verdict,
    `Tests reported: ${s.testCount}. New ${c.new}, regressed ${c.regressed}, recurring ${c.recurring}, fixed ${c.fixed}.`,
    `Open bugs now: ${list(s.open)}.`,
    ...(s.ci ? [`Built from: ${ciSummary(s.ci)}.`] : []),
  ].join('\n');
}

// rows: [{ runId, issueKey, type, mnemonic, state }], newest first.
export function regressionsText(rows, runId) {
  const where = runId ? ` in run ${runId}` : '';
  if (!rows.length) return `No bug has regressed${where}.`;
  const stillBroken = rows.filter((r) => r.state === 'regressed').length;
  return [
    `${rows.length} regression(s)${where}${stillBroken ? `, ${stillBroken} not fixed again yet` : ', all fixed again since'}:`,
    ...rows.map((r) => `- ${r.issueKey}: ${r.type} on ${r.mnemonic} came back in run ${r.runId}; now ${r.state}.`),
  ].join('\n');
}
