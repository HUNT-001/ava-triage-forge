// Pure helpers for the admin page: setup checklist, send snippets, run links
// and local times. No Forge calls here.

// What is left to do, in order. `done` comes from what is actually stored.
export function checklist({ config = {}, token = null, runs = [] }) {
  const real = runs.filter((r) => !String(r.run_id).startsWith('sample-'));
  return [
    { id: 'project', label: 'Pick the Jira project for AVA bugs', done: Boolean(config.projectKey) && !config.fromEnv },
    { id: 'token', label: 'Generate an ingest token', done: Boolean(token) },
    { id: 'sample', label: 'Try it: load the sample run', done: runs.length > 0 },
    { id: 'real', label: 'Send a report from AVA with one of the snippets', done: real.length > 0 },
    { id: 'space', label: 'Pick a Confluence space for sign-off pages', done: Boolean(config.spaceId), optional: true },
  ];
}

export const TOKEN_PLACEHOLDER = 'paste-your-token';

// The script of examples/bitbucket-pipelines.yml and of the admin page's
// Bitbucket snippet (test/examples.test.js keeps the file in step with it).
// Variables are the documented BITBUCKET_* ones; an empty one is left out of
// `ci`, never filled in. The post fails the step; the optional commit status
// uses its own key and never changes the pipeline result.
export const BITBUCKET_SCRIPT = String.raw`set -euo pipefail
: "\${AVA_TRIAGE_URL:?add AVA_TRIAGE_URL as a repository variable}"
: "\${AVA_INGEST_TOKEN:?add AVA_INGEST_TOKEN as a secured repository variable}"
for tool in curl jq; do command -v "$tool" >/dev/null || { echo "$tool is required in the build image" >&2; exit 1; }; done
RUN_ID="bb-\${BITBUCKET_BUILD_NUMBER:?this is not a Bitbucket Pipelines build}"
REPO="\${BITBUCKET_REPO_FULL_NAME:-}"
AVA_REPORT_DIR="\${AVA_REPORT_DIR:-.}"
CI=$(jq -cn --arg provider bitbucket --arg workspace "\${BITBUCKET_WORKSPACE:-}" --arg repo_full_name "$REPO" --arg commit "\${BITBUCKET_COMMIT:-}" --arg branch "\${BITBUCKET_BRANCH:-}" --arg pr_id "\${BITBUCKET_PR_ID:-}" --arg pipeline_uuid "\${BITBUCKET_PIPELINE_UUID:-}" --arg build_number "$BITBUCKET_BUILD_NUMBER" '$ARGS.named | with_entries(select(.value != ""))')
status() {
  [ -n "\${BITBUCKET_STATUS_TOKEN:-}" ] && [ -n "$REPO" ] && [ -n "\${BITBUCKET_COMMIT:-}" ] || return 0
  curl -sS --fail-with-body -X POST "https://api.bitbucket.org/2.0/repositories/$REPO/commit/$BITBUCKET_COMMIT/statuses/build" -H "Authorization: Bearer $BITBUCKET_STATUS_TOKEN" -H "Content-Type: application/json" -d "$(jq -cn --arg state "$1" --arg description "$2" --arg url "https://bitbucket.org/$REPO/commits/$BITBUCKET_COMMIT" '{key: "ava-triage", name: "AVA Triage", state: $state, description: $description, url: $url}')" >/dev/null || echo "warning: could not set the AVA Triage commit status" >&2
  return 0
}
[ -d "$AVA_REPORT_DIR" ] || { echo "AVA_REPORT_DIR ($AVA_REPORT_DIR) does not exist" >&2; status FAILED "No AVA report found"; exit 1; }
LIST=$(mktemp)
find "$AVA_REPORT_DIR" -name 'bug_report*.json' -not -path './.git/*' -not -path './node_modules/*' | sort > "$LIST"
[ -s "$LIST" ] || { echo "no bug_report*.json found under $AVA_REPORT_DIR, nothing to send" >&2; status FAILED "No AVA report found"; exit 1; }
sent=0
while IFS= read -r report; do
  body=$(mktemp)
  jq -c --argjson ci "$CI" '. + {ci: $ci}' "$report" > "$body"
  if ! curl --fail-with-body -sS -X POST "$AVA_TRIAGE_URL?run=$RUN_ID" -H "Content-Type: application/json" -H "x-ava-token: $AVA_INGEST_TOKEN" --data-binary "@$body"; then
    echo "failed to post $report" >&2
    status FAILED "Could not send the AVA reports to Jira"
    exit 1
  fi
  echo
  sent=$((sent + 1))
done < "$LIST"
status SUCCESSFUL "Sent $sent AVA report(s) to Jira as $RUN_ID"`.replaceAll('\\$', '$');

