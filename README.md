# AVA Triage for Jira

**Chip verification bugs go straight into Jira: deduplicated, tracked until they stay fixed, and able to block the release.**

![Built on Forge](https://img.shields.io/badge/built%20on-Atlassian%20Forge-0052CC) ![Tests](https://img.shields.io/badge/tests-144%20passing-22A06B) ![External network access](https://img.shields.io/badge/external%20network%20access-none-22A06B) ![License](https://img.shields.io/badge/license-MIT-lightgrey)

![The digital twin: each red cube is a regressed bug, on the hardware unit that runs its instruction](docs/images/digital-twin.gif)

*Each cube is a bug, placed on the hardware unit that runs its instruction. Red means it was fixed and came back.*

| | |
|---|---|
| **Install** | [Install AVA Triage for Jira](https://developer.atlassian.com/console/install/e523e228-b4b1-47e3-ac50-8cc4b08c5cd9?signature=AYABeHOj3LAMf6iJoFo%2Fd9f%2F6%2FkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2gMwofTb67fVo5g7evmqPAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJvbZnAZEWqvEm8MowIBEIA7%2Fuaf1MYz1Dr%2Fa41JMtHnV9wbeBv9dZPdWpfT0rA3WWIHk1Xq%2FjJiF4vNIUFH3nKGQ8eDm813J5pEdkgAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFIPrL4pW95uEFODlY5IBNVAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMfLdrXrY562spfk21AgEQgDsnwujulaWqOpFO8fPqep7tQaCpmK16jUxo9GbR9kBoYI8DTIjosBOH5yJB0zeUfftBVus8w3hapQQbaAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbv6j8gZF%2F8QVu6K%2BoDRU7MAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyESHmcjdzXOkd2f4ICARCAOwkPdnBpPdcljUNrmww0FhewzdVnJ8D1e4D6KfQn5frqb3%2B0QESU9L%2BHBBr1uWFi6WwuESvD5IuX80yDAgAAAAAMAAAQAAAAAAAAAAAAAAAAALE39VgBPoy%2BD1HndUKCt9%2F%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJoA0zEV1LeXQM535rpk6s2sHyRfpu3oUSdRXkJbPax0SbY%2B%2FWznMgZVHfKWzQHApNrwNef0Vqo37ZLaNztJOD96CA%3D&product=jira&product=confluence) |
| **Demo video** | [Watch the demo (3 min)](https://youtu.be/lUVyUNQ7y2M) |
| **Try it** | [Judge steps, about 5 minutes](#for-judges-try-it-in-about-5-minutes), no CI and no token needed |
| **App ID** | `e523e228-b4b1-47e3-ac50-8cc4b08c5cd9` |

Codegeist 2026 · Apps for Specialized Industries (semiconductor verification) · Bonus tracks: **Best Rovo Agent** and **Best MCP App**

## The problem

[AVA](https://github.com/HUNT-001/ai-chip-design-platform) checks a processor's RTL against the Spike reference simulator instruction by instruction, and writes a `bug_report.json` for each test. Someone then has to read those files, decide which bugs are new, file issues and paste register values into each one.

This app does that work. If 400 failing tests hide 12 root causes, you get 12 Jira issues, not 400. Each has the evidence, the build it was found in and the exact command to reproduce it. It also reads [JUnit XML from any CI](#any-ci-not-only-ava).

### How it differs from Jira's own Triage Agent

Jira's Triage Agent reviews new work items and recommends next steps, such as how to categorize and route them. AVA Triage works before and after that point: it turns machine test results into issues, recognises the same bug from run to run, proves when it is fixed or back, and blocks the release. The two can be used side by side.

## What it looks like

**Jira refuses the release while a fixed bug is back.** A workflow validator names the bugs.

<img src="docs/images/release-gate.png" alt="Jira message: Blocked by AVA Triage, 4 bugs are regressed: AVA-8, AVA-9, AVA-10, AVA-11" width="560">

**Click a bug to see what went wrong.** Expected against actual value, the bit that differs, the decoded instruction and where to start looking.

![Bug inspector open on a mulh bug, showing expected and actual values, the differing bit and the instruction fields](docs/images/inspector.png)

**One view of release readiness**, for engineers as well as admins.

![AVA Dashboard with the sign-off gate blocked and the release pipeline](docs/images/dashboard.png)

<table>
<tr>
<td width="50%" valign="top"><b>Every issue carries its evidence</b>, with links to the commit, pull request and pipeline.<br><br><img src="docs/images/evidence.png" alt="AVA evidence panel on a Jira issue"></td>
<td width="50%" valign="top"><b>The Rovo agent triages a run</b>: it groups bugs by hardware unit and drafts a comment for you to approve.<br><br><img src="docs/images/rovo.png" alt="Rovo agent grouping four regressed bugs by hardware unit"></td>
</tr>
</table>

*These are screenshots of the live app with its built-in sample data.*

**Contents:** [For judges](#for-judges-try-it-in-about-5-minutes) · [Any CI](#any-ci-not-only-ava) · [Release gate](#the-release-gate) · [Rovo agent](#best-rovo-agent) · [MCP](#best-mcp-app) · [How it works](#how-it-works) · [Setup](#setup) · [Send reports from CI](#send-reports-from-ci) · [Limitations](#known-limitations) · [Tests](#tests)

## For judges: try it in about 5 minutes

You need an Atlassian site where you are a Jira admin, with **Jira** on it (Confluence is optional and only adds the sign-off pages). Nothing else is required: no CI, no AVA, no token to copy.

1. **Install.** Open the install link, press **Get app**, pick your site, tick **Confluence** if you want sign-off pages, and press **Install**. If Jira shows "Installation failed" right after the site was created, wait a minute and open the link again; it will say the app is already installed.
2. **Open the app.** In Jira go to **Apps → AVA Triage**. The page opens with a short checklist.
3. **Pick a Jira project** for the bugs and press **Save project**. The app uses the project's Bug issue type, or Task if it has none. Optionally pick a **Confluence space** for the sign-off pages.
4. **Generate token.** You do not need to copy it for this test.
5. **Press Load sample run.** It sends four AVA reports (two multiplier write-back bugs, `mul` and `mulh`, a store address bug, a missed trap) through the same pipeline a CI job uses. Press it a second time to see recurrences.
6. **Press Refresh** on the page. Results usually appear within seconds; if several runs were sent at once, give it a minute or two.

**What you should see**

- **Recent runs** on the page: the first run shows `New 4`, later runs show `Recurring 4`, each with links to the Jira issues and the sign-off page.
- **Four Jira issues** in your project, titled like `[AVA] REGMISMATCH on mul (rd_val) at 0x0000100c`. Each has an evidence table (run, step, PC, instruction, RTL value, ISS value), the build it was found in, the signature, the reproduce command and `ava-…` labels. The second run adds a "seen again" comment instead of a duplicate issue.
- **A Confluence page** "AVA sign-off: <run id>" with the verdict (NOT SIGNED OFF while bugs are open), the build and the bugs grouped as new, recurring, regressed and fixed.
- To start over, press **Reset demo data** at the bottom of the page. It keeps your settings and token.

### The dashboard

As a Jira admin open **Jira settings → Apps → AVA Dashboard** (a Forge Custom UI page; it needs the demo data from the steps above, and the demo story's steps 1 to 3 show every state).

- **Sign-off gate and release pipeline.** The share of known bugs fixed, why the gate is blocked, and the four stages from runs ingested to sign-off.
- **Digital twin.** A rotatable 3D floorplan of the core. Each bug is a cube on the unit that runs its instruction (fetch, decode, ALU, multiply and divide, branch, load and store, CSR and trap, register file), coloured by state; units with a regressed bug pulse. Click a unit to filter the bug list.
- **Bug inspector.** Click a cube: expected versus actual value, a bit strip with the differing bits marked, the instruction split into its fields, and where to start looking. The starting points are rules on the instruction and the bit pattern, not a root-cause analysis, and the page says so. The unit is inferred from the instruction and mismatch type; a unit with no cube is not proof it was covered.
- **Impact strip.** Mismatch occurrences stored, Jira issues created and duplicates avoided, counted from stored data (the demo data included, so it is not a field result).

If your browser has no WebGL the 3D view is replaced by a note and the rest of the page works.

### Any CI, not only AVA

The web trigger also accepts a JUnit XML file (pytest `--junitxml`, Maven, Gradle, Jest, Go and cocotb can all write one) or a small JSON report. A failing test becomes one Jira bug, with the same dedup, regressed and fixed lifecycle, the same sign-off page and the same release gate as an AVA mismatch.

```
curl -X POST "$AVA_URL?run=build-123" -H "x-ava-token: $AVA_TOKEN" --data-binary @report.xml
```

Forge drops the line breaks in a web trigger body. The report is still read correctly, but the lines of a multi-line failure message run together. To keep them apart, send spaces instead: `tr '\n' ' ' < report.xml | curl ... --data-binary @-`.

JSON form: `{ "suite": "smoke", "tests": [ { "name": "uart_echo", "status": "failed", "message": "no echo", "repro": "make uart" } ] }`. Status is `passed`, `failed`, `error` or `skipped`.

- One file is one suite. A later clean run of the same suite marks its bugs fixed; if a failure returns, the bug is regressed.
- The signature is the same SHA-256 formula as for AVA, over `TESTFAIL` or `TESTERROR`, the class or suite, and the test name. A test that is renamed is a new bug.
- A file where every test was skipped proves nothing, so it never marks a bug fixed.
- These bugs are not hardware mismatches, so they do not appear on the 3D twin and have no "Where to look" hints. They do appear in the bug list, the issue panel, the gate and the Rovo agent.

- **Close fixed bugs (optional).** On the admin page, under the project, a switch moves a bug to Done when a clean run fixes it. It is off by default. It uses a status named Done, Closed, Resolved or Fixed, or the only status in the done category. If there is none, or Jira refuses, the bug is still recorded as fixed and the run goes on. A regression reopens it as before.

## Saved filters (optional)

The issue property registers three search fields, `avaSig` (signature), `avaType` (mismatch type) and `avaInstr` (instruction). The admin page's "Saved filters" section creates five Jira filters over them, owned by the admin and shared with the project: all bugs, open bugs, multiplier and divider bugs, memory bugs, and test report failures. They also work in plain JQL, for example `project = AVA AND avaType = REGMISMATCH AND avaInstr in (mul, mulh)`.

## The release gate

Two workflow validators stop a Jira transition (for example to Released) while AVA bugs are still broken. They are `jira:workflowValidator` modules, a Forge Preview feature.

| Validator | Blocks while |
|---|---|
| **AVA - no regressed bugs** | any AVA bug has regressed (fixed, then came back) |
| **AVA - sign-off clear** | any AVA bug is open or regressed |

Put the validator on the step that means "we ship this", such as a Released status, not on the everyday Done transition. On Done, one regressed bug stops every other bug from being closed, including by "Close fixed bugs".

To try it, edit a workflow in a company-managed or team-managed project, select a transition, open **Validators**, add one of the two and publish. Move an issue through that transition while the demo story is at step 3 (all four bugs regressed): Jira refuses with a message naming the bugs, for example "Blocked by AVA Triage: 4 bugs are regressed (AVA-8, AVA-9, AVA-10, AVA-11)". After step 2 (all fixed) the same transition goes through. If the app cannot read its data, the validators let the transition through and log the problem, so a fault in the app never locks a team out of its workflow.

### For engineers who are not admins

The dashboard is also a tab in the project where AVA files its bugs (the **AVA** tab on the project's page). It checks that the user can see that project, not that they administer Jira, and it shows nothing in other projects. The Jira settings page stays admin-only.

### The inspector on each issue

The **AVA evidence** panel on an issue now includes **Where to look**: expected against actual value, the differing bits, the instruction split into its fields and starting points for the unit involved. It is the same code as the dashboard inspector, and the same caveat applies: hints from rules, not a root cause.

### Measure the impact on your own reports

```bash
node scripts/impact-report.mjs <folder with bug_report*.json>
```

It reads the reports with the app's own parsing and signature code and prints the mismatches found, the Jira issues the app would open and the duplicates avoided. Every number is a count of your input. The five sample reports in `fixtures/` hold one bug each, so they show no saving; a real run with repeated failures does.

### Best Rovo Agent

The agent is the `rovo:agent` module `ava-triage-agent` in `manifest.yml`, with the `rovo:skill` `ava-triage-skill` ([`skills/ava-triage-playbook`](skills/ava-triage-playbook/SKILL.md)) and seven `action` modules.

1. Open one of the AVA issues, click **Ask Rovo**, open the agent picker and search **AVA**, then choose **AVA Triage**.
2. Ask *"What is wrong in this issue and how do I reproduce it?"*, *"Can we sign off the latest run? If not, what is blocking it?"* *"What regressed recently?"* or *"Triage the latest run for me."* The agent calls an action first and takes register values, program counters and run ids only from stored evidence; it never invents them. The hardware unit it names (multiplier, load-store unit and so on) is its own reading of the mismatch, and it says so when the evidence is thin.

The agent needs Rovo on the site. If your site has no **Ask Rovo** button, everything else in this README still works, and the demo video shows the agent running.

### Best MCP App

The tools are the `rovo:mcp` module `ava-mcp`: the same tools the agent uses: six read-only ones and one write tool (`ava-link-related-bugs`). `rovo:mcp` is a Forge Preview feature, and external access is off until a site admin turns it on:

1. In [Atlassian Administration](https://admin.atlassian.com): **Apps → Sites → your site → Connected apps → AVA Triage**, open the app details, and under Tools turn on **Expose tools to MCP-compatible apps**. It is one switch for all of the app's tools.
2. Add the server to an MCP client. With Claude Code:
   ```bash
   claude mcp add --transport http ava-triage https://mcp.atlassian.com/forge/e523e228-b4b1-47e3-ac50-8cc4b08c5cd9
   ```
3. Sign in when the client opens the consent screen, pick your site, and ask *"Which AVA bugs are open and how do I reproduce them?"* or *"Can we sign off the latest AVA run?"*.

### If something looks off

| You see | Why | What to do |
|---|---|---|
| Jira shows "Installation failed" right after the site was created | Jira was still being set up | Wait a minute, open the install link again |
| Jira says "Installation successful" but Confluence says "Installation failed" | The site has no Confluence, or it is still being set up | Carry on: only the sign-off pages need Confluence. To add them later, open the install link again once `/wiki` opens on your site |
| No **AVA Triage** under Apps | The Jira install did not finish, or the page is cached | Refresh; if it is still missing, open the install link again |
| Run rows show `0` and `-` | The run is queued and still being processed | Press **Refresh** after a short wait; under a burst of runs it can take a couple of minutes |
| No **Ask Rovo** button | Rovo is not enabled on this site | Skip the agent, use the MCP route, or watch the video |
| No **AVA evidence** panel on an issue | Jira does not add an app's panel by itself | See "Show the evidence panel" below. The same evidence is already in the issue description. |

## How it works

![Architecture](docs/architecture.svg)

```
CI job ──POST bug_report.json (+ ci)──▶ webtrigger ava-ingest   token check, parse, record run, 202
  (x-ava-token, ?run=<id>)            └─ queue ava-findings ─▶ consumer (900 s, one event at a time)
                                              ├─ Forge SQL   runs, tests, findings, occurrences
                                              └─ Jira REST   create / comment / reopen, issue property "ava"
Confluence: one sign-off page per run, written after the last queued event of the run's reports
Jira admin page: project, Confluence space, token, web trigger URL, "Load sample run", recent runs
Rovo agent "AVA Triage" + skill "ava-triage-playbook" ──actions──▶ get-ava-bug · find-similar-ava-bugs
MCP server "AVA Triage" (same actions as tools)                     ava-run-summary · ava-triage-run · ava-signoff-status · ava-regressions
```

Each report is one *test* (its `reprocmd` plus RTL log name). Each distinct bug is one *finding*, matched by signature: `sha256("type|field|mnemonic")[:12]`, the same formula my ava-relate-graph project uses. The signature is deliberately one bug class (mismatch type, field and instruction), not one program counter: every occurrence of the class lands on the same issue, and each occurrence keeps its own step, PC, operands and RTL/ISS values in the evidence table. That keeps one issue per root-cause suspect instead of one per failing test, and it is the same key AVA itself uses, so the two stay in step. A finding is:

- **new** the first time its signature is seen (one Jira issue, with the property `ava = {sig, type, field, mnemonic}`),
- **recurring** when a later run hits it again (a comment, never a duplicate issue),
- **fixed in run X** when every test that showed it has since run to the end without it (a test that did not run proves nothing),
- **regressed** when it comes back after a fix (comment, and the issue moves back out of Done if the workflow allows).

The app stores everything in Forge storage on your site and declares no external network access. What it stores and what it can access is in [PRIVACY.md](PRIVACY.md).

## Setup

### Install

You need an Atlassian site where you are a Jira admin. It is one app with two installs that share the same data: Jira (required) and Confluence (optional, adds the sign-off pages and the macro). The install dialog offers Confluence as a checkbox; if you skip it, open the link again later and install on Confluence. Without it everything in Jira works, and the admin page says Confluence is not connected.

### Configure

As a Jira admin, open **Apps → AVA Triage** in Jira's navigation (the same screen is behind **Configure** in the app's entry under Manage apps; it is not listed in the admin settings sidebar) and:

1. pick the Jira project (the app uses its Bug type, or Task),
2. optionally pick a Confluence space for sign-off pages,
3. press **Generate token** and copy it (it is shown once), then copy the ready-made curl, PowerShell, Bitbucket Pipelines or GitHub Actions snippet,
4. press **Load sample run** to send four AVA reports through the pipeline.

### Show the evidence panel (once per site)

Jira does not add an app's issue panel by itself, so do this once:

1. Open one of the new AVA issues.
2. Add the **AVA evidence** panel from the issue's apps button (next to the summary).
3. In the panel's **•••** menu choose **Show for all work items** (Jira admins only).

It now appears on every AVA bug, and only on those: first seen, last seen, occurrence count and regression history, the build it was last seen in, RTL vs ISS with the differing field highlighted, the steps around the divergence, the reproduce command and the history across runs. **AVA finding** in the right-hand column (state, occurrences, first and last seen, regressions, build) needs no setup.

### Confluence sign-off

With a space picked on the admin page, every run gets a page "AVA sign-off: <run id>" with the build (run id, commit, branch, pipeline) and the new, recurring, regressed and fixed bugs. It is signed off only when no bug is open and every known test ran and passed. The page is written once, after the last queued event of the run's reports, and again only when something changed. To show the live status on any page, type `/AVA sign-off` in the editor. The macro follows the latest run; set a run id in its settings to pin one.

## Send reports from CI

### Bitbucket Pipelines (primary)

[`examples/bitbucket-pipelines.yml`](examples/bitbucket-pipelines.yml) posts every `bug_report*.json` the AVA step wrote, with a `ci` object built from the documented `BITBUCKET_*` variables.

1. Add the repository variables `AVA_TRIAGE_URL` (the web trigger URL from the admin page) and `AVA_INGEST_TOKEN` (mark it **Secured**).
2. Copy the step into your `bitbucket-pipelines.yml` and replace `./run-ava.sh` with your AVA run. The build image needs `bash`, `curl` and `jq`. Call it as `bash ./run-ava.sh` (or similar), not `./run-ava.sh`: Bitbucket's checkout does not guarantee your script's execute bit survived, and `bash file` does not need it.
3. The step fails if a post fails. The run id is `bb-<build number>`. By default the post step searches the whole repo for `bug_report*.json`; if your repo has other files named like that (sample data, test fixtures), set the optional repository variable `AVA_REPORT_DIR` to the one directory your AVA run actually writes its report(s) to, so only those get sent.
4. Optional: add a secured `AVA_BB_TOKEN` (a repository access token). The step then polls `GET <AVA_TRIAGE_URL>?run=<run id>` with the ingest token until the run's `state` is `processed` (every 5 s, at most 2 minutes, then it fails with a clear message). It posts a commit status named "AVA triage" (key `ava-triage`, never the pipeline's own key): `SUCCESSFUL` only when both `new` and `regressed` are 0, otherwise `FAILED`, with the counts in the description. In a pull request pipeline it also keeps one comment with the counts and the Jira keys, updating it on re-runs. The token is only sent in an `Authorization` header and is never printed. Without it nothing is posted and the counts are only logged. The older `BITBUCKET_STATUS_TOKEN` still posts a "sent" status under the same key, which the final one replaces.
5. Token scopes (repository access token, Repository settings > Security > Access tokens): **Repositories: Write** (`repository:write`) for the commit status, and **Pull requests: Write** (`pullrequest:write`) for the comment, which also covers reading comments to find the one to update. These names are from my reading of the Bitbucket API; if a call returns 403, check them against the current Bitbucket Cloud REST docs.
6. The feedback runs in the same step, right after the post and before the AVA result is applied, so it also runs when the AVA verification failed. The run id is derived as `bb-<build number>`, the same value the 202 reply echoes; the script does not parse it from the reply. The comment needs the `pull-requests` pipeline in the example, because `BITBUCKET_PR_ID` only exists there.

**What has been verified on a real pipeline.** A close variant of this step (same post and polling logic, adapted for a demo repository) ran on Bitbucket Pipelines: reports were posted with their `ci` object, the step waited for the run to be processed, and the app produced new, recurring, fixed and regressed results in Jira and Confluence. That run found two bugs in my first version, both fixed above: a script called without `bash` lost its execute bit, and the post step picked up `bug_report*.json` fixtures committed elsewhere in the repo instead of the run's own output. The **commit status** and **pull request comment** calls were then checked on a real pull request pipeline: the "AVA triage" commit status carried the counts, and a single pull request comment ("AVA triage results", with the run, the commit and the Jira issue keys) appeared, posted with a repository access token.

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

The web trigger answers `401` without the right `x-ava-token`, `400` for anything that is not an AVA report, `409` before a project is configured, `413` above 2 MB, and `202 {"run", "test", "findings", "jobIds", "status": "queued"}` otherwise. Re-sending the same report for the same run changes nothing: no second issue, no second occurrence, no new page write. A report with `"passed": true` is accepted and is how fixes are detected.

## Rovo and MCP tools

| Tool | Answers |
|---|---|
| `get-ava-bug` | what is wrong in this issue, RTL vs ISS, how to reproduce it |
| `find-similar-ava-bugs` | which bugs probably share a root cause |
| `ava-run-summary` | what a run found |
| `ava-triage-run` | groups a run's bugs by hardware unit, flags likely shared root causes, and drafts a comment for the user to approve (nothing is posted) |
| `ava-signoff-status` | whether the latest run can be signed off, and what blocks it |
| `ava-regressions` | what was fixed and came back |
| `ava-link-related-bugs` | **writes to Jira:** links two AVA bugs as related and records the reason as a comment |

The first six are read-only and each checks that the person asking can see the issue or the AVA project in Jira. `ava-link-related-bugs` is the only tool that changes anything. It runs as the person asking, not as the app, so Jira's own permission to link issues decides, it works only on issues AVA Triage created, it needs a reason, and it does nothing if the link already exists. The agent is told to call it only after the user asks or agrees. The triage playbook in [`skills/ava-triage-playbook`](skills/ava-triage-playbook/SKILL.md) is packaged as a Rovo skill: when to call which tool, how to map a mismatch to a hardware unit, and when a run counts as signed off.

## Known limitations

- **Test identity.** A test is identified by its `reprocmd` plus the RTL log file name. The stock AVA comparator writes `reprocmd` only when it finds a mismatch, so a passing run of the same test counts as a fix only if it reports the same `reprocmd`. The demo script I use pins one truthful `reprocmd` in both its passing and failing reports.
- **Fixed does not close.** A fixed bug gets a comment; its Jira status is left to your team. A regression reopens the issue only if it is in a Done status and the workflow has a transition back to To Do or In Progress.
- **One live verdict.** Each test remembers only the last run it was in, so only the latest run has a live sign-off verdict; older runs keep their written page.
- **Timing.** One run is processed within seconds. Several runs sent at once are processed in the background and can take a couple of minutes, and their sign-off pages may appear out of order.
- **Release gate.** `jira:workflowValidator` is a Forge Preview module. The validators read all open or regressed bugs on the site (one AVA project per site) and fail open if the app cannot read its data.
- **Rovo and MCP.** The agent needs Rovo on the site. `rovo:mcp` is a Forge Preview feature and an admin must enable the tools.
- **Pull request comment on a re-run:** the update-in-place path (a second run edits the same comment) was not exercised on a real pipeline. The first-run comment and the commit status were.

## Tests

```bash
npm test
```

They cover the dashboard numbers, the instruction decoder and bit diff, the decoder, signature parity with the Python graph, input rejection, queue event building within the async event size limits, finding planning, fix planning, the 429 backoff, the ADF bodies and the agent's evidence text. They also run the real ingest path and queue consumer against an in-memory Jira, database and Confluence: unauthorized, bad schema, oversize, partial and failed runs, duplicate and concurrent posts (no duplicate issues or occurrences), a crash between creating an issue and saving it, one page write per run, and the full lifecycle new → recurring → fixed → regressed with its provenance. The SQL itself and the Confluence and Jira calls are only exercised on a deployed site.

## Layout

```
manifest.yml           web trigger, queue consumer, SQL, UI modules, macro, Rovo agent, skill and MCP server
skills/                the triage playbook (Rovo skill)
docs/                  architecture diagram and screenshots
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
src/gate.js            workflow validators: block a transition while AVA bugs are regressed or open
src/project-resolvers.js  dashboard resolvers for the project page (project access, not admin)
scripts/impact-report.mjs  counts issues and duplicates avoided for a folder of reports
static/dashboard/      AVA Dashboard (Custom UI): src/ is the source, build/ is the committed bundle (npm run build)
src/core/              pure logic: parsing, ci validation and links, signatures, planning, ADF, backoff, dashboard numbers, instruction decoding and bit diff (no Forge imports)
fixtures/              real AGENT_D bug reports
scripts/               send a report from bash or PowerShell
examples/              bitbucket-pipelines.yml (primary) and ava-github-action.yml
```

## Support

Found a bug or stuck on setup? Open an issue at <https://github.com/HUNT-001/ava-triage-forge/issues> with what you did, what you expected and what happened. Issues are public, so leave out tokens and confidential report contents.

## License

MIT
