# Send one AVA bug_report.json to the app's web trigger.
#   $env:AVA_TRIAGE_URL = "<url from forge webtrigger>"; $env:AVA_INGEST_TOKEN = "<token>"
#   .\scripts\send-report.ps1 fixtures\bug_report_reg.json run-2026-12-03
param(
  [Parameter(Mandatory = $true)][string]$Report,
  [Parameter(Mandatory = $true)][string]$Run
)
$ErrorActionPreference = "Stop"
if (-not $env:AVA_TRIAGE_URL -or -not $env:AVA_INGEST_TOKEN) { throw "Set AVA_TRIAGE_URL and AVA_INGEST_TOKEN" }
$body = [System.IO.File]::ReadAllText((Resolve-Path $Report))
Invoke-RestMethod -Method Post -Uri "$($env:AVA_TRIAGE_URL)?run=$Run" `
  -Headers @{ "x-ava-token" = $env:AVA_INGEST_TOKEN } -ContentType "application/json" -Body $body |
  ConvertTo-Json -Compress
