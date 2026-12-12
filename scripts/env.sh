# Chatlab environment. Every chatlab script sources this file; build sessions inherit it
# from the driver. It keeps the application and all of its data on the 1TB drive:
#
#   /srv/local/chatlab        this repository (the application)
#   /srv/local/chatlab-data   everything else: podman store, caches, toolchain, temp files
#
# Podman uses a chatlab-only store (config/podman/), separate from the owner's live
# services: its own images, containers, volumes, networks and locks. With this file
# sourced, `podman ps` shows only chatlab containers; without it, only the live ones.
#
# Do not set XDG_DATA_HOME or XDG_CONFIG_HOME here: Claude Code's install and sign-in live there.

_chatlab_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

export CHATLAB_DATA="${CHATLAB_DATA:-/srv/local/chatlab-data}"

# Podman: chatlab-only store and engine state.
export CONTAINERS_STORAGE_CONF="$_chatlab_root/config/podman/storage.conf"
export CONTAINERS_CONF_OVERRIDE="$_chatlab_root/config/podman/containers.conf"

# Toolchain installed in user space (Node, pnpm, language server) goes under tools/.
export PNPM_HOME="$CHATLAB_DATA/tools/pnpm"
export PATH="$CHATLAB_DATA/tools/bin:$PNPM_HOME:$HOME/.local/bin:$PATH"

# Caches that would otherwise fill the system drive (~/.cache, ~/.local/share).
export COREPACK_HOME="$CHATLAB_DATA/cache/corepack"
export npm_config_cache="$CHATLAB_DATA/cache/npm"
export npm_config_store_dir="$CHATLAB_DATA/cache/pnpm-store"
export pnpm_config_store_dir="$npm_config_store_dir"  # pnpm 11+ ignores the npm_config_ name
export PLAYWRIGHT_BROWSERS_PATH="$CHATLAB_DATA/cache/ms-playwright"
export TRIVY_CACHE_DIR="$CHATLAB_DATA/cache/trivy"
export TMPDIR="$CHATLAB_DATA/tmp"

mkdir -p "$CHATLAB_DATA"/{podman,tools/bin,cache,tmp,volumes} 2>/dev/null || true

# True when podman is using the chatlab store. dev.sh, sonar.sh and gate.sh call this
# before any podman command and refuse to run otherwise.
chatlab_store_active() {
  [[ "$(podman info --format '{{.Store.GraphRoot}}' 2>/dev/null)" == "$CHATLAB_DATA/podman/storage" ]]
}

unset _chatlab_root
