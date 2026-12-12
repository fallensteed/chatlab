#!/usr/bin/env bash
# Installs the two plugins the plan uses. Run once, as the dedicated user.
# The run still works if a plugin cannot be installed; the agents fall back to the
# project skills in .claude/skills/.

set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"   # puts ~/.local/bin (claude) on PATH

CLAUDE_BIN="${CLAUDE_BIN:-claude}"
MARKETPLACE="claude-plugins-official"

# The official marketplace is registered automatically by the first interactive
# session. On a machine where Claude Code was only ever run headless, add it here.
"$CLAUDE_BIN" plugin marketplace add "anthropics/$MARKETPLACE" >/dev/null 2>&1 || true

for plugin in frontend-design typescript-lsp; do
  if "$CLAUDE_BIN" plugin install "$plugin@$MARKETPLACE"; then
    echo "installed $plugin"
  else
    echo "WARN: could not install $plugin; continuing without it"
  fi
done

echo
echo "typescript-lsp also needs the typescript-language-server program on PATH."
echo "Phase 0 installs it in user space (task P0-8)."
