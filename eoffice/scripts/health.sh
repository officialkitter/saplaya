#!/usr/bin/env bash
# Checks each e-Office service. Usage: health.sh [procurement_url] [intake_url] [ledger_url]
set -uo pipefail
P="${1:-${EOFFICE_PROCUREMENT_URL:-http://localhost:8081}}"
I="${2:-${EOFFICE_INTAKE_URL:-http://localhost:8082}}"
L="${3:-${EOFFICE_LEDGER_URL:-http://localhost:8083}}"
status=0
for pair in "procurement|$P" "intake|$I" "ledger|$L"; do
  name="${pair%%|*}"; url="${pair#*|}"
  if body="$(curl -fsS --max-time 5 "$url/health")"; then
    printf '%-12s ok    %s\n' "$name" "$body"
  else
    printf '%-12s DOWN  %s (the gateway will do this work itself)\n' "$name" "$url"
    status=1
  fi
done
exit $status
