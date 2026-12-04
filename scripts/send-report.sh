#!/usr/bin/env bash
# Send one AVA bug_report.json to the app's web trigger.
#   AVA_TRIAGE_URL=<url from `forge webtrigger`> AVA_INGEST_TOKEN=<token> \
#     scripts/send-report.sh path/to/bug_report.json run-2026-12-03
set -euo pipefail
report="${1:?usage: send-report.sh <bug_report.json> <run-id>}"
run="${2:?usage: send-report.sh <bug_report.json> <run-id>}"
: "${AVA_TRIAGE_URL:?set AVA_TRIAGE_URL}" "${AVA_INGEST_TOKEN:?set AVA_INGEST_TOKEN}"
curl --fail-with-body -sS -X POST "${AVA_TRIAGE_URL}?run=${run}" \
  -H "Content-Type: application/json" -H "x-ava-token: ${AVA_INGEST_TOKEN}" \
  --data-binary "@${report}"
echo
