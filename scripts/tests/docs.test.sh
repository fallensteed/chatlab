#!/usr/bin/env bash
# Acceptance checks for the operator docs (P7-C8). Needs nothing but the repository.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

fail() { echo "FAIL: $1" >&2; exit 1; }

# Every environment variable the server reads is documented for operators.
variables="$(grep -oE "^  [A-Z][A-Z0-9_]+:" apps/server/src/config.ts | tr -d ' :')"
[[ -n $variables ]] || fail "no variables found in config.ts"
for name in $variables; do
  grep -q "\`$name\`" docs/operations.md || fail "docs/operations.md does not mention $name"
done

# The README stays short and points at the moved overnight kit.
(( $(wc -l < README.md) < 120 )) || fail "README.md must be under 120 lines"
grep -q "docs/overnight-kit.md" README.md || fail "README.md links docs/overnight-kit.md"
[[ -f docs/overnight-kit.md ]] || fail "docs/overnight-kit.md exists"
grep -q "operations.md" docs/README.md || fail "docs/README.md indexes operations.md"
grep -q "testing.md" docs/README.md || fail "docs/README.md indexes testing.md"
[[ -f docs/testing.md ]] || fail "docs/testing.md exists"
echo "docs checks passed"
