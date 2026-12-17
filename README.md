# AVA Triage for Jira

**RISC-V verification bugs go straight into Jira, deduplicated, with an agent that explains them.**

[AVA](https://github.com/HUNT-001/ai-chip-design-platform) checks a processor's RTL against the Spike reference simulator instruction by instruction. Every nightly run produces `bug_report.json` files. Without this app, someone reads them by hand, decides which are new, files issues and pastes register values into each one. With it:

1. Your CI (Bitbucket Pipelines first, GitHub Actions as a second example) posts each report to a Forge web trigger, optionally with a `ci` object that says which commit and pipeline produced it.
2. Each distinct bug becomes **one** Jira issue, with an evidence table (run, step, PC, instruction, RTL value, ISS value), the build it was found in, and the exact command to reproduce it.
3. The same bug in a later run is added to the existing issue as a comment instead of opening a duplicate. Bugs are matched by *signature*: mismatch type + field + instruction.
4. The **AVA Triage** Rovo agent answers "what is wrong here and how do I reproduce it?", "which other bugs share a root cause?", "can we sign off?" and "what regressed?" from stored evidence, never from guesses. The same tools are available over MCP.

Codegeist 2026 · Apps for Specialized Industries (semiconductor verification) · Rovo agent

## Architecture

```
CI job ──POST bug_report.json (+ ci)──▶ webtrigger ava-ingest   token check, parse, record run, 202
  (x-ava-token, ?run=<id>)            └─ queue ava-findings ─▶ consumer (900 s, one event at a time)
                                              ├─ Forge SQL   runs, tests, findings, occurrences
                                              └─ Jira REST   create / comment / reopen, issue property "ava"
Confluence: one sign-off page per run, written after the last queued event of the run's reports (verdict, build, new / regressed / recurring / fixed bugs with Jira links)
Jira admin page: project, Confluence space, token, web trigger URL, "Load sample run", recent runs
Rovo agent "AVA Triage" + skill "ava-triage-playbook" ──actions──▶ get-ava-bug · find-similar-ava-bugs
MCP server "AVA Triage" (same actions as tools)                     ava-run-summary · ava-signoff-status · ava-regressions
```

Each report is one *test* (its `reprocmd` plus RTL log name). Each distinct bug is one *finding*, matched by signature: `sha256("type|field|mnemonic")[:12]`, the same as in [ava-relate-graph](../ava-relate-graph). A finding is:

- **new** the first time its signature is seen (one Jira issue, with the property `ava = {sig, type, field, mnemonic}`),
- **recurring** when a later run hits it again (a comment, never a duplicate issue),
- **fixed in run X** when every test that showed it has since run to the end without it (a test that did not run proves nothing),
- **regressed** when it comes back after a fix (comment, and the issue moves back out of Done if the workflow allows).

## Setup

### Install from the install link

You need an Atlassian site where you are a Jira admin. It is one app with two installs that share the same data: Jira (required, first) and Confluence (optional, adds the sign-off pages and the macro).

1. Open the install link: `<install link>`.
2. Pick your site and install the app on **Jira**.
3. Open the same link again and install it on **Confluence** if you want sign-off pages.

Without the second install everything in Jira works, and the admin page says Confluence is not connected.

### Configure

Then, as a Jira admin, open **Apps → AVA Triage** in Jira's navigation (the same screen is behind **Configure** in the app's entry under Manage apps; it is not listed in the admin settings sidebar) and:

1. pick the Jira project (the app uses its Bug type, or Task),
2. optionally pick a Confluence space for sign-off pages,
3. press **Generate token** and copy it (it is shown once), then copy the ready-made curl, PowerShell, Bitbucket Pipelines or GitHub Actions snippet,
4. press **Load sample run** to send three real AVA reports through the pipeline.

### Show the evidence panel (once per site)

Jira does not add an app's issue panel by itself, so do this once:

1. Open one of the new AVA issues.
2. Add the **AVA evidence** panel from the issue's apps button (next to the summary).
3. In the panel's **•••** menu choose **Show for all work items** (Jira admins only).

It now appears on every AVA bug, and only on those: first seen, last seen, occurrence count and regression history, the build it was last seen in, RTL vs ISS with the differing field highlighted, the steps around the divergence, the reproduce command and the history across runs. **AVA finding** in the right-hand column (state, occurrences, first and last seen, regressions, build) needs no setup.

To start a demo over, use **Reset demo data** on the admin page.

### Confluence sign-off

With a space picked on the admin page, every run gets a page "AVA sign-off: <run id>" with the build (run id, commit, branch, pipeline) and the new, recurring, regressed and fixed bugs. It is signed off only when no bug is open and every known test ran and passed. The page is written once, after the last queued event of the run's reports, and again only when something changed. To show the live status on any page, type `/AVA sign-off` in the editor. The macro follows the latest run; set a run id in its settings to pin one.

## Send reports from CI

