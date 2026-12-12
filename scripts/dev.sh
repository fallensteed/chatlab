#!/usr/bin/env bash
# Development services in the chatlab-only podman store (ADR-007, ADR-012).
# Usage: ./scripts/dev.sh up [postgres]|down|status   (up without a service starts all of them)
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

readonly NETWORK=chatlab
readonly SUBNET=10.89.250.0/24
readonly POSTGRES_NAME=chatlab-postgres
readonly POSTGRES_VOLUME=chatlab-postgres-data
readonly POSTGRES_IMAGE=docker.io/library/postgres:17-alpine
readonly POSTGRES_PORT=15432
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

up() {
  case "${1:-all}" in
    all | postgres) up_postgres ;;
    *) echo "Unknown service: $1 (known: postgres)" >&2; exit 2 ;;
  esac
}

down() {
  podman container exists "$POSTGRES_NAME" && podman stop "$POSTGRES_NAME" >/dev/null
  return 0
}

status() {
  podman ps -a --filter name='^chatlab-' --format '{{.Names}}\t{{.Status}}\t{{.Ports}}'
}

case "${1:-}" in
  up) up "${2:-all}" ;;
  down) down ;;
  status) status ;;
  *) echo "Usage: $0 up [postgres]|down|status" >&2; exit 2 ;;
esac
