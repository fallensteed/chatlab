#!/usr/bin/env bash
# Asserts the rendered Helm chart meets the Phase 7 deployment rules (P7-C3).
# Usage: chart.test.sh [rendered.yaml]. Without an argument it renders the chart itself.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh
source scripts/helm.sh

fail() { echo "FAIL: $1" >&2; exit 1; }

chart_tools_ready || exit 1
rendered="${1:-}"
if [[ -z "$rendered" ]]; then
  rendered="$(mktemp "$TMPDIR/chart-render.XXXXXX")"
  trap 'rm -f "$rendered"' EXIT
  chart_render >"$rendered" || fail "chart must render with the CI values"
fi

deployment="$(awk '/^kind: Deployment/{on=1} /^---/{if(on){exit}} on' "$rendered")"
[[ -n "$deployment" ]] || fail "rendered output has a Deployment"

grep -qE '^  replicas: 2$' <<<"$deployment" || fail "Deployment has 2 replicas"
grep -A3 'livenessProbe:' <<<"$deployment" | grep -q 'path: /healthz' || fail "liveness probes /healthz"
grep -A3 'readinessProbe:' <<<"$deployment" | grep -q 'path: /readyz' || fail "readiness probes /readyz"
grep -qE 'containerPort: 13000' <<<"$deployment" || fail "container listens on 13000"

containers="$(grep -cE '^          image: ' <<<"$deployment")"
[[ "$(grep -c 'readOnlyRootFilesystem: true' <<<"$deployment")" -eq "$containers" ]] || fail "every container is read-only"
[[ "$(grep -c 'allowPrivilegeEscalation: false' <<<"$deployment")" -eq "$containers" ]] || fail "no privilege escalation"
[[ "$(grep -c -- '- ALL' <<<"$deployment")" -eq "$containers" ]] || fail "every container drops ALL capabilities"
grep -q 'runAsNonRoot: true' <<<"$deployment" || fail "pod runs as non-root"
grep -q 'runAsUser: 65532' <<<"$deployment" || fail "pod runs as 65532"
grep -q 'type: RuntimeDefault' <<<"$deployment" || fail "seccomp RuntimeDefault"
grep -q 'automountServiceAccountToken: false' <<<"$deployment" || fail "no service account token"
grep -A1 'name: MIGRATE_ON_START' <<<"$deployment" | grep -q 'value: "false"' || fail "MIGRATE_ON_START is false"
grep -q 'DATABASE_MIGRATION_URL' <<<"$deployment" && fail "Deployment never sees the migration URL"

if err="$(chart_helm template chatlab "$CHART_DIR" --set publicOrigin= --values "$CI_VALUES" 2>&1 >/dev/null)"; then
  fail "rendering without publicOrigin must fail"
fi
grep -q 'publicOrigin' <<<"$err" || fail "schema error names publicOrigin"

echo "chart.test.sh: all assertions passed"
