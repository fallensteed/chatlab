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
  generated="$rendered"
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

# Prints the rendered document of the given kind from a rendered multi-document file.
manifest_of_kind() {
  awk -v kind="$2" 'BEGIN{RS="\n---\n"} $0 ~ ("(^|\n)kind: " kind "(\n|$)") {print; exit}' "$1"
}

ingress="$(manifest_of_kind "$rendered" Ingress)"
[[ -n "$ingress" ]] || fail "rendered output has an Ingress"
grep -q 'ingressClassName: nginx' <<<"$ingress" || fail "Ingress uses the configured class"
grep -q 'host: chat.example.test' <<<"$ingress" || fail "Ingress carries the configured host"
grep -q 'secretName: chatlab-tls' <<<"$ingress" || fail "Ingress carries the TLS secret"
grep -q 'nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"' <<<"$ingress" || fail "Ingress keeps WebSockets open for reads"
grep -q 'nginx.ingress.kubernetes.io/proxy-send-timeout: "3600"' <<<"$ingress" || fail "Ingress keeps WebSockets open for sends"

pdb="$(manifest_of_kind "$rendered" PodDisruptionBudget)"
grep -q 'apiVersion: policy/v1' <<<"$pdb" || fail "PDB is policy/v1"
grep -q 'minAvailable: 1' <<<"$pdb" || fail "PDB minAvailable is 1"

policy="$(manifest_of_kind "$rendered" NetworkPolicy)"
[[ -n "$policy" ]] || fail "rendered output has a NetworkPolicy"
[[ "$(grep -c 'port: 13000' <<<"$policy")" -eq 1 ]] || fail "NetworkPolicy ingress allows only port 13000"
grep -q 'kubernetes.io/metadata.name: ingress-nginx' <<<"$policy" || fail "NetworkPolicy ingress names the controller namespace"
grep -q 'port: 53' <<<"$policy" || fail "NetworkPolicy egress allows DNS"
for cidr in 10.0.1.5/32 10.0.2.0/24 10.0.3.9/32; do
  grep -q "cidr: $cidr" <<<"$policy" || fail "NetworkPolicy egress lists $cidr"
done

job="$(manifest_of_kind "$rendered" Job)"
[[ -n "$job" ]] || fail "rendered output has a migration Job"
grep -q 'helm.sh/hook: pre-install,pre-upgrade' <<<"$job" || fail "Job is a pre-install,pre-upgrade hook"
grep -q 'helm.sh/hook-delete-policy: before-hook-creation' <<<"$job" || fail "Job deletes the previous hook run"
grep -q 'dist/migrate.mjs' <<<"$job" || fail "Job runs the migrate entry"
grep -q 'backoffLimit: 2' <<<"$job" || fail "Job backoffLimit comes from values"
grep -q 'readOnlyRootFilesystem: true' <<<"$job" || fail "Job container is read-only"
[[ "$(grep -c 'chatlab-migration' "$rendered")" -eq "$(grep -c 'chatlab-migration' <<<"$job")" ]] || fail "only the Job names the migration secret"
grep -q 'chatlab-migration' <<<"$job" || fail "Job receives the migration secret"

autoscaled="$(mktemp "$TMPDIR/chart-render.XXXXXX")"
trap 'rm -f "$autoscaled" "${generated:-}"' EXIT
chart_render --set autoscaling.enabled=true >"$autoscaled" || fail "chart must render with autoscaling"
scaled_deployment="$(manifest_of_kind "$autoscaled" Deployment)"
grep -q 'replicas:' <<<"$scaled_deployment" && fail "autoscaled Deployment omits replicas"
hpa="$(manifest_of_kind "$autoscaled" HorizontalPodAutoscaler)"
grep -q 'apiVersion: autoscaling/v2' <<<"$hpa" || fail "HPA is autoscaling/v2"
grep -q 'minReplicas: 2' <<<"$hpa" || fail "HPA min is 2"
grep -q 'maxReplicas: 6' <<<"$hpa" || fail "HPA max comes from values"
grep -q 'averageUtilization: 70' <<<"$hpa" || fail "HPA CPU target comes from values"

echo "chart.test.sh: all assertions passed"
