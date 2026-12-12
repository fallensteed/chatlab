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
echo "dev.sh checks passed"
