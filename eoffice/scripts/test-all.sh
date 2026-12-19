#!/usr/bin/env bash
# Runs every e-Office test: Go, Java, Python and the TypeScript gateway.
# Tools can be pointed at portable installs with GO=, JAVAC=, JAVA=, PYTHON=.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GO="${GO:-go}"; JAVAC="${JAVAC:-javac}"; JAVA="${JAVA:-java}"; PYTHON="${PYTHON:-python3}"

step() { printf '\n== %s\n' "$1"; }

step "Go procurement service"
(cd "$ROOT/procurement-go" && "$GO" vet ./... && "$GO" test ./...)

step "Java ledger service"
BUILD="$(mktemp -d)"
trap 'rm -rf "$BUILD"' EXIT
(cd "$ROOT/ledger-java" && "$JAVAC" -Xlint:all -d "$BUILD" $(find src -name '*.java') && "$JAVA" -cp "$BUILD" org.saplaya.eoffice.ledger.LedgerTest "$ROOT/contracts/fixtures")

step "Python intake service"
(cd "$ROOT/intake-py" && "$PYTHON" -m unittest -q test_intake)

step "TypeScript gateway"
(cd "$ROOT/../backend" && npx tsx --test test/eoffice.test.ts)

printf '\nAll e-Office tests passed.\n'
