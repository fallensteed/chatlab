#!/usr/bin/env bash
# Development services in the chatlab-only podman store (ADR-007, ADR-012).
# Usage: ./scripts/dev.sh up [postgres|keycloak|seaweedfs]|down|status   (up without a service starts all of them)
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
readonly SEAWEEDFS_NAME=chatlab-seaweedfs
readonly SEAWEEDFS_IMAGE=docker.io/chrislusf/seaweedfs:4.57
readonly SEAWEEDFS_PORT=19333
readonly SEAWEEDFS_VOLUME_DIR="$CHATLAB_DATA/volumes/seaweedfs"
readonly S3_BUCKET=chatlab-dev
readonly WEB_ORIGIN=http://127.0.0.1:15173
readonly E2E_ORIGIN=http://127.0.0.1:13000   # the built app served by scripts/e2e.sh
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

# Creates the least-privilege login chatlab_app once (docs/data-model.md#database-roles). The
# password (letters and digits only) goes to psql on stdin, never on a command line.
ensure_app_role() {
  local password
  password=$(env_secret CHATLAB_APP_DB_PASSWORD)
  podman exec -i "$POSTGRES_NAME" psql -U chatlab -d chatlab -v ON_ERROR_STOP=1 -q >/dev/null <<SQL
SELECT format('CREATE ROLE chatlab_app LOGIN PASSWORD %L', '$password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chatlab_app')\gexec
SQL
}

up_postgres() {
  ensure_network
  start_postgres
  wait_for_postgres
  ensure_app_role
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

# Writes the S3 identity file so SeaweedFS accepts only the generated dev key.
render_s3_config() {
  local target=$1
  (umask 077; cat > "$target" <<JSON
{"identities":[{"name":"chatlab-dev","credentials":[{"accessKey":"$(env_secret S3_ACCESS_KEY_ID)","secretKey":"$(env_secret S3_SECRET_ACCESS_KEY)"}],"actions":["Admin","Read","Write","List","Tagging"]}]}
JSON
  )
}

start_seaweedfs() {
  if podman container exists "$SEAWEEDFS_NAME"; then
    podman start "$SEAWEEDFS_NAME" >/dev/null
    return
  fi
  mkdir -p "$SEAWEEDFS_VOLUME_DIR/data"
  render_s3_config "$SEAWEEDFS_VOLUME_DIR/s3.json"
  podman run -d --name "$SEAWEEDFS_NAME" --network "$NETWORK" \
    --userns=keep-id:uid=1000,gid=1000 --user 1000:1000 \
    -p "127.0.0.1:$SEAWEEDFS_PORT:8333" \
    -v "$SEAWEEDFS_VOLUME_DIR:/seaweedfs:z" \
    "$SEAWEEDFS_IMAGE" server -dir=/seaweedfs/data -s3 -s3.config=/seaweedfs/s3.json \
    -s3.allowedOrigins="$WEB_ORIGIN,$E2E_ORIGIN" -master.volumeSizeLimitMB=256 >/dev/null
}

# Sends a signed S3 request: s3_request METHOD PATH [BODY]. The key goes over stdin, not argv.
s3_request() {
  local method=$1 path=$2 body=${3:-}
  local -a extra=()
  if [[ -n $body ]]; then
    extra=(--data-binary "$body" -H "x-amz-content-sha256: $(printf '%s' "$body" | openssl dgst -sha256 | awk '{print $NF}')")
  fi
  printf 'user = "%s:%s"\n' "$(env_secret S3_ACCESS_KEY_ID)" "$(env_secret S3_SECRET_ACCESS_KEY)" |
    curl -s -o /dev/null -w '%{http_code}' --config - -X "$method" \
      --aws-sigv4 "aws:amz:us-east-1:s3" "${extra[@]}" "http://127.0.0.1:$SEAWEEDFS_PORT$path"
}

wait_for_seaweedfs() {
  for _ in $(seq 1 60); do
    [[ $(s3_request GET /) == 200 ]] && return
    sleep 1
  done
  echo "SeaweedFS did not become ready in 60 seconds." >&2
  exit 1
}

# Creates the private bucket and its CORS rule; both calls are safe to repeat.
ensure_bucket() {
  local cors="<CORSConfiguration><CORSRule><AllowedOrigin>$WEB_ORIGIN</AllowedOrigin><AllowedOrigin>$E2E_ORIGIN</AllowedOrigin><AllowedMethod>PUT</AllowedMethod><AllowedMethod>GET</AllowedMethod><AllowedMethod>HEAD</AllowedMethod><AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader><MaxAgeSeconds>3000</MaxAgeSeconds></CORSRule></CORSConfiguration>"
  s3_request PUT "/$S3_BUCKET" >/dev/null
  [[ $(s3_request PUT "/$S3_BUCKET?cors" "$cors") == 200 ]] || { echo "Could not set bucket CORS." >&2; exit 1; }
}

up_seaweedfs() {
  ensure_network
  start_seaweedfs
  wait_for_seaweedfs
  ensure_bucket
  echo "SeaweedFS S3 ready on http://127.0.0.1:$SEAWEEDFS_PORT (bucket $S3_BUCKET; keys in $ENV_FILE)"
}

up() {
  case "${1:-all}" in
    all) up_postgres; up_seaweedfs ;;
    postgres) up_postgres ;;
    seaweedfs) up_seaweedfs ;;
    keycloak) up_keycloak ;;
    *) echo "Unknown service: $1 (known: postgres, keycloak, seaweedfs)" >&2; exit 2 ;;
  esac
}

down() {
  podman container exists "$POSTGRES_NAME" && podman stop "$POSTGRES_NAME" >/dev/null
  podman container exists "$SEAWEEDFS_NAME" && podman stop "$SEAWEEDFS_NAME" >/dev/null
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
  *) echo "Usage: $0 up [postgres|keycloak|seaweedfs]|down|status" >&2; exit 2 ;;
esac
