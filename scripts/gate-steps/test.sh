#!/usr/bin/env bash
# Starts PostgreSQL, then runs every package's tests with coverage; writes lines/branches/functions per package
# to the gate summary and to logs/gate/coverage-summary.txt.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh
LOG_DIR="${GATE_LOG_DIR:-logs/gate}"

rm -f packages/*/coverage/coverage-summary.json apps/*/coverage/coverage-summary.json  # never report stale numbers
./scripts/dev.sh up postgres >/dev/null  # server integration tests need it (ADR-017 item 9)
status=0
pnpm run test || status=$?

summary=""
for file in packages/*/coverage/coverage-summary.json apps/*/coverage/coverage-summary.json; do
  [[ -f "$file" ]] || continue
  name="$(basename "$(dirname "$(dirname "$file")")")"
  summary+="$(jq -r --arg name "$name" \
    '.total | "\($name) \(.lines.pct)/\(.branches.pct)/\(.functions.pct)"' "$file")  "
done
echo "$summary" | tee "$LOG_DIR/coverage-summary.txt" >"$LOG_DIR/test.summary"
exit "$status"
