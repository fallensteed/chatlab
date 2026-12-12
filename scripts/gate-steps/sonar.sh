#!/usr/bin/env bash
# Gate step: scan with SonarQube and require a green quality gate (scripts/sonar.sh).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
LOG_DIR="${GATE_LOG_DIR:-logs/gate}"

./scripts/sonar.sh up
status=0
./scripts/sonar.sh scan >"$LOG_DIR/sonar.scan.out" 2>&1 || status=$?
grep -E '^(gate=|condition |[0-9]+ open issues)' "$LOG_DIR/sonar.scan.out" \
  | paste -sd' ' - | cut -c1-200 > "$LOG_DIR/sonar.summary" || true
cat "$LOG_DIR/sonar.scan.out"
exit "$status"
