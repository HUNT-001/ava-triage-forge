// The release gate: whether a Jira transition may go ahead while AVA bugs are still broken.
// Two rules share this code. "regressed" blocks while any bug came back after a fix.
// "signoff" is stricter: it blocks while any bug is open or regressed.
const BLOCKING = { regressed: ['regressed'], signoff: ['regressed', 'open'] };
const SHOWN = 5;

export const GATE_MODES = Object.keys(BLOCKING);

// findings: [{issueKey, state}]. Returns what Jira's workflow validator expects.
export function gateVerdict(findings, mode = 'regressed') {
  const states = BLOCKING[mode] || BLOCKING.regressed;
  const blocking = (findings || []).filter((f) => states.includes(f.state));
  if (!blocking.length) return { result: true, blocking: [] };
  const keys = blocking.map((f) => f.issueKey || 'an AVA bug')
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const shown = keys.slice(0, SHOWN).join(', ');
  const more = keys.length > SHOWN ? ` and ${keys.length - SHOWN} more` : '';
  const what = mode === 'signoff' ? 'still open or regressed' : 'regressed (fixed, then back)';
  return {
    result: false,
    errorMessage: `Blocked by AVA Triage: ${blocking.length} bug${blocking.length > 1 ? 's are' : ' is'} ${what}: ${shown}${more}. Fix them and run the verification again.`,
    blocking: keys,
  };
}

// The project page may show data only inside the project where AVA files its bugs.
export function projectPageAccess(configuredKey, pageKey) {
  if (!configuredKey) return { ok: false, reason: 'AVA Triage is not set up yet. Ask a Jira administrator to pick a project.' };
  if (pageKey && pageKey !== configuredKey) return { ok: false, reason: `AVA bugs are filed in project ${configuredKey}. Open this page there.` };
  return { ok: true };
}
