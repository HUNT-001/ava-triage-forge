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
