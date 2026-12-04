# Working rules for this repo
- Plan and milestones: docs/PLAN.md. Work milestone by milestone and keep the "State" section current.
- Node 24.22+, ESM, Forge CLI 16. Pure logic stays in src/core with node tests.
- Check current Forge docs (developer.atlassian.com) before using any module or API you have not verified. List open questions in docs/PLAN.md.
- After every change: `npm test` and `forge lint`. Deploy with `forge deploy -e development`, and use `forge logs -e development` to debug.
- Never put secrets in files or commits. Tokens live in KVS secrets.
- Commits and docs are written as me (the maintainer), first person, with no AI or Claude attribution anywhere: no Co-Authored-By, no "generated with", no session links.
- Signature formula sha256("type|field|mnemonic")[:12] must not change.
- Do not modify the AVA repo (github.com/HUNT-001/ai-chip-design-platform).
- Report each step in 5 to 8 lines.
