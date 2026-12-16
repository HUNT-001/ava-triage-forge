// The sign-off page for one run: verdict and Confluence storage-format body.
// Pure; no Forge calls here.
import { ciRows } from './ci.js';

export const pageTitle = (runId) => `AVA sign-off: ${runId}`;

// A run is signed off when no bug is open and every test the app knows about
// ran in it and passed.
//   openFindings: findings in state open or regressed
//   tests: [{ testKey, lastRunId, lastPassed }]
export function verdict(runId, openFindings, tests) {
  const missing = tests.filter((t) => t.lastRunId !== runId);
  const failed = tests.filter((t) => t.lastRunId === runId && !t.lastPassed);
  const reasons = [];
  if (openFindings.length) reasons.push(`${openFindings.length} bug(s) still open`);
  if (missing.length) reasons.push(`${missing.length} test(s) did not run`);
  if (failed.length) reasons.push(`${failed.length} test(s) did not pass`);
  if (!tests.length) reasons.push('no test has reported');
  return { signedOff: reasons.length === 0, reasons, missing, failed };
}

// The state of one run as the macro and the agent report it. Only the latest
// run has a live verdict: each test remembers just the last run it was in.
export function runStatus({ run, latestRunId, groups, open, tests, ci = null }) {
  const runId = run.run_id;
  const current = runId === latestRunId;
  const v = current ? verdict(runId, open, tests) : null;
  return {
    runId,
    latestRunId,
    current,
    signedOff: v ? v.signedOff : null,
    reasons: v ? v.reasons : [],
    receivedAt: run.received_at,
    testCount: Number(run.reports),
    counts: Object.fromEntries(Object.entries(groups).map(([k, list]) => [k, list.length])),
    open: open.map(({ sig, issueKey, type, field, mnemonic, state }) => ({ sig, issueKey, type, field, mnemonic, state })),
    pageId: run.confluence_page_id ?? null,
    ci,
  };
}

const esc = (v) => String(v ?? '-').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const status = (colour, title) => '<ac:structured-macro ac:name="status">'
  + `<ac:parameter ac:name="colour">${colour}</ac:parameter><ac:parameter ac:name="title">${esc(title)}</ac:parameter>`
  + '</ac:structured-macro>';

const row = (cells, tag = 'td') => `<tr>${cells.map((c) => `<${tag}><p>${c}</p></${tag}>`).join('')}</tr>`;
const table = (head, rows) => `<table><tbody>${row(head.map(esc), 'th')}${rows.map((r) => row(r)).join('')}</tbody></table>`;

const STATE = { open: ['Yellow', 'Open'], regressed: ['Red', 'Regressed'], fixed: ['Green', 'Fixed'] };

function findingTable(findings, siteUrl) {
  if (!findings.length) return '<p>None.</p>';
  return table(['Issue', 'Mismatch', 'Instruction', 'Field', 'State now'], findings.map((f) => [
    `<a href="${esc(`${siteUrl}/browse/${f.issueKey}`)}">${esc(f.issueKey)}</a>`,
    esc(f.type), `<code>${esc(f.mnemonic)}</code>`, `<code>${esc(f.field)}</code>`,
    status(...(STATE[f.state] || ['Grey', f.state])),
  ]));
}

// Where the run's reports came from: a table of what the pipeline sent, with
// links only where the report carried what a link needs.
function buildTable(runId, ci) {
  const rows = ciRows(ci);
  if (!rows.length) return '';
  const cell = (r) => (r.href ? `<a href="${esc(r.href)}">${esc(r.text)}</a>` : esc(r.text));
  return `<h2>Build</h2>${table(['Item', 'Value'], [['Run ID', `<code>${esc(runId)}</code>`], ...rows.map((r) => [esc(r.label), cell(r)])])}`;
}

//   groups: { new, regressed, recurring, fixed } findings of this run
//   open: every open or regressed finding, whether or not this run saw it
export function pageBody({ runId, receivedAt, testCount, groups, open, tests, siteUrl, updatedAt, ci = null }) {
  const v = verdict(runId, open, tests);
  const section = (title, list) => `<h2>${esc(title)} (${list.length})</h2>${findingTable(list, siteUrl)}`;
  const parts = [
    `<p>${v.signedOff ? status('Green', 'Signed off') : status('Red', 'Not signed off')}</p>`,
    `<p>${v.signedOff
      ? 'No bug is open and every known test ran and passed.'
      : `Blocking sign-off: ${esc(v.reasons.join(', '))}.`}</p>`,
    table(['Run', 'Received (UTC)', 'Tests reported', 'New', 'Regressed', 'Recurring', 'Fixed'], [[
      esc(runId), esc(String(receivedAt).slice(0, 16).replace('T', ' ')), esc(testCount),
      esc(groups.new.length), esc(groups.regressed.length), esc(groups.recurring.length), esc(groups.fixed.length),
    ]]),
    buildTable(runId, ci),
    section('New bugs', groups.new),
    section('Regressed', groups.regressed),
    section('Recurring', groups.recurring),
    section('Fixed in this run', groups.fixed),
    section('All open bugs', open),
  ];
  if (v.missing.length || v.failed.length) {
    parts.push('<h2>Tests blocking sign-off</h2>', table(['Test', 'Command', 'Problem'], [
      ...v.failed.map((t) => [`<code>${esc(t.testKey)}</code>`, `<code>${esc(t.reprocmd)}</code>`, 'did not pass']),
      ...v.missing.map((t) => [`<code>${esc(t.testKey)}</code>`, `<code>${esc(t.reprocmd)}</code>`, 'did not run']),
    ]));
  }
  parts.push(`<p><em>Written by AVA Triage, last updated ${esc(updatedAt.slice(0, 16).replace('T', ' '))} UTC. Edits are overwritten when this run receives another report.</em></p>`);
  return parts.join('');
}
