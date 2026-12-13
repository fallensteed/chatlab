#!/usr/bin/env bash
# Renders the chart, validates it with kubeconform against a pinned Kubernetes version, then
# runs the chart assertions on the rendered output.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh
source scripts/helm.sh

chart_tools_ready
cache_dir="$CHATLAB_DATA/cache/kubeconform"
mkdir -p "$cache_dir"
rendered="$(mktemp "$TMPDIR/manifests.XXXXXX.yaml")"
trap 'rm -f "$rendered"' EXIT

chart_render >"$rendered"
podman run --rm \
  --volume "$rendered:/rendered.yaml:ro,z" \
  --volume "$cache_dir:/cache:z" \
  "$KUBECONFORM_IMAGE" -strict -summary -kubernetes-version "$KUBERNETES_VERSION" \
  -cache /cache /rendered.yaml
scripts/tests/chart.test.sh "$rendered"
