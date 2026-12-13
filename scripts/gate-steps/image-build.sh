#!/usr/bin/env bash
# Builds the server image and proves it starts hardened: read-only, no capabilities, not root,
# on the chatlab network against chatlab-postgres, with a passing healthcheck within 60 s.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh

IMAGE=localhost/chatlab-server:dev
CONTAINER=chatlab-image-check
HEALTH_WAIT_SECONDS=60

chatlab_store_active || { echo "podman is not using the chatlab store (ADR-012)" >&2; exit 1; }
[[ "$(podman inspect --format '{{.State.Running}}' chatlab-postgres 2>/dev/null)" == "true" ]] \
  || { echo "chatlab-postgres is not running; start it with ./scripts/dev.sh up postgres" >&2; exit 1; }

env_file="$(mktemp "$TMPDIR/image-check.XXXXXX")"
cleanup() { rm -f "$env_file"; podman rm -f "$CONTAINER" >/dev/null 2>&1 || true; }
trap cleanup EXIT

podman build --format docker -f Containerfile -t "$IMAGE" .

password="$(grep '^CHATLAB_APP_DB_PASSWORD=' .env.local | cut -d= -f2-)"
cat >"$env_file" <<ENV
DATABASE_URL=postgres://chatlab_app:$password@chatlab-postgres:5432/chatlab
OIDC_ISSUER=https://idp.invalid/realms/chatlab
OIDC_CLIENT_ID=chatlab
PUBLIC_ORIGIN=http://127.0.0.1:13000
MIGRATE_ON_START=false
ENV

podman rm -f "$CONTAINER" >/dev/null 2>&1 || true
podman run -d --name "$CONTAINER" --network chatlab --env-file "$env_file" \
  --read-only --tmpfs /tmp --cap-drop=ALL --security-opt no-new-privileges "$IMAGE" >/dev/null

for _ in $(seq 1 "$HEALTH_WAIT_SECONDS"); do
  podman healthcheck run "$CONTAINER" >/dev/null 2>&1 && healthy=true && break
  sleep 1
done
[[ "${healthy:-false}" == true ]] || { echo "healthcheck did not pass in ${HEALTH_WAIT_SECONDS}s" >&2; podman logs --tail 20 "$CONTAINER" >&2; exit 1; }

user="$(podman top "$CONTAINER" user | tail -n 1 | tr -d ' ')"
[[ "$user" != "root" && "$user" != "0" ]] || { echo "the server runs as root" >&2; exit 1; }
echo "image $IMAGE healthy, running as $user"
