# AVA Triage for Jira

**RISC-V verification bugs go straight into Jira, deduplicated, with an agent that explains them.**

[AVA](https://github.com/HUNT-001/ai-chip-design-platform) checks a processor's RTL against the Spike reference simulator instruction by instruction. Every nightly run produces `bug_report.json` files. Without this app, someone reads them by hand, decides which are new, files issues and pastes register values into each one. With it:

1. AVA posts each report to a Forge web trigger.
2. Each distinct bug becomes **one** Jira issue, with an evidence table (run, step, PC, instruction, RTL value, ISS value) and the exact command to reproduce it.
3. The same bug in a later run is added to the existing issue as a comment instead of opening a duplicate. Bugs are matched by *signature*: mismatch type + field + instruction.
4. The **AVA Triage** Rovo agent answers "what is wrong here and how do I reproduce it?", "which other bugs share a root cause?", "can we sign off?" and "what regressed?" from stored evidence, never from guesses. The same tools are available over MCP.

Codegeist 2026 · Apps for Specialized Industries (semiconductor verification) · Rovo agent

## Architecture

```
AVA run ──POST bug_report.json──▶ webtrigger ava-ingest   token check, parse, record run, 202
  (x-ava-token, ?run=<id>)            └─ queue ava-findings ─▶ consumer (900 s, one event at a time)
                                              ├─ Forge SQL   runs, tests, findings, occurrences
                                              └─ Jira REST   create / comment / reopen, issue property "ava"
Confluence: one sign-off page per run (verdict, new / regressed / recurring / fixed bugs with Jira links)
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

You need Node 24, the Forge CLI 16 (`npm i -g @forge/cli`) and an Atlassian site with Jira.

```bash
npm install
forge login
npm run deploy -- -e development   # builds the copy-button frame, then forge deploy
```

### Install twice: Jira, then Confluence

It is one app with two installs that share the same data. Jira is required; Confluence adds the sign-off pages and the macro.

```bash
# 1. Jira (required, must come first)
forge install -e development --product jira --site <your-site>.atlassian.net
# 2. Confluence (optional)
forge install -e development --product confluence --site <your-site>.atlassian.net
```

`forge install list` should show one installation id connected to both. After a change that adds permissions, run `forge install --upgrade` for each. To remove the app, uninstall it from Confluence before Jira.

Without the second install everything in Jira works, and the admin page says Confluence is not connected.

### Configure

Then, as a Jira admin, open **Apps → AVA Triage** in Jira's navigation (the same screen is behind **Configure** in the app's entry under Manage apps; it is not listed in the admin settings sidebar) and:

1. pick the Jira project (the app uses its Bug type, or Task),
2. optionally pick a Confluence space for sign-off pages,
3. press **Generate token** and copy it (it is shown once), then copy the ready-made curl, PowerShell or GitHub Actions snippet,
4. press **Load sample run** to send three real AVA reports through the pipeline.

### Show the evidence panel (once per site)

Jira does not add an app's issue panel by itself, so do this once:

1. Open one of the new AVA issues.
2. Add the **AVA evidence** panel from the issue's apps button (next to the summary).
3. In the panel's **•••** menu choose **Show for all work items** (Jira admins only).

It now appears on every AVA bug, and only on those: RTL vs ISS with the differing field highlighted, the steps around the divergence, the reproduce command and the history across runs. **AVA finding** in the right-hand column (state, hits, runs) needs no setup.

To start a demo over, use **Reset demo data** on the admin page.

### Confluence sign-off

With a space picked on the admin page, every run gets a page "AVA sign-off: <run id>" that is signed off only when no bug is open and every known test ran and passed. To show the live status on any page, type `/AVA sign-off` in the editor. The macro follows the latest run; set a run id in its settings to pin one.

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

The web trigger answers `401` without the right `x-ava-token`, `400` for anything that is not an AVA report, `409` before a project is configured, `413` above 2 MB, and `202 {"run", "test", "findings", "jobIds", "status": "queued"}` otherwise. Issues appear within seconds. Re-sending the same report for the same run changes nothing. A report with `"passed": true` is accepted and is how fixes are detected.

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

They cover the decoder, signature parity with the Python graph, input rejection (and passing reports), queue event building within the async event size limits, finding planning (new / duplicate / occurrence / recurring / regressed), fix planning, a four-run lifecycle, the 429 backoff, the ADF bodies and the agent's evidence text.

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
src/connect/           "Connect AVA" frame with copy buttons (Custom UI, built to static/)
src/core/              pure logic: parsing, signatures, planning, ADF, backoff (no Forge imports)
fixtures/              real AGENT_D bug reports
scripts/               send a report from bash or PowerShell
```

## Roadmap to the Dec 22 submission

- [x] Ingest, dedup by signature, recurrence comments, Rovo agent with three actions, tests
- [x] Admin page, per-install token, queue consumer, Forge SQL, fixed and regressed tracking
- [x] Jira issue panel (UI Kit) showing RTL vs ISS side by side with the context window
- [x] Confluence page per run: verification sign-off with new, recurring and fixed bugs
- [x] Confluence macro showing a run's live sign-off status
- [x] Rovo skill, sign-off and regression tools, MCP server
- [ ] GitHub Action in AVA that posts every `bug_report.json` after a run
- [ ] Teamwork Graph: link each issue to the commit and PR that touched the failing unit
- [ ] Demo video (under 5 minutes) on a live Jira site

## Support

Found a bug or stuck on setup? Open an issue at <https://github.com/HUNT-001/ava-triage-forge/issues> with what you did, what you expected and what happened. Issues are public, so leave out tokens and confidential report contents.

What the app stores and what it can access is in [PRIVACY.md](PRIVACY.md).

## License

MIT
