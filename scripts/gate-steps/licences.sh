#!/usr/bin/env bash
# Fails when any installed package is outside the ADR-010 licence list.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
source scripts/env.sh

ALLOWED='^(MIT|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|ISC)$'
EXCEPTIONS='^(Python-2\.0 argparse|MIT-0 @csstools/color-helpers|0BSD tslib|BlueOak-1\.0\.0 (minimatch|@isaacs/nonrecursive-glob-match)|LGPL-3\.0-only (eslint-plugin-sonarjs|@sonarsource/analyzer-commons-configurations))$'  # named exceptions, ADR-010
report="$(pnpm licenses list -r --json)"
violations="$(jq -r --arg ok "$ALLOWED" \
  'to_entries[] | select(.key | test($ok) | not) | .key as $licence | .value[] | "\($licence) \(.name)"' <<<"$report" | grep -Ev "$EXCEPTIONS" || true)"
if [[ -n "$violations" ]]; then
  echo "licences outside ADR-010:" >&2
  echo "$violations" >&2
  exit 1
fi
