# Privacy policy

Last updated: 10 December 2026

I wrote AVA Triage, a Forge app that turns AVA verification reports into Jira issues and Confluence sign-off pages. This page says what it stores, where, and what it can access.

## Where your data lives

Everything the app stores is kept in Forge storage, hosted by Atlassian for your installation on your own Atlassian site:

- **Key-value storage:** the settings from the admin page (the chosen Jira project and issue type, the Confluence space) and, for the ingest token, when it was created and its last four characters.
- **Forge secret storage:** the ingest token itself.
- **Forge SQL:** runs, tests and findings, including the evidence from the reports you send: register and memory values, program counters, instructions, commit log excerpts, log file names and reproduce commands.

The app also writes Jira issues, comments and issue properties, and Confluence pages. Those are normal content on your site, under your site's permissions.

## Personal data

The app does not collect or store user account IDs, email addresses or people's names. When someone uses the admin page, the issue panel or an agent tool, it asks Jira whether that person has access, and does not save who asked.

Two things can still carry personal data into storage:

- If you choose a **personal Confluence space** for sign-off pages, the app saves that space's ID, key and name, which can identify its owner. Choose a team space to avoid this.
- Report contents are stored as you send them. If your commands, file names or log text contain a name or an email address, it is stored too.

## What leaves your site

The app sends nothing to any external server. It has no server of mine behind it, and it declares no external network access in its manifest. There is no analytics and no tracking.

Reports come in to the app's Forge web trigger, from wherever you run AVA, and are accepted only with your ingest token.

If you use the app's tools through Rovo, or an admin enables them for an external MCP client, the answers go to whoever asked, through that product or client. Its own privacy terms apply there. External MCP access is off until an admin turns it on.

## What the app can access

It reads and writes only what your site grants through these manifest scopes:

| Scope | Why |
|---|---|
| `read:jira-work` | find projects and existing AVA issues, check a person's access |
| `write:jira-work` | create, comment on and reopen AVA issues |
| `storage:app` | the app's own Forge storage |
| `read:space:confluence` | list spaces on the admin page |
| `read:page:confluence` | find a run's sign-off page |
| `write:page:confluence` | create and update sign-off pages |

The Confluence scopes are only used if you also install the app on Confluence.

## Logs

The app writes operational logs through Forge: run IDs, issue keys, page IDs and error messages. As the developer I can see these in Atlassian's developer tools, depending on your site's log sharing settings. I use them only to fix problems.

## Keeping and deleting data

Data stays until you remove it. **Reset demo data** on the admin page deletes all stored runs, tests and findings; settings and the token stay. Jira issues and Confluence pages are yours to keep or delete. When you uninstall the app, Atlassian handles its Forge storage under its own retention rules.

## Questions

Open an issue at <https://github.com/HUNT-001/ava-triage-forge/issues>. Issues are public, so please leave out anything confidential. If this policy changes, the change will show in this file's history.
