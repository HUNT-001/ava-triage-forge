# AVA Triage for Jira: build plan

Codegeist 2026 · Apps for Specialized Industries · deadline 22 Dec 2026 12:00 PT (23 Dec 01:30 IST).
Bonus entries: Best Agents (primary), Best app with Atlassian MCP, Best Marketplace published app.
Judging, equal weight: technical implementation (non-trivial, no single hardcoded path), design (complete product, not a PoC), impact, innovation, presentation.
Theme: put the right context in front of the team at the right moment. Pitch line: the moment an engineer opens a verification bug, the RTL-vs-ISS evidence is already there.

## State on 4 Dec
Deployed to development on tanushpavan3.atlassian.net. The web trigger works: dedup creates AVA-1..3, and a recurrence becomes a comment. Config still lives in Forge variables (JIRA_PROJECT_KEY, AVA_INGEST_TOKEN), which judges cannot set. That is the first thing to replace.

## Target architecture
```
AVA / GitHub Action ─POST report─▶ webtrigger ava-ingest   (validate, auth per install, parse, 202)
                                      └─ Queue ava-findings ─▶ consumer (timeoutSeconds 900)
                                              ├─ Forge SQL   runs, findings, occurrences, tests
                                              ├─ Jira REST   create/comment, issue property ava.sig
                                              └─ Confluence  sign-off page per run (when installed)
Jira: issue panel (RTL vs ISS + context window) · issue glance · admin page · (dashboard gadget)
Confluence: macro "AVA sign-off" (live run status)
Rovo: agent AVA Triage · actions · rovo:skill · rovo:mcp exposes the same actions as tools
```

## Platform limits and how I deal with them
| Limit | Handling |
|---|---|
| Web trigger and action runtime 55 s | The web trigger only validates, parses and enqueues. A queue consumer (timeoutSeconds 900) does the Jira and Confluence work. |
| Jira 429 rate limits | Retry with backoff in the consumer. Each finding is idempotent per (run, sig). |
| Forge variables are per environment, not per install | Per-install config in KVS via the Jira admin page. The ingest token is a KVS secret (`kvs.setSecret`). The URL comes from `webTrigger.getUrl`. |
| KVS has no relational queries, 100-item pages | Forge SQL for runs, findings, occurrences and tests. KVS only for config and secrets. |
| Async event payload size (check the exact limit) | Push one compact event per finding. Trim context windows to what the panel shows. |
| Storage is per installation | `app.compatibility`: jira required, confluence optional (one installation id, shared storage). |
| Rovo may be off on a judge's site | Panel, glance, admin and Confluence all work without Rovo. |
| A major version bump needs admin re-consent | Settle scopes and modules before the production deploy and the sharing link. |

## Data model (Forge SQL)
- `runs(run_id PK, received_at, status, reports, new_count, recurring_count, fixed_count, confluence_page_id)`
- `tests(test_key PK, last_run_id, last_passed, last_seen_at)`. test_key = sha256(reprocmd + rtl_log basename), so a report = one test.
- `findings(sig PK, issue_key, type, field, mnemonic, first_run_id, last_run_id, hits, state)` where state is open / fixed / regressed.
- `occurrences(id PK, sig, run_id, test_key, step, pc, instr, disasm, rtl_value, iss_value, rtl_entry_json, iss_entry_json, context_json, repro)`
- Signature stays sha256("type|field|mnemonic")[:12], shared with ava-relate-graph.

Fixed = a finding whose test_key gets a report with `passed: true` (or without that sig) in a later run. Shown as "fixed in run X". If the test did not run, the finding stays open ("not seen" is not the same as fixed). If it is seen again after being fixed, it becomes regressed: reopen and comment.

## Milestones
**M1 Foundation (by 7 Dec)**
- Admin page (jira:adminPage, UI Kit): project picker, issue-type check (Bug, else Task), Confluence space picker, token generate/rotate (shown once), web trigger URL, "Load sample run" (real fixtures through the real pipeline).
- Ingest: per-install token check, accept `passed: true` reports, 202 with a run id, queue consumer, 429 retry.
- Forge SQL schema with migrations. Move findings and runs out of KVS.
- Issue property `ava` = {sig, type, field, mnemonic} on every issue. JQL dedup on it, label as fallback.
- Remove the Forge variables dependency (keep a dev-only override if useful).
- Tests: core logic plus consumer planning (new / recurring / fixed / regressed).

**M2 Jira UX (by 9 Dec)**
- Issue panel: RTL vs ISS table with the differing field highlighted, context window (steps around the divergence), decoded instruction, repro command with copy, occurrence history across runs.
- Issue glance: hits, last run, state.
- Optional: dashboard gadget with open, fixed and regressed counts per run.

**M3 Confluence sign-off (by 12 Dec)**
- compatibility jira required + confluence optional. Install on both on the dev site.
- The consumer writes or updates one page per run: summary, new, recurring, fixed and regressed tables with Jira links, and a sign-off verdict (no open blockers and every test ran).
- Macro `AVA sign-off` showing live status for a chosen run (or the latest).

**M4 Rovo + MCP (by 14 Dec)**
- Agent reads the issue context. Actions stay GET (automation agents will not call CREATE/UPDATE/DELETE/TRIGGER).
- New actions: `ava-signoff-status`, `ava-regressions`.
- `rovo:skill` packaging the triage playbook so other agents can use it.
- `rovo:mcp` exposing get-ava-bug, find-similar-ava-bugs, ava-run-summary and ava-signoff-status. Document a test with an MCP client.

**M5 AVA integration (by 15 Dec)**
- `examples/ava-github-action.yml`: after a run, post every bug_report.json with the run id. The token comes from repo secrets. Fails the job if the post fails.
- README section for AVA. I add the workflow to AVA myself.

**M6 Ship (by 18 Dec)**
- Production deploy, distribution sharing link, a clean install on a second fresh site following only the README (this is what judges do).
- Marketplace: submit a free listing and keep the review ticket link.
- README: judge setup in under 5 minutes, screenshots.

**M7 Submission (by 21 Dec)**: demo script, video under 5 minutes (covers each bonus entered), Devpost write-up with a write-up for each bonus.

## To verify in current docs before use
Async event payload limit · `@forge/events` Queue API version · `@forge/sql` migration API · jira:adminPage / jira:issuePanel / jira:issueGlance UI Kit props · Jira issue property endpoint and JQL `issue.property[...]` · app.compatibility rules for an existing app · Confluence REST v2 create/update page as app and required scopes · rovo:skill and rovo:mcp manifest fields · sharing-link distribution steps.
