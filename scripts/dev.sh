#!/usr/bin/env bash
# Development services in the chatlab-only podman store (ADR-007, ADR-012).
# Usage: ./scripts/dev.sh up [postgres|keycloak]|down|status   (up without a service starts all of them)
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

readonly NETWORK=chatlab
readonly SUBNET=10.89.250.0/24
readonly POSTGRES_NAME=chatlab-postgres
readonly POSTGRES_VOLUME=chatlab-postgres-data
readonly POSTGRES_IMAGE=docker.io/library/postgres:17-alpine
readonly POSTGRES_PORT=15432
readonly KEYCLOAK_NAME=chatlab-keycloak
readonly KEYCLOAK_IMAGE=quay.io/keycloak/keycloak:26.0.7
readonly KEYCLOAK_PORT=19080
readonly KEYCLOAK_TEMPLATE=dev/keycloak/chatlab-realm.template.json
readonly KEYCLOAK_VOLUME_DIR="$CHATLAB_DATA/volumes/keycloak"
readonly ENV_FILE=.env.local

if ! chatlab_store_active; then
  echo "Refusing to run: podman is not using the chatlab store (see scripts/env.sh)." >&2
  exit 1
fi

# Prints the dev database password, creating it in .env.local on first use.
postgres_password() {
  if ! grep -q '^CHATLAB_POSTGRES_PASSWORD=' "$ENV_FILE" 2>/dev/null; then
    (umask 077; printf 'CHATLAB_POSTGRES_PASSWORD=%s\n' "$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')" >> "$ENV_FILE")
    chmod 600 "$ENV_FILE"
  fi
  grep '^CHATLAB_POSTGRES_PASSWORD=' "$ENV_FILE" | cut -d= -f2-
}

# Prints the value of a variable in .env.local, generating a random one on first use.
env_secret() {
  local name=$1
  if ! grep -q "^$name=" "$ENV_FILE" 2>/dev/null; then
    (umask 077; printf '%s=%s\n' "$name" "$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')" >> "$ENV_FILE")
    chmod 600 "$ENV_FILE"
  fi
  grep "^$name=" "$ENV_FILE" | cut -d= -f2-
}

# Writes the realm template to $1 with every @@NAME@@ placeholder replaced by a generated secret.
render_realm() {
  local target=$1 pair
  (umask 077; cp "$KEYCLOAK_TEMPLATE" "$target")
  for pair in OIDC_CLIENT_SECRET:CLIENT_SECRET CHATLAB_ALICE_PASSWORD:ALICE_PASSWORD \
              CHATLAB_BOB_PASSWORD:BOB_PASSWORD CHATLAB_CAROL_PASSWORD:CAROL_PASSWORD; do
    sed -i "s|@@${pair#*:}@@|$(env_secret "${pair%%:*}")|g" "$target"
  done
}

ensure_network() {
  podman network exists "$NETWORK" || podman network create --subnet "$SUBNET" "$NETWORK" >/dev/null
}

start_postgres() {
  if podman container exists "$POSTGRES_NAME"; then
    podman start "$POSTGRES_NAME" >/dev/null
    return
  fi
  podman run -d --name "$POSTGRES_NAME" --network "$NETWORK" \
    -p "127.0.0.1:$POSTGRES_PORT:5432" \
    -v "$POSTGRES_VOLUME:/var/lib/postgresql/data" \
    -e POSTGRES_USER=chatlab -e POSTGRES_DB=chatlab \
    -e "POSTGRES_PASSWORD=$(postgres_password)" \
    "$POSTGRES_IMAGE" >/dev/null
}

wait_for_postgres() {
  for _ in $(seq 1 30); do
    podman exec "$POSTGRES_NAME" pg_isready -U chatlab >/dev/null 2>&1 && return
    sleep 1
  done
  echo "PostgreSQL did not become ready in 30 seconds." >&2
  exit 1
}

up_postgres() {
  ensure_network
  start_postgres
  wait_for_postgres
  echo "PostgreSQL ready on 127.0.0.1:$POSTGRES_PORT"
}

start_keycloak() {
  if podman container exists "$KEYCLOAK_NAME"; then
    podman start "$KEYCLOAK_NAME" >/dev/null
    return
  fi
  mkdir -p "$KEYCLOAK_VOLUME_DIR"
  render_realm "$KEYCLOAK_VOLUME_DIR/chatlab-realm.json"
  # The Keycloak user inside the container maps to a sub-uid and cannot read a 0600 file.
  chmod 0644 "$KEYCLOAK_VOLUME_DIR/chatlab-realm.json"
  podman run -d --name "$KEYCLOAK_NAME" --network "$NETWORK" \
    -p "127.0.0.1:$KEYCLOAK_PORT:8080" \
    -v "$KEYCLOAK_VOLUME_DIR:/opt/keycloak/data/import:z" \
    -e KC_BOOTSTRAP_ADMIN_USERNAME=admin \
    -e "KC_BOOTSTRAP_ADMIN_PASSWORD=$(env_secret CHATLAB_KEYCLOAK_ADMIN_PASSWORD)" \
    "$KEYCLOAK_IMAGE" start-dev --import-realm >/dev/null
}

up_keycloak() {
  ensure_network
  start_keycloak
  echo "Keycloak starting on http://127.0.0.1:$KEYCLOAK_PORT (realm chatlab; secrets in $ENV_FILE)"
}

up() {
  case "${1:-all}" in
    all) up_postgres ;;
    postgres) up_postgres ;;
    keycloak) up_keycloak ;;
    *) echo "Unknown service: $1 (known: postgres, keycloak)" >&2; exit 2 ;;
  esac
}

down() {
  podman container exists "$POSTGRES_NAME" && podman stop "$POSTGRES_NAME" >/dev/null
  podman container exists "$KEYCLOAK_NAME" && podman stop "$KEYCLOAK_NAME" >/dev/null
  return 0
}

status() {
  podman ps -a --filter name='^chatlab-' --format '{{.Names}}\t{{.Status}}\t{{.Ports}}'
}

case "${1:-}" in
  up) up "${2:-all}" ;;
  down) down ;;
  status) status ;;
  render-realm) render_realm "${2:?target path}" ;;
  *) echo "Usage: $0 up [postgres|keycloak]|down|status" >&2; exit 2 ;;
esac
