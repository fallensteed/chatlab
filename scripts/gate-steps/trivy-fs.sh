#!/usr/bin/env bash
# Scans the working tree for HIGH and CRITICAL vulnerabilities, secrets and misconfigurations
# with a pinned Trivy image. The database cache lives under $TRIVY_CACHE_DIR.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh

TRIVY_IMAGE="docker.io/aquasec/trivy:0.77.0"

chatlab_store_active || { echo "podman is not using the chatlab store (ADR-012)" >&2; exit 1; }
podman image exists "$TRIVY_IMAGE" || podman pull --quiet "$TRIVY_IMAGE" >/dev/null
mkdir -p "$TRIVY_CACHE_DIR"

podman run --rm \
  --volume "$PWD:/repo:ro,z" \
  --volume "$TRIVY_CACHE_DIR:/cache:z" \
  "$TRIVY_IMAGE" fs /repo --cache-dir /cache \
  --severity HIGH,CRITICAL --scanners vuln,secret,misconfig \
  --skip-dirs /repo/node_modules,/repo/logs --exit-code 1 --no-progress
