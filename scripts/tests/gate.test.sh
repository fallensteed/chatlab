#!/usr/bin/env bash
# Checks the summary lines and exit code of scripts/gate.sh (P0-5) using fake steps.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

fail() { echo "FAIL: $1" >&2; exit 1; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export GATE_LOG_DIR="$work/logs"

# Builds fake steps in $work/steps; steps named in $1 (space separated) fail.
make_steps() {
  rm -rf "$work/steps"; mkdir -p "$work/steps"
  for step in format lint typecheck test secrets audit licences sonar trivy-fs image-build trivy-image helm-lint manifests; do
    printf '#!/usr/bin/env bash\necho "output of %s"\n' "$step" >"$work/steps/$step.sh"
    chmod +x "$work/steps/$step.sh"
  done
  for step in $1; do
    printf '#!/usr/bin/env bash\nseq 1 40\nexit 1\n' >"$work/steps/$step.sh"
  done
}
run_gate() { GATE_STEPS_DIR="$work/steps" ./scripts/gate.sh "$@"; }

make_steps ""
out="$(run_gate)"; code=$?
[[ $code -eq 0 ]] || fail "all passing must exit 0"
[[ "$(tail -n 1 <<<"$out")" == "GATE PASS" ]] || fail "last line must be GATE PASS"
[[ "$(grep -c '^PASS ' <<<"$out")" -eq 7 ]] || fail "fast gate runs 7 steps"
grep -q 'sonar' <<<"$out" && fail "fast gate must not run sonar"
[[ -s "$GATE_LOG_DIR/lint.log" ]] || fail "step log written"

out="$(run_gate --full)"
[[ "$(grep -c '^PASS ' <<<"$out")" -eq 13 ]] || fail "--full adds sonar, trivy-fs, image-build, trivy-image, helm-lint and manifests"
[[ "$(grep -o "^PASS [a-z-]*" <<<"$out" | tail -n 6 | tr "\n" " ")" == "PASS sonar PASS trivy-fs PASS image-build PASS trivy-image PASS helm-lint PASS manifests " ]] || fail "--full order ends sonar, trivy-fs, image-build, trivy-image, helm-lint, manifests"

make_steps "lint sonar"
out="$(run_gate --full)"; code=$?
[[ $code -ne 0 ]] || fail "a failing step must exit non-zero"
[[ "$(tail -n 1 <<<"$out")" == "GATE FAIL (lint, sonar)" ]] || fail "final line names failed steps"
grep -q '^FAIL lint' <<<"$out" || fail "FAIL line for lint"
grep -q '^PASS licences' <<<"$out" || fail "later steps still run after a failure"
[[ "$(grep -c '^[0-9]*$' <<<"$out")" -eq 60 ]] || fail "failure output limited to 30 lines per step"

make_steps ""; rm "$work/steps/audit.sh"
out="$(run_gate)"; code=$?
[[ $code -ne 0 && "$out" == *"FAIL audit"* ]] || fail "a missing step script is a FAIL, not a skip"

echo "gate.sh checks passed"
