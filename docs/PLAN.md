# AVA Triage for Jira: build plan

Codegeist 2026 · Apps for Specialized Industries · deadline 22 Dec 2026 12:00 PT (23 Dec 01:30 IST).
Bonus entries: Best Agents (primary), Best app with Atlassian MCP. I dropped Best Marketplace app: with Confluence compatibility the app can only be listed as paid, and Confluence matters more.
Judging, equal weight: technical implementation (non-trivial, no single hardcoded path), design (complete product, not a PoC), impact, innovation, presentation.
Theme: put the right context in front of the team at the right moment. Pitch line: the moment an engineer opens a verification bug, the RTL-vs-ISS evidence is already there.

## State on 16 Dec
**Bitbucket Pipelines is now the primary CI demo; GitHub Actions stays as a second example.** Written, tested against in-memory fakes, not deployed and not run on a real pipeline:
- Optional `ci` object on the report (provider, workspace, repo_full_name, commit, branch, pr_id, pipeline_uuid, build_number), validated and limited to 2 KB in `parseReport` (`src/core/ci.js`). It rides on every queue event and is stored in the `ava` issue property (latest build), on each occurrence and on the run. It shows in the Jira description and comments, the issue panel, the AVA finding sidebar and the Confluence page (Build table with run id and commit).
- Jira enrichment: first seen, last seen, occurrence count and regression history in the panel and the sidebar; comments carry "N occurrences since run X" and earlier regressions.
- Confluence is written once per run's reports instead of once per event: `run_tests.expected_events` against `run_events` says when every event is done, and `runs.page_dirty` keeps a pure duplicate from rewriting the page. Migrations v007 to v011 (ALTER TABLE on runs, run_tests, occurrences).
- The consumer and the ingest path take their collaborators as arguments, so `test/support/world.js` runs them against fakes: unauthorized, bad schema, oversize, partial and failed runs, duplicate and concurrent posts, a crash after issue creation, one page write per run, new → recurring → fixed → regressed.
- `examples/bitbucket-pipelines.yml` (the same script is the admin page's Bitbucket snippet; a test keeps them equal) and `examples/ava-github-action.yml`. The GitHub file did not exist before; I created it from the admin snippet.
- Removed the Custom UI frame (`connect-frame`, `scripts/build-frame.js`, `src/connect/`, esbuild). The admin page now shows the URL, the token buttons and the snippets in UI Kit code blocks (no copy button: UI Kit cannot write to the clipboard).
- README setup now leads with the install link path, the build-from-source steps are folded below it, and the unchecked roadmap items are gone.

Not verified: the ALTER TABLE migrations on a real Forge SQL database; the page-once logic against real queue redelivery; the Bitbucket script on a real pipeline (jq is not installed on my machine, so I only checked `bash -n` and the YAML); the Bitbucket build status call; the install link (I do not have it, the README has a placeholder).

## Earlier state, 11 Dec
**Production (2.1.0) is installed on one-atlas-czht**, Jira and Confluence, not configured yet. The development copy was removed from that site; development stays on tanushpavan3. Setup now has a `jira:globalPage` under Apps (admins only, and every resolver checks admin rights). That site shows Ask Rovo.

**M1 is done and verified** on tanushpavan3.atlassian.net: the admin page saves project AVA, the sample run and a posted run recurred the existing issues.

Lifecycle verified on AVA-1 (10 Dec), checking the issue, its comments and the SQL rows after each step:

| Run | Report | Finding row | Jira |
|---|---|---|---|
| lc-1-fail | `bug_report_reg.json` | open, hits 3, run recurring 1 | To Do, "Seen again" comment |
| lc-2-pass | `bug_report_reg_pass.json` | fixed, `fixed_run_id` set, test passed, run fixed 1 | "Fixed in run" comment |
| (I moved the issue to Done) | | | Done |
| lc-3-fail | `bug_report_reg.json` | regressed, `regressed_run_id` set, `fixed_run_id` cleared, hits 4, run regressed 1 | reopened to To Do, "Regressed" comment |
| lc-3-fail again | same | unchanged (only the run's report count) | no new comment |

**M3 (development, app version 4).** The app is installed on Jira (required) and Confluence on tanushpavan3 under one installation id. Cross-product storage is verified: a temporary Confluence page read the KVS config and the SQL runs and findings written from Jira. The consumer now writes one sign-off page per run into the chosen space (my personal space for now); checked in the browser with run m3-nightly-2. The queue does not keep event order, so the page is rewritten after every event (the older m3-nightly page predates that fix and may be stale). **M3 is done:** the "AVA sign-off" macro shows the latest run live, or a configured run (older runs show as superseded, since each test only remembers its last run). Checked in the Confluence editor.

**Reset demo data** is on the admin page. The confirmation prompt is checked; the reset itself has not been run against real data yet.

**Admin page polish is done and checked in the browser (3.7.0):** setup checklist, a "Connect AVA" frame with copy buttons and curl / PowerShell / GitHub Actions snippets, runs linked to their issues, local times, status lozenges, and "Tests" counting distinct tests per run (new table `run_tests`). The bash and PowerShell snippets both got a 202 from dev. Deploys now need `npm run build` first (`npm run deploy` does both).

**M4 is built and deployed (4.4.0), not yet tried through Rovo or MCP.** Two new actions (`ava-signoff-status`, `ava-regressions`), the `ava-triage-playbook` skill on the agent, and `rovo:mcp` exposing all five actions. Every action now checks `asUser` that the caller can see the issue or project. All were run once against dev data from a temporary resolver and answered correctly. tanushpavan3 shows no Rovo (chat URL is a 404), and MCP needs an admin to turn on external access first.

Left for M4: try the agent where Rovo is on; enable the MCP tools in admin.atlassian.com and record a session from an MCP client.

**M2 is done and checked on AVA-1 (10 Dec).** Without any manual step only the sidebar section "AVA finding" appears (with its state lozenge). The "AVA evidence" panel appears after adding it from the issue's apps button, and on every AVA issue once an admin picks "Show for all work items". Diff table, context window, repro command and history all render; no access prompt. The dashboard gadget is skipped. Runs from before `finding_events` can show an old regression as "Seen again".

## Target architecture
```
AVA / GitHub Action ─POST report─▶ webtrigger ava-ingest   (validate, auth per install, parse, 202)
                                      └─ Queue ava-findings ─▶ consumer (timeoutSeconds 900)
                                              ├─ Forge SQL   runs, findings, occurrences, tests
                                              ├─ Jira REST   create/comment, issue property ava.sig
                                              └─ Confluence  sign-off page per run (when installed)
Jira: issue panel (RTL vs ISS + context window) · issue context · admin page · (dashboard gadget)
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
- `finding_events(sig, run_id PK, kind, at)` where kind is new / recurring / regressed / fixed.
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
- Issue context (`jira:issueContext`, since `jira:issueGlance` is deprecated): hits, last run, state.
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
- Two installs from the sharing link: Jira first, then Confluence. Check that the README steps match what the link actually shows.
- README: judge setup in under 5 minutes, screenshots.

**M7 Submission (by 21 Dec)**: demo script, video under 5 minutes (covers each bonus entered), Devpost write-up with a write-up for each bonus.

## To verify in current docs before use
Still open (later milestones): app.compatibility rules for an existing app · Confluence REST v2 create/update page as app · rovo:skill and rovo:mcp manifest fields · sharing-link distribution steps.

### Verified for M1 (4 Dec, developer.atlassian.com and the npm packages)
- **Async events limits** ([limits-async-events](https://developer.atlassian.com/platform/forge/limits-async-events/)): max 50 events per push, 200 KB combined per push, 500 events per minute. For a consumer with `timeoutSeconds` > 55 a single event is capped at 100 KB.
- **`@forge/events`** ([async-events-api](https://developer.atlassian.com/platform/forge/runtime-reference/async-events-api/)): npm is at 3.0.11. 3.0 only added TS 5 support; the API is the v2 one. `new Queue({ key }).push(event | event[])` with `{ body: object, delayInSeconds?, concurrency?: { key, limit } }`, returns `{ jobId }`. The `consumer` module takes `key`, `queue`, `function` (not `resolver` since v2). The handler is `(event, context)` with `event.body`, `jobId`, `eventId`, `retryContext`. Returning `new InvocationError({ retryAfter, retryReason: InvocationErrorCode.FUNCTION_UPSTREAM_RATE_LIMITED })` asks for a retry (max retryAfter 900 s). Delivery is at least once.
- **`timeoutSeconds`** on the function module: up to 900 s for consumers.
- **Forge SQL** ([sql](https://developer.atlassian.com/platform/forge/storage-reference/sql/), [sql-api-schema](https://developer.atlassian.com/platform/forge/storage-reference/sql-api-schema/)): needs `modules.sql: [{ key: main, engine: mysql }]`, and adding it is a major version upgrade (re-consent on the dev site too). One TiDB/MySQL database per installation. `@forge/sql` 4.x: `sql.prepare(q).bindParams(...).execute()` returns `{ rows }` (an UpdateQueryResponse for writes), `sql.executeRaw(q)`. Migrations: `migrationRunner.enqueue(name, ddl).run()` tracks applied names and is safe to re-run; 25 DDL requests per minute per install. Docs run it from an installed/upgraded trigger. No foreign keys, one statement per query, 5 s SELECT and 10 s DML timeouts, 128 MiB in development.
- **Lifecycle triggers**: `avi:forge:installed:app`, `avi:forge:upgraded:app` (upgraded fires on a major version only). I also run migrations lazily before the first query of each invocation, so a minor deploy that adds a migration needs no trigger.
- **jira:adminPage** ([jira-admin-page](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-admin-page/)): `key`, `title`, `resource`, `resolver.function`, `render: native`, `useAsConfig`, `useAsGetStarted`. UI Kit (`@forge/react` 12, React 18) has Select, Textfield, Button, SectionMessage, CodeBlock, DynamicTable, Lozenge. There is no Jira project picker component, so the project picker is a Select fed by `/rest/api/3/project/search`.
- **KVS secrets** ([storage-api-secret](https://developer.atlassian.com/platform/forge/runtime-reference/storage-api-secret/)): `kvs.setSecret/getSecret/deleteSecret` in `@forge/kvs`, scope `storage:app`. Secrets are not returned by queries.
- **Web trigger URL**: `webTrigger.getUrl(moduleKey, forceCreate?)` from `@forge/api`, stable per module, app, site, product and environment.
- **Issue properties**: `PUT /rest/api/3/issue/{key}/properties/{propertyKey}` (JSON up to 32 768 chars, `write:jira-work`), and `POST /rest/api/3/issue` accepts `properties: [{ key, value }]` so the property is set on create. JQL `issue.property[ava].sig = "…"` only works for paths indexed by a `jira:entityProperty` module (`entityType: issue`, `propertyKey`, `values: [{ path, type: string|text|number|date|user, searchAlias }]`, max 100 indexed values per app).
- **Scopes**: project search, create meta, transitions, mypermissions and JQL search are all `read:jira-work` / `write:jira-work`, already granted. The Confluence space list (`GET /wiki/api/v2/spaces`) needs `read:space:confluence`; page create/update needs `write:page:confluence` (M3).

### Verified for M2 (10 Dec, developer.atlassian.com)
- **jira:issuePanel** ([docs](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-panel/)): `title`, `icon`, `resource`, `render: native`, `resolver`, `displayConditions`. It is not shown automatically: a user adds it from the issue's button, or a Jira admin picks "Show for all work items" in the panel menu.
- **jira:issueContext** ([docs](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-context/)): `title`, `label`, `status`, `dynamicProperties.function` returning `{ status: { type: 'lozenge', value: { label, type } } }`. Replaces the deprecated `jira:issueGlance`.
- **Display conditions** ([docs](https://developer.atlassian.com/platform/forge/manifest-reference/display-conditions/entity-property-conditions/)): `entityPropertyExists: { entity: issue, propertyKey: ava }`.
- **UI Kit**: `CodeBlock` has no documented copy button and UI Kit cannot write to the clipboard, so the panel's repro command is a wrapped code block to select and copy. A `Frame` ([docs](https://developer.atlassian.com/platform/forge/ui-kit/components/frame/)) renders a Custom UI resource that can (one per module); it can `invoke` the module's resolvers and exchange `events` with the page. The admin page uses this. Bold text is `<Text weight="bold">`.
- Resolver `context.extension` is not guaranteed tamper-proof, so the panel resolver checks as the user that they can see the issue before returning evidence.

### Verified for M3 (10 Dec)
- **app.compatibility** ([docs](https://developer.atlassian.com/platform/forge/app-compatibility/)): `jira: { required: true }`, `confluence: { required: false }`. One installation id and shared storage. Install on Jira first, then `forge install -p confluence`. The required app can only be changed, or compatibility removed, when there are no installations. **Multi-app apps "can only be listed on Marketplace as paid apps; free listings are not supported."**
- **Confluence REST v2** (OpenAPI spec): `POST /wiki/api/v2/pages` (`spaceId`, `status`, `title`, `body: { representation: 'storage', value }`), `PUT /wiki/api/v2/pages/{id}` (`id`, `status`, `title`, `body`, `version.number`), `GET /wiki/api/v2/spaces/{id}/pages?title=`. Scopes `read:page:confluence`, `write:page:confluence`. Both work with `asApp` from the queue consumer.

### Verified for the macro and M4 (10 Dec)
- **macro** ([docs](https://developer.atlassian.com/platform/forge/manifest-reference/modules/macro/)): `key`, `title`, `description`, `resource`, `render: native`, `resolver`, `config: true` with `ForgeReconciler.addConfig` and `useConfig`. A config Select cannot load options from a resolver, so the run id is a text field.
- **rovo:skill** (Preview, [docs](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-skill/)): `key`, `source.dir` with a `SKILL.md` whose `name` matches the folder, `dependencies.tools` (action keys). The agent lists it under `skills`.
- **rovo:mcp** (Preview, [docs](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)): one per app, `key`, `name` (max 30), `tools` (action keys). External clients use `https://mcp.atlassian.com/forge/<appId>` with OAuth, after an admin enables the tools under Connected apps.
- **app.rovo** ([docs](https://developer.atlassian.com/platform/forge/manifest-reference/#rovo)): required with those modules from 5 Jan 2027: `tag` (max 8), `description` (max 100), `keywords` (max 50 characters together).

### Verified for the global page (11 Dec)
- `jira:globalPage` (one per app) is listed under Apps; `displayConditions: canAdministerJira: true` only hides it.
- A `jira:adminPage` with `useAsConfig` or `useAsGetStarted` is not shown in the admin sidebar ([docs](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-admin-page/)). Both sites behave that way.

### Open questions
- Bitbucket URLs: the REST docs show `bitbucket.org/<workspace>/<repo>/commits/<hash>`, `.../branch/<name>` and `.../pull-requests/<id>`. I found no documented URL for a pipeline result page, so the build number is not linked. Is there one I can cite?
- Bitbucket build status ([docs](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-commit-statuses/)): `POST /2.0/repositories/{workspace}/{repo_slug}/commit/{commit}/statuses/build` with key, state, name, description, url; the docs list the oauth2 scope `repository`. Which token type and scope is the least a repository variable needs? Untested.
- Does the default Bitbucket image have `jq`? The script checks for it and stops with a message.
- Does `migrationRunner` accept `ALTER TABLE ... ADD COLUMN` (v007, v008, v009, v011)? Docs say DDL, not tried here.
- Is Rovo available on the judging sites? one-atlas-czht has it (the AVA agent is not tried there yet); tanushpavan3 does not.
- Do the actions' `asUser` checks work when an MCP client or an automation rule calls them?
- Does a user other than me get an access prompt on first view of the panel (the `asUser` check)? I got none as the installing admin.
- Is there a way to show the issue panel without the admin's "Show for all work items" step? I found none.
- Is a queue `concurrency.key` scoped per installation? I assume yes (the queue itself is). I use one key with limit 1 so findings are processed one at a time, which makes the dedup read-then-write safe.
- The Confluence space picker only returns spaces once the app is also installed on Confluence (M3, `app.compatibility`). Until then the admin page says Confluence is not connected.
- Does the Forge bundler accept JSON imports for the sample fixtures? (Answered during M1, see State.)
