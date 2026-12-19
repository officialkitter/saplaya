#!/usr/bin/env bash
# Starts the three e-Office services on this computer and prints the gateway settings to use.
# Stop them with Ctrl+C. Needs ANTHROPIC_API_KEY in the environment for photo/text intake.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GO="${GO:-go}"; JAVAC="${JAVAC:-javac}"; JAVA="${JAVA:-java}"; PYTHON="${PYTHON:-python3}"
export EOFFICE_SERVICE_KEY="${EOFFICE_SERVICE_KEY:-$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')}"

BUILD="$(mktemp -d)"
pids=()
cleanup() { for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done; rm -rf "$BUILD"; }
trap cleanup EXIT INT TERM

(cd "$ROOT/procurement-go" && PORT=8081 "$GO" run .) & pids+=($!)
(cd "$ROOT/intake-py" && PORT=8082 "$PYTHON" app.py) & pids+=($!)
(cd "$ROOT/ledger-java" && "$JAVAC" -d "$BUILD" $(find src/main -name '*.java') && PORT=8083 "$JAVA" -cp "$BUILD" org.saplaya.eoffice.ledger.Main) & pids+=($!)

cat <<INFO
Add these to the gateway environment (backend), then start it:
  EOFFICE_PROCUREMENT_URL=http://localhost:8081
  EOFFICE_INTAKE_URL=http://localhost:8082
  EOFFICE_LEDGER_URL=http://localhost:8083
  EOFFICE_SERVICE_KEY=(the key in this shell's environment)
INFO
wait
