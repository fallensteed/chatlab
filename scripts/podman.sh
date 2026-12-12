#!/usr/bin/env bash
# Runs podman against the chatlab store, for example: ./scripts/podman.sh ps
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
if ! chatlab_store_active; then
  echo "Refusing to run: podman is not using the chatlab store (see scripts/env.sh)." >&2
  exit 1
fi
exec podman "$@"
