# AVA Triage for Jira

**RISC-V verification bugs go straight into Jira, deduplicated, with an agent that explains them.**

[AVA](https://github.com/HUNT-001/ai-chip-design-platform) checks a processor's RTL against the Spike reference simulator instruction by instruction. Every nightly run produces `bug_report.json` files. Without this app, someone reads them by hand, decides which are new, files issues and pastes register values into each one. With it:

1. AVA posts each report to a Forge web trigger.
2. Each distinct bug becomes **one** Jira issue, with an evidence table (run, step, PC, instruction, RTL value, ISS value) and the exact command to reproduce it.
3. The same bug in a later run is added to the existing issue as a comment instead of opening a duplicate. Bugs are matched by *signature*: mismatch type + field + instruction.
4. The **AVA Triage** Rovo agent answers "what is wrong here and how do I reproduce it?", "which other bugs share a root cause?" and "what did last night's run find?" from stored evidence, never from guesses.

Codegeist 2026 · Apps for Specialized Industries (semiconductor verification) · Rovo agent

## Architecture

```
AVA nightly run ──POST bug_report.json──▶ webtrigger ava-ingest
   (x-ava-token, ?run=<id>)                  │
                                             ├─ core/triage.js   parse, signature, plan (pure, tested)
                                             ├─ Forge KVS        sig:<id> → issue, hits, runs, evidence
                                             └─ Jira REST v3     create issue  |  comment on recurrence
Rovo agent "AVA Triage" ──actions──▶ get-ava-bug · find-similar-ava-bugs · ava-run-summary
```

Signatures are computed exactly as in [ava-relate-graph](../ava-relate-graph), so a bug has the same id in the graph and in Jira.

## Setup

You need Node 22+, the Forge CLI (`npm i -g @forge/cli`), an Atlassian developer site with Jira, and a Jira project (key `AVA` below) with a `Bug` issue type.

```bash
npm install
forge login
forge register                       # writes the real app id into manifest.yml
forge variables set JIRA_PROJECT_KEY AVA
forge variables set --encrypt AVA_INGEST_TOKEN "<long random string>"
forge deploy
forge install --product jira --site <your-site>.atlassian.net
forge webtrigger                     # pick ava-ingest, copy the URL
```

Optional: `forge variables set JIRA_ISSUE_TYPE Task` if the project has no `Bug` type.

## Try it

```bash
export AVA_TRIAGE_URL="<webtrigger url>" AVA_INGEST_TOKEN="<token>"
scripts/send-report.sh fixtures/bug_report_reg.json run-2026-12-01   # creates AVA-1
scripts/send-report.sh fixtures/bug_report_mem.json run-2026-12-01   # creates AVA-2
scripts/send-report.sh fixtures/bug_report_reg.json run-2026-12-02   # comments on AVA-1
```

On Windows: `.\scripts\send-report.ps1 fixtures\bug_report_reg.json run-2026-12-01`.

Then open Rovo chat in Jira, pick **AVA Triage** and ask *"Explain AVA-1"*.

The web trigger answers `401` without the right `x-ava-token`, `400` for anything that is not an AVA report, `413` above 2 MB, and `200 {"created":[...],"recurring":[...]}` otherwise. Re-sending the same report for the same run changes nothing.

## Tests

```bash
npm test
```

They cover the decoder, signature parity with the Python graph, input rejection, planning (create / recur / duplicate), collapsing repeated mismatches, the ADF issue body and the agent's evidence text.

## Layout

```
manifest.yml           web trigger, Rovo agent, three actions, functions, scopes
src/index.js           ingest handler and action handlers
src/core/triage.js     parsing, signatures, planning, ADF (no Forge imports)
src/core/isa.js        RV32IM mnemonic decoder
src/jira.js            Jira REST v3 calls
src/store.js           Forge KVS layout
fixtures/              real AGENT_D bug reports
scripts/               send a report from bash or PowerShell
```

## Roadmap to the Dec 22 submission

- [x] Ingest, dedup by signature, recurrence comments, Rovo agent with three actions, tests
- [ ] Jira issue panel (UI Kit) showing RTL vs ISS side by side with the context window
- [ ] Confluence page per run: verification sign-off with new, recurring and fixed bugs
- [ ] GitHub Action in AVA that posts every `bug_report.json` after a run
- [ ] Teamwork Graph: link each issue to the commit and PR that touched the failing unit
- [ ] Demo video (under 5 minutes) on a live Jira site

## License

MIT