export const bitbucketStep = () => [
  '- step:',
  '    name: Send AVA reports to Jira',
  '    script:',
  '      - |',
  "        bash <<'AVA_POST'",
  ...BITBUCKET_SCRIPT.split('\n').map((l) => (l ? `        ${l}` : l)),
  '        AVA_POST',
].join('\n');

// Ready-to-run ways to post a bug_report.json. `token` is only known right
// after it is generated; otherwise a placeholder goes in.
export function sendSnippets(url, token) {
  const t = token || TOKEN_PLACEHOLDER;
  return [
    {
      id: 'bash',
      label: 'bash / curl',
      text: [
        `export AVA_TRIAGE_URL='${url}'`,
        `export AVA_INGEST_TOKEN='${t}'`,
        'curl --fail-with-body -sS -X POST "$AVA_TRIAGE_URL?run=run-$(date +%F)" \\',
        '  -H "Content-Type: application/json" -H "x-ava-token: $AVA_INGEST_TOKEN" \\',
        '  --data-binary @bug_report.json',
      ].join('\n'),
    },
    {
      id: 'powershell',
      label: 'PowerShell',
      text: [
        `$env:AVA_TRIAGE_URL = '${url}'`,
        `$env:AVA_INGEST_TOKEN = '${t}'`,
        'Invoke-RestMethod -Method Post -Uri "$($env:AVA_TRIAGE_URL)?run=run-$(Get-Date -Format yyyy-MM-dd)" `',
        '  -Headers @{ "x-ava-token" = $env:AVA_INGEST_TOKEN } -ContentType "application/json" -InFile bug_report.json',
      ].join('\n'),
    },
    {
      id: 'bitbucket',
      label: 'Bitbucket Pipelines step (add AVA_TRIAGE_URL and a secured AVA_INGEST_TOKEN as repository variables)',
      text: bitbucketStep(),
    },
    {
      id: 'github',
      label: 'GitHub Actions step (add AVA_INGEST_TOKEN to the repository secrets)',
      text: [
        '- name: Send AVA reports to Jira',
        '  if: always()',
        '  shell: bash',
        '  env:',
        `    AVA_TRIAGE_URL: '${url}'`,
        '    AVA_INGEST_TOKEN: ${{ secrets.AVA_INGEST_TOKEN }}',
        '  run: |',
        "    find . -name 'bug_report*.json' -print0 | while IFS= read -r -d '' report; do",
        '      curl --fail-with-body -sS -X POST "$AVA_TRIAGE_URL?run=gh-${{ github.run_id }}" \\',
        '        -H "Content-Type: application/json" -H "x-ava-token: $AVA_INGEST_TOKEN" \\',
        '        --data-binary "@$report" || exit 1',
        '    done',
      ].join('\n'),
    },
  ];
}

// Jira search listing exactly the issues of one run.
export const issueSearchPath = (keys) => `/issues/?jql=${encodeURIComponent(`key in (${keys.join(', ')}) ORDER BY key ASC`)}`;

// An ISO timestamp in the viewer's locale and time zone.
export function formatTime(iso, locale, timeZone) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '-';
  const options = { dateStyle: 'medium', timeStyle: 'short' };
  try {
    return new Intl.DateTimeFormat(locale ? locale.replace('_', '-') : undefined, { ...options, timeZone }).format(d);
  } catch {
    return new Intl.DateTimeFormat(undefined, options).format(d); // unknown locale or zone
  }
}

// How long the admin page keeps re-reading a run table that still has runs in
// flight, so an abandoned or stuck run never polls for ever.
export const POLL_MS = 4000;
export const MAX_POLLS = 45;
// A run whose sign-off page has not been written yet counts as in flight only
// while it is this young; older runs without a page never got one.
const PAGE_WAIT_MS = 5 * 60 * 1000;

// Is a run still being worked on? `pending` is how many of its tests still have
// queue events waiting. With a Confluence space picked, a run that has been
// processed but has no page yet is also in flight, for a few minutes.
export function runInFlight(run, { pending = 0, spaceConfigured = false, now = Date.now() } = {}) {
  if (pending > 0) return true;
  if (!spaceConfigured || run.confluence_page_id) return false;
  const age = now - Date.parse(run.received_at);
  return Number.isFinite(age) && age >= 0 && age < PAGE_WAIT_MS;
}

// Marks each run `inFlight`. Only the newest runs can be in flight, so the
// caller looks up `pendingByRun` for those alone.
export const withProgress = (runs, pendingByRun = {}, opts = {}) => runs.map((r) => ({
  ...r,
  inFlight: runInFlight(r, { ...opts, pending: Number(pendingByRun[r.run_id]) || 0 }),
}));

export const shouldPoll = (runs = [], polls = 0) => polls < MAX_POLLS && runs.some((r) => r.inFlight);

