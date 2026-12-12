#!/usr/bin/env bash
# Runs podman against the chatlab store, for example: ./scripts/podman.sh ps
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
exec podman "$@"
