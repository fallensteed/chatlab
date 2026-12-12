#!/usr/bin/env bash
# Acceptance checks for scripts/dev.sh (P0-4). Needs the chatlab podman store.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh

fail() { echo "FAIL: $1" >&2; exit 1; }

./scripts/dev.sh up >/dev/null
./scripts/dev.sh up >/dev/null || fail "second up must be harmless"

[[ "$(podman network inspect chatlab --format '{{(index .Subnets 0).Subnet}}')" == "10.89.250.0/24" ]] \
  || fail "network subnet"

status="$(./scripts/dev.sh status)"
echo "$status" | grep -q chatlab-postgres || fail "status lists postgres"
! echo "$status" | grep -qv '^chatlab-' || fail "status shows non-chatlab names"

mountpoint="$(podman volume inspect chatlab-postgres-data --format '{{.Mountpoint}}')"
[[ "$mountpoint" == "$CHATLAB_DATA/podman/storage/"* ]] || fail "volume location: $mountpoint"

ss -ltn | grep -q '127.0.0.1:15432' || fail "postgres not bound to 127.0.0.1:15432"

# `up postgres` starts PostgreSQL and nothing else (P2-C2).
running_others() { podman ps --filter name='^chatlab-' --format '{{.Names}}' | grep -v '^chatlab-postgres$' | sort || true; }
others_before="$(running_others)"
./scripts/dev.sh up postgres >/dev/null || fail "up postgres"
podman ps --filter name='^chatlab-postgres$' --format '{{.Names}}' | grep -q . || fail "up postgres runs postgres"
[[ "$(running_others)" == "$others_before" ]] || fail "up postgres started another container"
if ./scripts/dev.sh up nothing-such >/dev/null 2>&1; then fail "up with an unknown service must fail"; fi

# Keycloak (P2-C8): checked from the script and the rendered realm, without starting the container.
grep -q 'KEYCLOAK_NAME=chatlab-keycloak' scripts/dev.sh || fail "keycloak container name"
grep -q '127.0.0.1:\$KEYCLOAK_PORT:8080' scripts/dev.sh || fail "keycloak must bind 127.0.0.1"
grep -q 'KEYCLOAK_PORT=19080' scripts/dev.sh || fail "keycloak port"
grep -q 'start-dev --import-realm' scripts/dev.sh || fail "keycloak start command"
grep -Eq 'KEYCLOAK_IMAGE=\S+:[0-9]+\.[0-9]+' scripts/dev.sh || fail "keycloak image must be pinned"
! grep -qE '\$\{|password" *: *"[^@]' dev/keycloak/chatlab-realm.template.json || fail "template holds a secret or placeholder"

rendered="$(mktemp -d)/realm.json"
render_out="$(./scripts/dev.sh render-realm "$rendered")"
[[ -z "$render_out" ]] || fail "render-realm must print nothing"
! grep -qE '\$\{|@@' "$rendered" || fail "rendered realm has placeholders"
[[ "$(stat -c %a .env.local)" == 600 ]] || fail ".env.local mode"
for name in OIDC_CLIENT_SECRET CHATLAB_ALICE_PASSWORD CHATLAB_BOB_PASSWORD CHATLAB_CAROL_PASSWORD; do
  secret="$(grep "^$name=" .env.local | cut -d= -f2-)"
  grep -q "$secret" "$rendered" || fail "$name not rendered"
  ! grep -rq "$secret" dev scripts docs || fail "$name committed"
done
rm -rf "$(dirname "$rendered")"
echo "dev.sh checks passed"
