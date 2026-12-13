#!/usr/bin/env bash
# SonarQube Community Build in the chatlab-only podman store (ADR-007, ADR-008, ADR-012).
# Usage: ./scripts/sonar.sh up|down|scan|report
#   up      start the server; on first start set the admin password, create a token,
#           the project and the quality gate (secrets go to .env.local)
#   down    stop the server (data volumes are kept)
#   scan    run the scanner on the repository and wait for the quality gate
#   report  print the gate status, failed conditions and open issues (30 lines at most)
# Exit status of scan and report: 0 gate passed, 1 gate failed or the scan could not run.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

readonly NETWORK=chatlab
readonly SUBNET=10.89.250.0/24
readonly NAME=chatlab-sonarqube
readonly SONAR_IMAGE=docker.io/library/sonarqube@sha256:3716d75ab09e213b7147a5cf672e6a47e754aa9d10bcd4f30c6a6af24c1687ac
readonly SCANNER_IMAGE=docker.io/sonarsource/sonar-scanner-cli@sha256:8bb84373f00346f9a579adb7ccb2999f8cd050ab7167fa9ae08a16069de03c84
readonly PORT=19000
readonly URL="http://127.0.0.1:$PORT"
readonly INTERNAL_URL="http://$NAME:9000"
readonly PROJECT_KEY=chatlab
readonly GATE_NAME=chatlab
readonly TOKEN_NAME=chatlab-gate
readonly ENV_FILE=.env.local
readonly WORK_DIR=logs/sonar
readonly STARTUP_SECONDS=300
readonly SCAN_SECONDS=300
readonly REPORT_LINES=30

# Conditions on overall code (ADR-008): metric error-operator threshold.
readonly GATE_CONDITIONS=(
  "coverage LT 95"
  "duplicated_lines_density GT 3"
  "reliability_rating GT 1"
  "security_rating GT 1"
  "sqale_rating GT 1"
  "security_hotspots_reviewed LT 100"
)

require_chatlab_store() {
  if ! chatlab_store_active; then
    echo "Refusing to run: podman is not using the chatlab store (see scripts/env.sh)." >&2
    exit 1
  fi
}

env_value() { grep "^$1=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- || true; }

store_secret() {
  (umask 077; printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE")
  chmod 600 "$ENV_FILE"
}

# curl with basic-auth credentials ($1) read from a config on stdin, so they never appear in the process list.
curl_as() {
  local credentials="$1"; shift
  printf 'user = "%s"\n' "$credentials" | curl -sS --fail-with-body -K - "$@"
}

# Calls the SonarQube web API with the admin token; extra curl arguments follow the path.
api() {
  local path="$1"; shift
  curl_as "$(env_value SONAR_TOKEN):" "$URL/api/$path" "$@"
}

# Calls the web API with the admin password (used only while creating the token).
api_as_admin() {
  local password="$1" path="$2"; shift 2
  curl_as "admin:$password" "$URL/api/$path" "$@"
}

ensure_network() {
  podman network exists "$NETWORK" || podman network create --subnet "$SUBNET" "$NETWORK" >/dev/null
}

start_container() {
  if podman container exists "$NAME"; then
    podman start "$NAME" >/dev/null
    return
  fi
  # mmap is off because rootless podman cannot raise vm.max_map_count for Elasticsearch.
  podman run -d --name "$NAME" --network "$NETWORK" \
    -p "127.0.0.1:$PORT:9000" \
    -v chatlab-sonarqube-data:/opt/sonarqube/data \
    -v chatlab-sonarqube-extensions:/opt/sonarqube/extensions \
    -v chatlab-sonarqube-logs:/opt/sonarqube/logs \
    -e SONAR_SEARCH_JAVAADDITIONALOPTS=-Dnode.store.allow_mmap=false \
    -e SONAR_WEB_JAVAOPTS=-Xmx512m -e SONAR_CE_JAVAOPTS=-Xmx512m \
    -e SONAR_SEARCH_JAVAOPTS="-Xms512m -Xmx512m" \
    "$SONAR_IMAGE" >/dev/null
}

wait_until_up() {
  local status
  for _ in $(seq 1 "$STARTUP_SECONDS"); do
    status="$(curl -s "$URL/api/system/status" | jq -r .status 2>/dev/null || true)"
    [[ "$status" == "UP" ]] && return
    sleep 1
  done
  echo "SonarQube did not become ready in $STARTUP_SECONDS seconds." >&2
  exit 1
}

# First start only: replace the default admin password and create the analysis token.
ensure_credentials() {
  [[ -n "$(env_value SONAR_TOKEN)" ]] && return
  local password
  password="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')Aa1!"  # suffix satisfies SonarQube's password complexity rules
  api_as_admin admin users/change_password -X POST \
    --data-urlencode login=admin --data-urlencode previousPassword=admin \
    --data-urlencode "password=$password" >/dev/null
  store_secret SONAR_ADMIN_PASSWORD "$password"
  local token
  token="$(api_as_admin "$password" user_tokens/generate -X POST \
    --data-urlencode "name=$TOKEN_NAME" | jq -r .token)"
  store_secret SONAR_TOKEN "$token"
}

ensure_project() {
  api projects/search --get --data-urlencode "projects=$PROJECT_KEY" \
    | jq -e '.components | length > 0' >/dev/null && return
  api projects/create -X POST --data-urlencode "project=$PROJECT_KEY" \
    --data-urlencode "name=$PROJECT_KEY" >/dev/null
}

# Creates the quality gate with its conditions once, then selects it for the project.
ensure_quality_gate() {
  if ! api qualitygates/list | jq -e --arg n "$GATE_NAME" '.qualitygates | map(.name) | index($n)' >/dev/null; then
    api qualitygates/create -X POST --data-urlencode "name=$GATE_NAME" >/dev/null
    local metric operator threshold
    for condition in "${GATE_CONDITIONS[@]}"; do
      read -r metric operator threshold <<<"$condition"
      api qualitygates/create_condition -X POST --data-urlencode "gateName=$GATE_NAME" \
        --data-urlencode "metric=$metric" --data-urlencode "op=$operator" \
        --data-urlencode "error=$threshold" >/dev/null
    done
  fi
  api qualitygates/select -X POST --data-urlencode "gateName=$GATE_NAME" \
    --data-urlencode "projectKey=$PROJECT_KEY" >/dev/null
}

up() {
  require_chatlab_store
  ensure_network
  start_container
  wait_until_up
  ensure_credentials
  ensure_project
  ensure_quality_gate
  echo "SonarQube ready on $URL (project $PROJECT_KEY, quality gate $GATE_NAME)"
}

down() {
  require_chatlab_store
  podman container exists "$NAME" && podman stop "$NAME" >/dev/null
  return 0
}

# Polls the background analysis task until SonarQube has processed the scan.
wait_for_analysis() {
  local task_id status
  task_id="$(sed -n 's/^ceTaskId=//p' "$WORK_DIR/report-task.txt")"
  for _ in $(seq 1 "$SCAN_SECONDS"); do
    status="$(api "ce/task" --get --data-urlencode "id=$task_id" | jq -r .task.status)"
    case "$status" in
      SUCCESS) return ;;
      FAILED | CANCELED) echo "SonarQube analysis ended as $status." >&2; exit 1 ;;
    esac
    sleep 1
  done
  echo "SonarQube analysis did not finish in $SCAN_SECONDS seconds." >&2
  exit 1
}

