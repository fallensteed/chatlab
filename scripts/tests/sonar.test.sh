#!/usr/bin/env bash
# Acceptance checks for scripts/sonar.sh (P0-6). Needs the chatlab podman store and a few GB of RAM.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh

fail() { echo "FAIL: $1" >&2; exit 1; }
api() { printf 'user = "%s:"\n' "$(grep '^SONAR_TOKEN=' .env.local | cut -d= -f2-)" | curl -sS -K - "http://127.0.0.1:19000/api/$1"; }

./scripts/sonar.sh up >/dev/null
./scripts/sonar.sh up >/dev/null || fail "second up must be harmless"

ss -ltn | grep -q '127.0.0.1:19000' || fail "sonarqube not bound to 127.0.0.1:19000"
[[ "$(stat -c %a .env.local)" == "600" ]] || fail ".env.local mode"
grep -q '^SONAR_ADMIN_PASSWORD=' .env.local || fail "admin password not stored"

api "projects/search?projects=chatlab" | jq -e '.components | length == 1' >/dev/null || fail "project missing"
conditions="$(api "qualitygates/show?name=chatlab" | jq -r '.conditions[] | "\(.metric) \(.op) \(.error)"' | sort)"
for expected in "coverage LT 95" "duplicated_lines_density GT 3" "reliability_rating GT 1" \
  "security_rating GT 1" "sqale_rating GT 1" "security_hotspots_reviewed LT 100"; do
  grep -qx "$expected" <<<"$conditions" || fail "gate condition missing: $expected"
done
api "qualitygates/get_by_project?project=chatlab" | jq -e '.qualityGate.name == "chatlab"' >/dev/null \
  || fail "chatlab gate not selected for the project"

output="$(./scripts/sonar.sh report || true)"
grep -q '^[0-9]* open hotspots$' <<<"$output" || fail "report lacks the open hotspot count"
grep -q '^[0-9]* open issues$' <<<"$output" || fail "report lacks the open issue count"
lines="$(wc -l <<<"$output")"
(( lines <= 30 )) || fail "report prints more than 30 lines"
echo "sonar.sh checks passed"
