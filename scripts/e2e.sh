#!/usr/bin/env bash
# Browser smoke test (ADR-022 item 7). Run by hand; it is not part of gate.sh.
# Starts the dev services, builds and serves the app on 127.0.0.1:13000, runs the Playwright
# image as `chatlab-e2e --rm` and stops the server again. Report and logs: logs/e2e/.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

readonly APP_PORT=13000
readonly KEYCLOAK_PORT=19080
readonly S3_PORT=19333
readonly CONTAINER=chatlab-e2e
readonly OUT=logs/e2e
readonly ENV_FILE=.env.local
PLAYWRIGHT_VERSION=$(jq -r '.devDependencies["@playwright/test"]' apps/e2e/package.json)
readonly IMAGE="mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble"

if ! chatlab_store_active; then
  echo "Refusing to run: podman is not using the chatlab store (see scripts/env.sh)." >&2
  exit 1
fi

# Prints the value of a variable in .env.local (never echoed anywhere else).
secret() { grep "^$1=" "$ENV_FILE" | cut -d= -f2-; }

SERVER_PID=
stop_server() {
  [[ -n $SERVER_PID ]] && kill "$SERVER_PID" 2>/dev/null || true
  podman container exists "$CONTAINER" && podman rm -f "$CONTAINER" >/dev/null 2>&1 || true
  return 0
}
trap stop_server EXIT

wait_for() { # wait_for URL SECONDS
  for _ in $(seq 1 "$2"); do
    curl -fs -o /dev/null "$1" && return 0
    sleep 1
  done
  echo "Timed out waiting for $1" >&2
  return 1
}

# The dev realm lists the Vite origin only; the built app is served from port 13000.
ensure_redirect_uri() {
  local base="http://127.0.0.1:$KEYCLOAK_PORT" token id client uri
  uri="http://127.0.0.1:$APP_PORT/api/auth/callback"
  token=$(printf 'client_id=admin-cli&grant_type=password&username=admin&password=%s' \
    "$(secret CHATLAB_KEYCLOAK_ADMIN_PASSWORD)" |
    curl -fs --data @- "$base/realms/master/protocol/openid-connect/token" | jq -r .access_token)
  id=$(curl -fs -H "Authorization: Bearer $token" "$base/admin/realms/chatlab/clients?clientId=chatlab" | jq -r '.[0].id')
  client=$(curl -fs -H "Authorization: Bearer $token" "$base/admin/realms/chatlab/clients/$id")
  jq -e --arg uri "$uri" '.redirectUris | index($uri)' <<<"$client" >/dev/null && return 0
  jq --arg uri "$uri" '.redirectUris += [$uri]' <<<"$client" |
    curl -fs -X PUT -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
      --data @- "$base/admin/realms/chatlab/clients/$id"
}

mkdir -p "$OUT"
./scripts/dev.sh up
./scripts/dev.sh up keycloak
wait_for "http://127.0.0.1:$KEYCLOAK_PORT/realms/chatlab/.well-known/openid-configuration" 120
ensure_redirect_uri

pnpm --filter @chatlab/server build >"$OUT/build.log" 2>&1
pnpm --filter @chatlab/web build >>"$OUT/build.log" 2>&1

DB="127.0.0.1:15432/chatlab"
(
  export HOST=127.0.0.1 PORT=$APP_PORT WEB_ROOT="$PWD/apps/web/dist"
  export PUBLIC_ORIGIN="http://127.0.0.1:$APP_PORT"
  export DATABASE_URL="postgres://chatlab_app:$(secret CHATLAB_APP_DB_PASSWORD)@$DB"
  export DATABASE_MIGRATION_URL="postgres://chatlab:$(secret CHATLAB_POSTGRES_PASSWORD)@$DB"
  export OIDC_ISSUER="http://127.0.0.1:$KEYCLOAK_PORT/realms/chatlab" OIDC_CLIENT_ID=chatlab
  export OIDC_CLIENT_SECRET="$(secret OIDC_CLIENT_SECRET)"
  export S3_ENDPOINT="http://127.0.0.1:$S3_PORT" S3_BUCKET=chatlab-dev
  export S3_ACCESS_KEY_ID="$(secret S3_ACCESS_KEY_ID)" S3_SECRET_ACCESS_KEY="$(secret S3_SECRET_ACCESS_KEY)"
  exec node apps/server/dist/serve.mjs
) >"$OUT/server.log" 2>&1 &
SERVER_PID=$!
wait_for "http://127.0.0.1:$APP_PORT/readyz" 60 || { tail -n 20 "$OUT/server.log" >&2; exit 1; }

podman image exists "$IMAGE" || podman pull "$IMAGE" >"$OUT/pull.log" 2>&1

# pasta -T forwards the container's loopback ports to the host's: the browser sees the same
# 127.0.0.1 origins as the server, Keycloak and S3. Nothing is published or listened on.
rm -rf "$OUT/report" "$OUT/results"
export CHATLAB_ALICE_PASSWORD="$(secret CHATLAB_ALICE_PASSWORD)" CHATLAB_BOB_PASSWORD="$(secret CHATLAB_BOB_PASSWORD)"
set +e
podman run --rm --name "$CONTAINER" --ipc=host --security-opt label=disable \
  --network "pasta:-T,$APP_PORT,-T,$KEYCLOAK_PORT,-T,$S3_PORT" \
  -v "$PWD:$PWD:ro" -v "$PWD/$OUT:$PWD/$OUT" -w "$PWD/apps/e2e" \
  -e CHATLAB_ALICE_PASSWORD -e CHATLAB_BOB_PASSWORD \
  -e "E2E_REPORT_DIR=$PWD/$OUT/report" -e "E2E_OUTPUT_DIR=$PWD/$OUT/results" -e "E2E_BASE_URL=http://127.0.0.1:$APP_PORT" \
  "$IMAGE" node node_modules/@playwright/test/cli.js test --project=chromium --workers=1 \
  2>&1 | tee "$OUT/run.log" | tail -n 40
EXIT=${PIPESTATUS[0]}
exit "$EXIT"