scan() {
  require_chatlab_store
  [[ -n "$(env_value SONAR_TOKEN)" ]] || { echo "No SONAR_TOKEN: run ./scripts/sonar.sh up first." >&2; exit 1; }
  mkdir -p "$WORK_DIR"
  podman run --rm --userns=keep-id --network "$NETWORK" -v "$PWD:/usr/src:z" \
    -e "SONAR_HOST_URL=$INTERNAL_URL" -e "SONAR_TOKEN=$(env_value SONAR_TOKEN)" \
    "$SCANNER_IMAGE" -Dsonar.working.directory="/usr/src/$WORK_DIR"
  wait_for_analysis
  report
}

# Prints the gate status, failed conditions, issue counts per severity, open issues and open hotspots.
# Exit 1 unless the gate is OK.
report() {
  local gate issues hotspots
  gate="$(api qualitygates/project_status --get --data-urlencode "projectKey=$PROJECT_KEY")"
  issues="$(api issues/search --get --data-urlencode "componentKeys=$PROJECT_KEY" \
    --data-urlencode resolved=false --data-urlencode facets=severities --data-urlencode ps=100)"
  hotspots="$(api hotspots/search --get --data-urlencode "project=$PROJECT_KEY" \
    --data-urlencode status=TO_REVIEW --data-urlencode ps=100)"
  {
    jq -r '"gate=\(.projectStatus.status)"' <<<"$gate"
    jq -r '.projectStatus.conditions[] | select(.status == "ERROR")
      | "condition \(.metricKey) \(.actualValue) (limit \(.errorThreshold))"' <<<"$gate"
    jq -r '"\(.total) open issues"' <<<"$issues"
    jq -r '.facets[] | select(.property == "severities") | .values[]
      | "severity \(.val) \(.count)"' <<<"$issues"
    jq -r '.issues[] | "\(.severity) \(.rule) \(.component | sub("^[^:]*:"; "")):\(.line // 0) \(.message)"' <<<"$issues"
    jq -r '"\(.paging.total) open hotspots"' <<<"$hotspots"
    jq -r '.hotspots[] | "\(.vulnerabilityProbability) \(.ruleKey) \(.component | sub("^[^:]*:"; "")):\(.line // 0) \(.message)"' <<<"$hotspots"
  } | head -n "$REPORT_LINES"
  local status
  status="$(jq -r .projectStatus.status <<<"$gate")"
  [[ "$status" == "OK" ]]
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  scan) scan ;;
  report) report ;;
  *) echo "Usage: $0 up|down|scan|report" >&2; exit 2 ;;
esac
