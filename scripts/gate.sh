#!/usr/bin/env bash
# Quality gate (see .claude/skills/quality-gate/SKILL.md).
#   ./scripts/gate.sh          fast gate
#   ./scripts/gate.sh --full   fast gate plus sonar and trivy-fs
# Each step writes logs/gate/<step>.log; stdout is one line per step then GATE PASS/FAIL.
# Steps are scripts/gate-steps/<step>.sh. Exit 0 means pass; a step that cannot run fails.
# GATE_STEPS_DIR and GATE_LOG_DIR may be overridden (used by scripts/tests/gate.test.sh).
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
source scripts/env.sh

STEPS_DIR="${GATE_STEPS_DIR:-$ROOT/scripts/gate-steps}"
export GATE_LOG_DIR="${GATE_LOG_DIR:-$ROOT/logs/gate}"
FAST_STEPS=(format lint typecheck test secrets audit licences)
FULL_STEPS=(sonar trivy-fs image-build trivy-image helm-lint manifests)
MAX_FAILURE_LINES=30

steps=("${FAST_STEPS[@]}")
case "${1:-}" in
  "") ;;
  --full) steps+=("${FULL_STEPS[@]}") ;;
  *) echo "usage: gate.sh [--full]" >&2; exit 2 ;;
esac

mkdir -p "$GATE_LOG_DIR"
failed=()

# Runs one step; prints its PASS/FAIL line and, on failure, up to 30 lines of its log.
run_step() {
  local step="$1" log="$GATE_LOG_DIR/$1.log" script="$STEPS_DIR/$1.sh" status=0
  if [[ -x "$script" ]]; then
    "$script" >"$log" 2>&1 || status=$?
  else
    echo "step script missing or not executable: $script" >"$log"
    status=127
  fi
  local summary=""
  [[ -f "$GATE_LOG_DIR/$step.summary" ]] && summary="$(head -n 1 "$GATE_LOG_DIR/$step.summary")"
  if (( status == 0 )); then
    printf 'PASS %-10s %s\n' "$step" "$summary"
  else
    printf 'FAIL %-10s %s\n' "$step" "$summary"
    tail -n "$MAX_FAILURE_LINES" "$log"
    failed+=("$step")
  fi
}

rm -f "$GATE_LOG_DIR"/*.summary
for step in "${steps[@]}"; do run_step "$step"; done

if (( ${#failed[@]} == 0 )); then
  echo "GATE PASS"
else
  echo "GATE FAIL ($(IFS=,; echo "${failed[*]}" | sed 's/,/, /g'))"
  exit 1
fi
