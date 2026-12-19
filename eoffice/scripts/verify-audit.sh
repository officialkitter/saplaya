#!/usr/bin/env bash
# Verifies an exported audit trail with the Java ledger service.
# Export from Supabase:  select id, body, prev_hash, hash from audit_trails order by id
# saved as a JSON array, then: verify-audit.sh audit.json [ledger_url]
set -euo pipefail
FILE="${1:?usage: verify-audit.sh audit.json [ledger_url]}"
URL="${2:-${EOFFICE_LEDGER_URL:-http://localhost:8083}}"
printf '{"entries":%s}' "$(cat "$FILE")" | curl -fsS --max-time 30 -H 'content-type: application/json' \
  ${EOFFICE_SERVICE_KEY:+-H "x-eoffice-key: $EOFFICE_SERVICE_KEY"} --data-binary @- "$URL/verify"
echo
