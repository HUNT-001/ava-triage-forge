// Saved Jira filters over the search aliases the app registers for its issue
// property (avaSig, avaType, avaInstr; see jira:entityProperty in the manifest).
// Pure; no Forge calls.
const MULDIV = ['mul', 'mulh', 'mulhsu', 'mulhu', 'div', 'divu', 'rem', 'remu'];
const q = (key) => `project = "${String(key).replace(/"/g, '')}"`;

export const FILTER_PREFIX = 'AVA: ';

export function avaFilters(projectKey) {
  const p = q(projectKey);
  return [
    { name: `${FILTER_PREFIX}all bugs`, description: 'Every bug AVA Triage opened.', jql: `${p} AND avaSig is not EMPTY ORDER BY created DESC` },
    { name: `${FILTER_PREFIX}open bugs`, description: 'AVA bugs that are not Done yet.', jql: `${p} AND avaSig is not EMPTY AND statusCategory != Done ORDER BY created DESC` },
    { name: `${FILTER_PREFIX}multiplier and divider bugs`, description: 'AVA bugs on mul, mulh, mulhsu, mulhu, div, divu, rem and remu.', jql: `${p} AND avaInstr in (${MULDIV.join(', ')}) ORDER BY created DESC` },
    { name: `${FILTER_PREFIX}memory bugs`, description: 'AVA bugs where RTL and ISS disagree on memory.', jql: `${p} AND avaType = MEMMISMATCH ORDER BY created DESC` },
    { name: `${FILTER_PREFIX}test report failures`, description: 'Bugs from JUnit XML or JSON test reports.', jql: `${p} AND avaType in (TESTFAIL, TESTERROR) ORDER BY created DESC` },
  ];
}

export const filterPath = (id) => `/issues/?filter=${encodeURIComponent(id)}`;
