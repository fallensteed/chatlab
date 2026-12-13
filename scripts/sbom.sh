#!/usr/bin/env bash
# Writes a CycloneDX SBOM of the server image to docs/sbom/chatlab-server.cdx.json.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/env.sh

TRIVY_IMAGE="docker.io/aquasec/trivy:0.77.0"
TARGET_IMAGE=localhost/chatlab-server:dev

chatlab_store_active || { echo "podman is not using the chatlab store (ADR-012)" >&2; exit 1; }
podman image exists "$TARGET_IMAGE" || { echo "build the image first: ./scripts/gate-steps/image-build.sh" >&2; exit 1; }
mkdir -p "$TRIVY_CACHE_DIR" docs/sbom

archive="$(mktemp "$TMPDIR/sbom.XXXXXX.tar")"
trap 'rm -f "$archive"' EXIT
podman save --format docker-archive -o "$archive" "$TARGET_IMAGE"

podman run --rm \
  --volume "$archive:/image.tar:ro,z" \
  --volume "$TRIVY_CACHE_DIR:/cache:z" \
  --volume "$PWD/docs/sbom:/out:z" \
  "$TRIVY_IMAGE" image --input /image.tar --cache-dir /cache \
  --format cyclonedx --output /out/chatlab-server.cdx.json --no-progress
