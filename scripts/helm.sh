#!/usr/bin/env bash
# Shared by the chart gate steps and scripts/tests/chart.test.sh: pinned tool images and a
# `chart_render` function that runs `helm template` in the pinned helm image (ADR-022 item 1).
# Source it after scripts/env.sh. Nothing is installed on the host.

HELM_IMAGE="docker.io/alpine/helm:3.17.3@sha256:6e49276b0756e6715f43a5d5a94c21585e38da237456a37ecee56d178c0217db"
KUBECONFORM_IMAGE="ghcr.io/yannh/kubeconform:v0.7.0@sha256:7426d17ca19f3731d2a6287c868005f052f2682800141f20e83d3109f5c8faa1"
KUBERNETES_VERSION="1.31.0"
CHART_DIR="deploy/helm/chatlab"
CI_VALUES="deploy/helm/ci-values.yaml"

# Fails unless podman uses the chatlab store, then makes sure the pinned images are present.
chart_tools_ready() {
  chatlab_store_active || { echo "podman is not using the chatlab store (ADR-012)" >&2; return 1; }
  local image
  for image in "$HELM_IMAGE" "$KUBECONFORM_IMAGE"; do
    podman image exists "$image" || podman pull --quiet "$image" >/dev/null
  done
}

# Runs a helm subcommand on the repository's deploy/ directory (mounted read-only at /work).
chart_helm() {
  podman run --rm --volume "$PWD/deploy:/work/deploy:ro,z" --workdir /work \
    "$HELM_IMAGE" "$@"
}

# Renders the chart with the CI values plus any extra helm arguments.
chart_render() {
  chart_helm template chatlab "$CHART_DIR" --values "$CI_VALUES" "$@"
}