// The overview at the top of the admin page: how many bugs are open, regressed
// and fixed, the sign-off verdict, and what each recent run found. Pure.
export const countStates = (findings = []) => {
  const n = { open: 0, regressed: 0, fixed: 0 };
  for (const f of findings) if (f.state in n) n[f.state] += 1;
  return n;
};

export const TREND_KINDS = ['New', 'Recurring', 'Regressed', 'Fixed'];
export const TREND_RUNS = 8;

export function overview(runs = [], states = {}) {
  const open = Number(states.open) || 0;
  const regressed = Number(states.regressed) || 0;
  const fixed = Number(states.fixed) || 0;
  const stored = open + regressed + fixed;
  // Newest first in, oldest first out, and never a run that is still counting.
  const done = runs.filter((r) => !r.inFlight).slice(0, TREND_RUNS).reverse();
  const trend = done.flatMap((r, i) => {
    const n = [r.new_count, r.recurring_count, r.regressed_count, r.fixed_count];
    return TREND_KINDS.map((kind, k) => ({ run: `#${i + 1}`, kind, value: Number(n[k]) || 0 }));
  });
  const split = [
    { type: 'open', label: 'Open', value: open },
    { type: 'regressed', label: 'Regressed', value: regressed },
    { type: 'fixed', label: 'Fixed', value: fixed },
  ].filter((d) => d.value > 0);
  return {
    stored,
    open: open + regressed,
    regressed,
    fixed,
    verdict: stored === 0 ? 'none' : open + regressed > 0 ? 'blocked' : 'clear',
    lastStatus: runs[0]?.status ?? null,
    trend: done.length ? trend : [],
    split,
  };
}

// The dashboard view: the overview plus the sign-off gate checks, the pipeline
// stage numbers, bug counts by type and a short list of bugs. Pure.
const STATE_ORDER = { regressed: 0, open: 1, fixed: 2 };
export const BUG_LIST_LIMIT = 10;

export const bugRows = (bugs = [], limit = BUG_LIST_LIMIT) => {
  const sorted = [...bugs]
    .filter((b) => b.state in STATE_ORDER)
    .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]
      || (Number(b.hits) || 0) - (Number(a.hits) || 0)
      || String(a.key).localeCompare(String(b.key), 'en', { numeric: true }));
  return { rows: sorted.slice(0, limit), more: Math.max(0, sorted.length - limit) };
};

export const byType = (bugs = []) => {
  const n = {};
  for (const b of bugs) if (b.state in STATE_ORDER) n[b.type] = (n[b.type] || 0) + 1;
  return Object.entries(n).map(([type, value]) => ({ type, value }))
    .sort((a, b) => b.value - a.value || a.type.localeCompare(b.type));
};

export function readiness(runs = [], bugs = []) {
  const o = overview(runs, countStates(bugs));
  const known = o.stored;
  const finished = runs.filter((r) => !r.inFlight);
  const latest = finished[0]?.status ?? null;
  const checks = known === 0 ? [] : [
    { id: 'open', label: 'No open bugs', pass: o.open === 0, detail: o.open === 0 ? 'none open' : `${o.open} open` },
    { id: 'regressed', label: 'No regressions', pass: o.regressed === 0, detail: o.regressed === 0 ? 'none back' : `${o.regressed} back` },
    { id: 'run', label: 'Latest run passed', pass: latest === 'passed', detail: latest ?? 'no run' },
  ];
  const headline = o.verdict === 'blocked' ? 'Not ready for sign-off'
    : o.verdict === 'clear' ? 'Ready for sign-off' : 'Nothing to sign off yet';
  const sub = o.verdict === 'blocked'
    ? `${o.open} of ${known} known bugs still open${o.regressed ? `, ${o.regressed} of them back after a fix` : ''}.`
    : o.verdict === 'clear' ? `All ${known} known bugs are fixed and the latest run passed.`
      : 'Send a report or play the demo story to see the gate.';
  return {
    ...o,
    headline,
    sub,
    checks,
    known,
    runCount: runs.length >= 10 ? '10+' : String(runs.length),
    fixedShare: known ? o.fixed / known : 0,
    types: byType(bugs),
    list: bugRows(bugs),
    timeline: timeline(runs),
    stages: gateStages(runs.filter((x) => !x.inFlight).length, o),
  };
}

// The last few finished runs, oldest first, as milestones on a line.
export const TIMELINE_RUNS = 6;
export const timeline = (runs = []) => runs.filter((r) => !r.inFlight).slice(0, TIMELINE_RUNS).reverse()
  .map((r, i, all) => ({
    label: `Run ${i + 1 + Math.max(0, runs.filter((x) => !x.inFlight).length - all.length)}`,
    status: r.status === 'passed' ? 'passed' : 'failed',
    news: Number(r.new_count) || 0,
    regressed: Number(r.regressed_count) || 0,
    fixed: Number(r.fixed_count) || 0,
  }));

