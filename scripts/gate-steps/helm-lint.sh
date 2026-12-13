#!/usr/bin/env bash
# Lints the Helm chart strictly with the CI values, using the pinned helm image.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh
source scripts/helm.sh

chart_tools_ready
chart_helm lint --strict "$CHART_DIR" --values "$CI_VALUES"