### Bitbucket Pipelines (primary)

[`examples/bitbucket-pipelines.yml`](examples/bitbucket-pipelines.yml) posts every `bug_report*.json` the AVA step wrote, with a `ci` object built from the documented `BITBUCKET_*` variables.

1. Add the repository variables `AVA_TRIAGE_URL` (the web trigger URL from the admin page) and `AVA_INGEST_TOKEN` (mark it **Secured**).
2. Copy the step into your `bitbucket-pipelines.yml` and replace `./run-ava.sh` with your AVA run. The build image needs `bash`, `curl` and `jq`. Call it as `bash ./run-ava.sh` (or similar), not `./run-ava.sh`: Bitbucket's checkout does not guarantee your script's execute bit survived, and `bash file` does not need it.
3. The step fails if a post fails. The run id is `bb-<build number>`. By default the post step searches the whole repo for `bug_report*.json`, same as always; if your repo has other files named like that (sample data, test fixtures), set the optional repository variable `AVA_REPORT_DIR` to the one directory your AVA run actually writes its report(s) to, so only those get sent.
4. Optional: add a secured `AVA_BB_TOKEN` (a repository access token). The step then polls `GET <AVA_TRIAGE_URL>?run=<run id>` with the ingest token until the run's `state` is `processed` (every 5 s, at most 2 minutes, then it fails with a clear message). It posts a commit status named "AVA triage" (key `ava-triage`, never the pipeline's own key): `SUCCESSFUL` only when both `new` and `regressed` are 0, otherwise `FAILED`, with the counts in the description. In a pull request pipeline it also keeps one comment with the counts and the Jira keys, updating it on re-runs. The token is only sent in an `Authorization` header and is never printed. Without it nothing is posted and the counts are only logged. The older `BITBUCKET_STATUS_TOKEN` still posts a "sent" status under the same key, which the final one replaces.
5. Token scopes (repository access token, Repository settings > Security > Access tokens): **Repositories: Write** (`repository:write`) for the commit status, and **Pull requests: Write** (`pullrequest:write`) for the comment, which also covers reading comments to find the one to update. I could not load the Bitbucket REST reference pages, so these scope names are from my knowledge of the API and still need checking against the current docs.
6. The feedback runs in the same step, right after the post and before the AVA result is applied, so it also runs when the AVA verification failed. I did not use a `pipeline-completed` trigger because I could not confirm its syntax. The run id is derived as `bb-<build number>`, the same value the 202 reply echoes; the script does not parse it from the reply. The comment needs the `pull-requests` pipeline in the example, because `BITBUCKET_PR_ID` only exists there.

This exact file has not been run on a real pipeline yet. A close variant of it (same post and feedback logic, adapted for a demo repo) has: that run found two bugs -- a script called without `bash` lost its execute bit, and the post step picked up `bug_report*.json` fixtures committed elsewhere in the repo instead of the run's own output -- both reflected in points 2 and 3 above. Treat your first run as the test regardless.

### GitHub Actions (secondary)

[`examples/ava-github-action.yml`](examples/ava-github-action.yml) does the same with the `GITHUB_*` variables, the secret `AVA_INGEST_TOKEN` and the variable `AVA_TRIAGE_URL`.

### The `ci` object

Optional and backward compatible: a report without it is handled as before. A report with one that is not valid is refused with a `400`, so a typo never becomes stored data.

| Field | Rule |
|---|---|
| `provider` | `bitbucket` or `github`, up to 16 characters |
| `workspace` | up to 100 characters of letters, digits, `_`, `.`, `-` |
| `repo_full_name` | `owner/repo`, up to 200 characters |
| `commit` | hex hash, 7 to 64 characters |
| `branch` | up to 250 characters of letters, digits, spaces and `_ . - / + @ # : ( ) [ ]`; no `.` or `..` path part |
| `pr_id` | digits only, up to 12 |
| `pipeline_uuid` | up to 64 characters of letters, digits, `_`, `-`, `{`, `}` (GitHub puts its run id here) |
| `build_number` | digits only, up to 12 |

All fields are optional and empty values are dropped. Numbers are accepted for `pr_id` and `build_number` and stored as text.

Unknown keys are dropped and the whole object is limited to 2 KB. It is shown in the Jira description and comments, in the issue panel and the **AVA finding** sidebar, and in the run's Confluence page. Links are built only from documented URL patterns (Bitbucket: commit, branch and pull request; GitHub: commit, run, pull request and branch) and only when the fields they need are present. I found no documented URL for a Bitbucket pipeline result page, so the build number is shown without a link.

## Try it from a shell