// The release gate as four stages for a progress tracker. The first stage that
// is not complete is the current one; everything after it is not reached yet.
export function gateStages(runCount, o) {
  const known = o.stored;
  const fixPct = known ? Math.round((o.fixed / known) * 100) : 0;
  const done = [runCount > 0, known > 0, known > 0 && o.open === 0, o.verdict === 'clear'];
  const labels = [
    `Runs ingested (${runCount})`,
    `Bugs triaged (${known})`,
    `Bugs fixed (${o.fixed}/${known})`,
    o.verdict === 'clear' ? 'Signed off' : 'Sign-off',
  ];
  const pct = [done[0] ? 100 : 0, done[1] ? 100 : 0, fixPct, done[3] ? 100 : 0];
  const current = done.indexOf(false);
  return labels.map((label, i) => ({
    id: String(i + 1),
    label,
    percentageComplete: done[i] ? 100 : pct[i],
    status: done[i] ? 'visited' : i === current ? 'current' : 'unvisited',
  }));
}

// What de-duplication saved: stored mismatch occurrences against the Jira issues
// they became. Both numbers are counts of what is stored, nothing is estimated.
export function impact({ occurrences = 0, tests = 0 } = {}, issues = 0) {
  const occ = Math.max(0, Number(occurrences) || 0);
  const bugs = Math.max(0, Number(issues) || 0);
  return {
    occurrences: occ,
    tests: Math.max(0, Number(tests) || 0),
    issues: bugs,
    avoided: Math.max(0, occ - bugs),
    perIssue: bugs ? Math.round((occ / bugs) * 10) / 10 : 0,
  };
}

// The life of one bug as readable steps, oldest first.
const EVENT_LABEL = { new: 'Detected', recurring: 'Seen again', regressed: 'Regressed', fixed: 'Fixed' };
export const lifecycle = (events = []) => [...events]
  .sort((a, b) => String(a.at).localeCompare(String(b.at)))
  .map((e) => ({ kind: e.kind in EVENT_LABEL ? e.kind : 'new', label: EVENT_LABEL[e.kind] || String(e.kind), runId: e.runId, at: e.at }));

// The core's functional units, for the dashboard's 3D floorplan. A bug is placed on
// the unit that executes its instruction; this is a reading of the instruction and the
// mismatch type, not something the report states.
export const UNITS = [
  { id: 'fetch', label: 'Fetch' },
  { id: 'decode', label: 'Decode' },
  { id: 'alu', label: 'ALU' },
  { id: 'muldiv', label: 'MUL / DIV' },
  { id: 'branch', label: 'Branch' },
  { id: 'lsu', label: 'Load / Store' },
  { id: 'csr', label: 'CSR / Trap' },
  { id: 'regfile', label: 'Register file' },
];
const MULDIV = /^(mul|mulh|mulhsu|mulhu|div|divu|rem|remu)w?$/;
const LSU = /^(l[bhwd]u?|s[bhwd]|lr\.[wd]|sc\.[wd]|amo[a-z]+\.[wd]|fl[wd]|fs[wd])$/;
const BRANCH = /^(beq|bne|blt|bge|bltu|bgeu|jal|jalr|c\.(j|jal|jr|jalr|beqz|bnez))$/;
const CSR = /^(csr[a-z]+|ecall|ebreak|mret|sret|wfi)$/;

export function unitOf({ mnemonic = '', type = '' } = {}) {
  const m = String(mnemonic).toLowerCase();
  const t = String(type).toUpperCase();
  if (/^TEST(FAIL|ERROR)$/.test(t)) return 'other';
  if (t.includes('TRAP') || CSR.test(m)) return 'csr';
  if (t.includes('MEM') || LSU.test(m)) return 'lsu';
  if (MULDIV.test(m)) return 'muldiv';
  if (BRANCH.test(m)) return 'branch';
  return 'alu';
}

// Per unit: its bugs, counts by state and the worst state ('none' when it has none).
export function unitStats(bugs = []) {
  const known = bugs.filter((b) => b.state in STATE_ORDER);
  return UNITS.map((u) => {
    const mine = known.filter((b) => unitOf(b) === u.id)
      .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || String(a.key).localeCompare(String(b.key), 'en', { numeric: true }));
    const counts = { regressed: 0, open: 0, fixed: 0 };
    for (const b of mine) counts[b.state] += 1;
    const worst = counts.regressed ? 'regressed' : counts.open ? 'open' : counts.fixed ? 'fixed' : 'none';
    return { ...u, bugs: mine, counts, total: mine.length, worst };
  });
}
