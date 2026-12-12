#!/usr/bin/env bash
# Checks this machine before an overnight run and prepares the git repository.
# Uses no tokens. Set PREFLIGHT_FORCE=1 to turn failures into warnings.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$ROOT" || exit 1
source scripts/env.sh   # 1TB-drive paths, chatlab podman store, ~/.local/bin on PATH

CLAUDE_BIN="${CLAUDE_BIN:-claude}"
MIN_DISK_GB="${MIN_DISK_GB:-15}"
MIN_MEM_GB="${MIN_MEM_GB:-5}"
MIN_ROOT_GB="${MIN_ROOT_GB:-5}"
failures=0

ok()   { printf 'ok    %s\n' "$*"; }
warn() { printf 'WARN  %s\n' "$*"; }
bad() {
  if [[ "${PREFLIGHT_FORCE:-0}" == "1" ]]; then warn "$*"; else printf 'FAIL  %s\n' "$*"; failures=$(( failures + 1 )); fi
}

# --- who and what ---
if [[ "$(id -u)" -eq 0 ]]; then bad "running as root; use the dedicated unprivileged user"; else ok "not root ($(id -un))"; fi

for tool in git jq podman timeout flock awk df findmnt; do
  if command -v "$tool" >/dev/null 2>&1; then ok "found $tool"; else bad "missing command: $tool"; fi
done

if command -v "$CLAUDE_BIN" >/dev/null 2>&1; then
  ok "found Claude Code ($("$CLAUDE_BIN" --version 2>/dev/null | head -n 1))"
  if "$CLAUDE_BIN" auth status >/dev/null 2>&1; then ok "Claude Code is signed in"; else bad "Claude Code is not signed in; run: $CLAUDE_BIN auth login"; fi
else
  bad "Claude Code not found (looked for '$CLAUDE_BIN')"
fi

# --- where ---
fs_type="$(findmnt -no FSTYPE -T . 2>/dev/null || echo unknown)"
case "$fs_type" in
  ntfs*|fuseblk|vfat|exfat|msdos) bad "repository is on a $fs_type file system; move it to the internal Linux drive" ;;
  *) ok "file system: $fs_type" ;;
esac

# Application and data live on the 1TB drive (ADR-012).
case "$ROOT" in
  /srv/local/*) ok "repository on the 1TB drive: $ROOT" ;;
  *) bad "repository is at $ROOT; it belongs at /srv/local/chatlab (ADR-012)" ;;
esac
[[ "$(id -u)" -eq 1000 ]] || bad "uid is $(id -u); config/podman/*.conf assume uid 1000"

free_gb="$(df -BG --output=avail "$CHATLAB_DATA" 2>/dev/null | tail -n 1 | tr -dc '0-9')"
if [[ -n "$free_gb" ]] && (( free_gb < MIN_DISK_GB )); then
  bad "only ${free_gb} GB free in $CHATLAB_DATA; at least ${MIN_DISK_GB} GB is needed for images and dependencies"
else
  ok "free disk in $CHATLAB_DATA: ${free_gb:-?} GB"
fi
root_gb="$(df -BG --output=avail / 2>/dev/null | tail -n 1 | tr -dc '0-9')"
if [[ -n "$root_gb" ]] && (( root_gb < MIN_ROOT_GB )); then
  bad "only ${root_gb} GB free on / (session logs, live services); at least ${MIN_ROOT_GB} GB is needed"
else
  ok "free disk on /: ${root_gb:-?} GB"
fi

mem_gb="$(awk '/MemAvailable/ { printf "%d", $2 / 1048576 }' /proc/meminfo 2>/dev/null)"
if [[ -n "$mem_gb" ]] && (( mem_gb < MIN_MEM_GB )); then
  warn "only ${mem_gb} GB of memory available; SonarQube needs about 3 GB while it runs"
else
  ok "available memory: ${mem_gb:-?} GB"
fi

# --- SonarQube host settings (set once by root, see README) ---
map_count="$(cat /proc/sys/vm/max_map_count 2>/dev/null || echo 0)"
if (( map_count < 524288 )); then
  bad "vm.max_map_count is $map_count; SonarQube needs 524288 or more (README, step 1)"
else
  ok "vm.max_map_count: $map_count"
fi
file_max="$(cat /proc/sys/fs/file-max 2>/dev/null || echo 0)"
if (( file_max < 131072 )); then bad "fs.file-max is $file_max; SonarQube needs 131072 or more"; else ok "fs.file-max: $file_max"; fi

# --- podman ---
if command -v podman >/dev/null 2>&1; then
  if [[ "$(podman info --format '{{.Host.Security.Rootless}}' 2>/dev/null)" == "true" ]]; then
    ok "podman is rootless"
  else
    warn "could not confirm rootless podman; check 'podman info'"
  fi
  if chatlab_store_active; then
    ok "podman uses the chatlab store: $CHATLAB_DATA/podman/storage"
  else
    bad "podman is not using the chatlab store; check config/podman/ and scripts/env.sh"
  fi
fi

# --- git repository and working branch ---
if command -v git >/dev/null 2>&1; then
  if ! git rev-parse --git-dir >/dev/null 2>&1; then
    git init -q -b main
    ok "created git repository"
  fi
  git config user.name  >/dev/null || git config user.name  "chatlab"
  git config user.email >/dev/null || git config user.email "chatlab@localhost"
  if ! git rev-parse --verify -q HEAD >/dev/null; then
    git add -A && git commit -q -m "chore: add overnight kit" && ok "committed the kit on main"
  fi
  if git rev-parse --verify -q overnight >/dev/null; then
    git switch -q overnight 2>/dev/null
  else
    git switch -q -c overnight
  fi
  ok "on branch $(git branch --show-current)"
fi

mkdir -p plan/state plan/cards logs

if (( failures > 0 )); then
  printf '\n%d problem(s) must be fixed before the run. See README.md.\n' "$failures"
  exit 1
fi
printf '\nPreflight passed.\n'