```bash
export AVA_TRIAGE_URL="<web trigger url>" AVA_INGEST_TOKEN="<token>"
scripts/send-report.sh fixtures/bug_report_reg.json run-2026-12-01   # new issue
scripts/send-report.sh fixtures/bug_report_mem.json run-2026-12-01   # new issue
scripts/send-report.sh fixtures/bug_report_reg.json run-2026-12-02   # comment on the first one
scripts/send-report.sh fixtures/bug_report_reg_pass.json run-2026-12-03   # same test passes: fixed
scripts/send-report.sh fixtures/bug_report_reg.json run-2026-12-04   # it is back: regressed, reopened
```

On Windows: `.\scripts\send-report.ps1 fixtures\bug_report_reg.json run-2026-12-01`.

The web trigger answers `401` without the right `x-ava-token`, `400` for anything that is not an AVA report, `409` before a project is configured, `413` above 2 MB, and `202 {"run", "test", "findings", "jobIds", "status": "queued"}` otherwise. Issues appear within seconds. Re-sending the same report for the same run changes nothing: no second issue, no second occurrence, no new page write. A report with `"passed": true` is accepted and is how fixes are detected.

Then open Rovo chat in Jira, pick **AVA Triage** and ask *"Explain AVA-1"*.

## Rovo and MCP

| Tool | Answers |
|---|---|
| `get-ava-bug` | what is wrong in this issue, RTL vs ISS, how to reproduce it |
| `find-similar-ava-bugs` | which bugs probably share a root cause |
| `ava-run-summary` | what a run found |
| `ava-signoff-status` | whether the latest run can be signed off, and what blocks it |
| `ava-regressions` | what was fixed and came back |

All are read-only, and each checks that the person asking can see the issue or the AVA project in Jira. The triage playbook in [`skills/ava-triage-playbook`](skills/ava-triage-playbook/SKILL.md) is packaged as a Rovo skill: when to call which tool, how to map a mismatch to a hardware unit, and when a run counts as signed off.

### Use the tools from an MCP client

`rovo:mcp` is a Forge Preview feature, and external access is off until an admin turns it on:

1. In [Atlassian Administration](https://admin.atlassian.com): **Apps → Sites → your site → Connected apps → AVA Triage**, open the app details and turn on the tools you want to expose.
2. Add the server to your client. The URL ends in the app id from `manifest.yml`:
   ```bash
   claude mcp add --transport http ava-triage https://mcp.atlassian.com/forge/e523e228-b4b1-47e3-ac50-8cc4b08c5cd9
   ```
3. Sign in when the client opens the consent screen, pick the site, then ask *"Can we sign off the latest AVA run?"*

## Tests

```bash
npm test
```

They cover the decoder, signature parity with the Python graph, input rejection, queue event building within the async event size limits, finding planning, fix planning, the 429 backoff, the ADF bodies and the agent's evidence text. They also run the real ingest path and queue consumer against an in-memory Jira, database and Confluence: unauthorized, bad schema, oversize, partial and failed runs, duplicate and concurrent posts (no duplicate issues or occurrences), a crash between creating an issue and saving it, one page write per run, and the full lifecycle new → recurring → fixed → regressed with its provenance. The SQL itself and the Confluence and Jira calls are only exercised on a deployed site.

## Layout

```
manifest.yml           web trigger, queue consumer, SQL, UI modules, macro, Rovo agent, skill and MCP server
skills/                the triage playbook (Rovo skill)
src/index.js           web trigger, migrations trigger, Rovo action handlers
src/pipeline.js        validate, parse and enqueue (web trigger and "Load sample run")
src/consumer.js        queue consumer: Jira create / comment / reopen, fixes
src/db.js              Forge SQL schema (migrations) and queries
src/config.js          per-install config and ingest token in KVS
src/resolvers.js       admin page resolvers
src/issue.js           issue panel and issue context backend
src/confluence.js      writes the sign-off page for each run
src/signoff-data.js    what the page, the macro and the agent read for a run
src/macro.js           "AVA sign-off" macro backend
src/frontend/          admin page, issue panel and issue context (UI Kit)
src/core/              pure logic: parsing, ci validation and links, signatures, planning, ADF, backoff (no Forge imports)
fixtures/              real AGENT_D bug reports
scripts/               send a report from bash or PowerShell
examples/              bitbucket-pipelines.yml (primary) and ava-github-action.yml
```

## What is built

- [x] Ingest, dedup by signature, recurrence comments, Rovo agent with three actions, tests
- [x] Admin page, per-install token, queue consumer, Forge SQL, fixed and regressed tracking
- [x] Jira issue panel (UI Kit) showing RTL vs ISS side by side with the context window
- [x] Confluence page per run: verification sign-off with new, recurring and fixed bugs
- [x] Confluence macro showing a run's live sign-off status
- [x] Rovo skill, sign-off and regression tools, MCP server

## Support

Found a bug or stuck on setup? Open an issue at <https://github.com/HUNT-001/ava-triage-forge/issues> with what you did, what you expected and what happened. Issues are public, so leave out tokens and confidential report contents.

What the app stores and what it can access is in [PRIVACY.md](PRIVACY.md).

## License

MIT
