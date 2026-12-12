#!/usr/bin/env bash
# Scans the full git history for secrets with a pinned gitleaks image.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh

GITLEAKS_IMAGE="ghcr.io/gitleaks/gitleaks:v8.30.1"

chatlab_store_active || { echo "podman is not using the chatlab store (ADR-012)" >&2; exit 1; }
podman image exists "$GITLEAKS_IMAGE" || podman pull --quiet "$GITLEAKS_IMAGE" >/dev/null

podman run --rm --network none \
  --volume "$PWD:/repo:ro,z" \
  "$GITLEAKS_IMAGE" git /repo --redact --no-banner --verbose
