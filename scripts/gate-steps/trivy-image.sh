#!/usr/bin/env bash
# Scans the built server image for HIGH and CRITICAL vulnerabilities with a pinned Trivy image.
# TRIVY_TARGET_IMAGE overrides the image under test (used by the step's own test).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh

TRIVY_IMAGE="docker.io/aquasec/trivy:0.77.0"
TARGET_IMAGE="${TRIVY_TARGET_IMAGE:-localhost/chatlab-server:dev}"

chatlab_store_active || { echo "podman is not using the chatlab store (ADR-012)" >&2; exit 1; }
podman image exists "$TRIVY_IMAGE" || podman pull --quiet "$TRIVY_IMAGE" >/dev/null
mkdir -p "$TRIVY_CACHE_DIR"

archive="$(mktemp "$TMPDIR/trivy-image.XXXXXX.tar")"
trap 'rm -f "$archive"' EXIT
podman save --format docker-archive -o "$archive" "$TARGET_IMAGE"

podman run --rm \
  --volume "$archive:/image.tar:ro,z" \
  --volume "$TRIVY_CACHE_DIR:/cache:z" \
  "$TRIVY_IMAGE" image --input /image.tar --cache-dir /cache \
  --severity HIGH,CRITICAL --exit-code 1 --no-progress
