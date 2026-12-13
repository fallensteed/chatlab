#!/usr/bin/env bash
# Acceptance checks for the server image (P7-C2). Needs the chatlab store and chatlab-postgres.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh

fail() { echo "FAIL: $1" >&2; exit 1; }
IMAGE=localhost/chatlab-server:dev
CONTAINER=chatlab-image-test
chatlab_store_active || fail "podman is not using the chatlab store"

env_file="$(mktemp "$TMPDIR/image-test.XXXXXX")"
cleanup() { rm -f "$env_file"; podman rm -f "$CONTAINER" >/dev/null 2>&1 || true; }
trap cleanup EXIT

./scripts/gate-steps/image-build.sh >/dev/null || fail "image-build step must pass"
podman image exists "$IMAGE" || fail "image exists after build"
[[ "$(podman image inspect "$IMAGE" --format '{{.Config.User}}')" == "65532" ]] || fail "User is 65532"
[[ "$(podman image inspect "$IMAGE" --format '{{.Config.Healthcheck}}')" != "<nil>" ]] || fail "Healthcheck is set"

podman run --rm --entrypoint /bin/sh "$IMAGE" -c true >/dev/null 2>&1 && fail "runtime image must have no /bin/sh"

password="$(grep '^CHATLAB_APP_DB_PASSWORD=' .env.local | cut -d= -f2-)"
chmod 600 "$env_file"
cat >"$env_file" <<ENV
DATABASE_URL=postgres://chatlab_app:$password@chatlab-postgres:5432/chatlab
OIDC_ISSUER=https://idp.invalid/realms/chatlab
OIDC_CLIENT_ID=chatlab
PUBLIC_ORIGIN=http://127.0.0.1:13000
MIGRATE_ON_START=false
ENV
podman run -d --name "$CONTAINER" --network chatlab --env-file "$env_file" "$IMAGE" >/dev/null

fetch_status() { podman exec "$CONTAINER" /nodejs/bin/node -e \
  "fetch('http://127.0.0.1:13000$1', {headers: {accept: 'text/html'}}).then(async r => console.log(r.status, (await r.text()).includes('<div id=\"root\"')))"; }
for _ in $(seq 1 30); do fetch_status /healthz >/dev/null 2>&1 && break; sleep 1; done
[[ "$(fetch_status /healthz | cut -d' ' -f1)" == "200" ]] || fail "/healthz answers 200"
[[ "$(fetch_status / )" == "200 true" ]] || fail "/ serves index.html"
# The trivy-image step must fail on an image with a known HIGH finding (an old pinned tag).
OLD_IMAGE=docker.io/library/alpine:3.12
podman image exists "$OLD_IMAGE" || podman pull --quiet "$OLD_IMAGE" >/dev/null
TRIVY_TARGET_IMAGE="$OLD_IMAGE" ./scripts/gate-steps/trivy-image.sh >/dev/null 2>&1 \
  && fail "trivy-image must fail on an image with a HIGH finding"
echo "image checks passed"
