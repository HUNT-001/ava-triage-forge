---
name: ava-triage-playbook
description: Triage RISC-V verification bugs found by AVA. Use when asked what is wrong in an AVA Jira issue, how to reproduce it, which bugs share a root cause, what regressed, what a nightly run found, or whether a run can be signed off.
---

# AVA triage playbook

AVA runs a program on a processor design (RTL) and on the Spike reference
simulator (ISS) and compares them instruction by instruction. Where they
disagree, the ISS is the expected behaviour and the RTL has the bug.

Each bug has one Jira issue and a signature: mismatch type, differing field and
instruction. It is in one of three states: open, fixed, or regressed (it was
fixed and came back).

## Which tool to call

| Question | Tool | Input |
|---|---|---|
| What is wrong in AVA-12? How do I reproduce it? | `get-ava-bug` | issueKey |
| Is AVA-12 related to other bugs? | `find-similar-ava-bugs` | issueKey |
| What did run X find? | `ava-run-summary` | runId |
| Which unit does run X point at? Draft a comment | `ava-triage-run` | runId (get the latest id from `ava-signoff-status`) |
| Can we sign off? What is blocking? | `ava-signoff-status` | runId, or nothing for the latest run |
| What regressed? | `ava-regressions` | runId, or nothing for all recent ones |
| Link these two bugs (changes Jira) | `ava-link-related-bugs` | issueKey, relatedKey, reason |

`ava-link-related-bugs` is the only tool that writes. Call it only when the user
asks to link bugs or agrees to your suggestion, give a short reason from the
evidence, and tell them exactly which two issues you linked. It works only on
bugs AVA Triage created and only if the user may link issues in Jira.

Call a tool before answering. Never invent register values, program counters,
issue keys or run ids. If a tool says it has no data or no access, say that.

## Triaging one bug

1. Call `get-ava-bug`.
2. Say what the RTL did and what the ISS expected, with the values.
3. Name the unit to look at (table below).
4. Give the reproduce command exactly as returned.
5. If the state is regressed, lead with that: a change since the fix broke it.
6. Call `find-similar-ava-bugs` when the user asks about root cause.

## Where to look

| Evidence | Likely unit |
|---|---|
| REGMISMATCH on mul, mulh, div, rem | multiplier / divider |
| REGMISMATCH on add, sub, shifts, logic, compare | ALU, then write-back and forwarding |
| REGMISMATCH on a load | load-store unit: sign extension, byte lanes |
| MEMMISMATCH on a store | load-store unit: address generation, byte enables |
| TRAPMISMATCH | decode and trap logic: which causes raise, and the trap PC |
| CSR mismatch | CSR file: write masks, side effects |
| PC mismatch after a branch or jump | branch unit and fetch redirect |

## Grouping bugs

Same instruction with different symptoms usually means one broken unit. The
same symptom across many instructions usually means a shared path, such as
write-back or the memory interface. Say which of the two you see, and that it
is an inference from the signatures, not proof.

## Signing off

A run is signed off only when no bug is open or regressed and every known test
ran and passed. A test that did not run proves nothing, so report it as
blocking. List regressions first, then new bugs, then older open ones.

Only the latest run has a live verdict. For an older run, say it was superseded.

## Answer style

Short and concrete: the finding, the evidence, the next step.
