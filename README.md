# Chatlab overnight kit

A ready-to-run setup for Claude Code to build a first version of the chat system overnight
on the homelab, within a spend cap, with quality checks at every step. `PLAN.md` explains
the design. This file is the launch checklist.

The run uses your existing homelab user. It shares podman with your live services, so the
rules in `CLAUDE.md` and the deny list in `.claude/settings.json` forbid touching anything
not named `chatlab-*`.

## Launch from an existing Claude Code session (no console)

Send this to the Claude Code session on the homelab:

```
Clone https://github.com/fallensteed/chatlab.git into /srv/local/chatlab (the 1TB drive,
ADR-012) and link ~/chatlab to it. In that folder run ./scripts/setup-plugins.sh, then ./scripts/preflight.sh.
Do not use sudo. If preflight fails, stop and tell me exactly which lines failed.
If it passes, start the driver detached and tell me it started:
  tmux new -d -s chatlab 'PUSH_BRANCH=1 TOTAL_BUDGET_USD=60 nice -n 10 ./scripts/run-overnight.sh'
If tmux is not installed, use:
  PUSH_BRANCH=1 TOTAL_BUDGET_USD=60 nohup setsid nice -n 10 ./scripts/run-overnight.sh >/dev/null 2>&1 &
Do not do any of the build work yourself; the driver starts its own sessions.
```

With `PUSH_BRANCH=1` the driver pushes the `overnight` branch to GitHub after each
finished phase, so progress, `plan/STATE.md` and `MORNING-REPORT.md` can be read from a
phone. Only the driver pushes; the build sessions are denied `git push`.

## Launch from a terminal

```bash
git clone https://github.com/fallensteed/chatlab.git /srv/local/chatlab
ln -s /srv/local/chatlab ~/chatlab && cd /srv/local/chatlab
./scripts/setup-plugins.sh
./scripts/preflight.sh
tmux new -d -s chatlab 'PUSH_BRANCH=1 TOTAL_BUDGET_USD=60 nice -n 10 ./scripts/run-overnight.sh'
```

## What preflight checks

Claude Code present and signed in, `git`, `jq`, `podman`, rootless mode, the repository is
under `/srv/local`, podman is using the chatlab-only store, at least 15 GB free in
`/srv/local/chatlab-data` and 5 GB on `/`, and the two kernel settings SonarQube
needs (`vm.max_map_count` at 524288 or more, `fs.file-max` at 131072 or more). Fedora 39
and later ship a higher `vm.max_map_count` by default, so this normally passes without
sudo. If something is missing, installing it is the one step that needs a terminal:

```bash
sudo dnf install -y git jq tmux podman
printf 'vm.max_map_count=524288\nfs.file-max=131072\n' | sudo tee /etc/sysctl.d/99-sonarqube.conf && sudo sysctl --system
```

## Advisor and budget

- The advisor is whatever `/advisor` is set to for this user. Set `ADVISOR=opus` in the
  launch command to force one for the run.
- `TOTAL_BUDGET_USD` is Claude Code's list-price estimate, used as a throttle. To learn
  what a ledger dollar costs on your plan, compare `logs/overnight/ledger.tsv` with the
  `/usage` weekly bar after Phase 0. To run Phase 0 alone first:
  `PHASES="0" DEADLINE=none ./scripts/run-overnight.sh`

## Storage

Everything chatlab writes is on the 1TB drive (ADR-012): the repository at
`/srv/local/chatlab`, and images, volumes, toolchain and caches at `/srv/local/chatlab-data`.
Podman uses a chatlab-only store, so a plain `podman ps` shows only the live services. To
see chatlab's containers:

```bash
./scripts/podman.sh ps -a            # or: source scripts/env.sh && podman ps -a
```

## Watch or stop it

```bash
tail -f logs/overnight/driver.log     # progress
cat plan/STATE.md                     # what exists so far
touch STOP                            # stop after the current session
```

From a phone: open the `overnight` branch of the repository on GitHub.

## In the morning

Read `MORNING-REPORT.md`. It says what works, what it cost and how to open the app
through an SSH tunnel. To continue another night, start the driver again; finished phases
are skipped.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `TOTAL_BUDGET_USD` | 60 | Cap for the whole run, in Claude Code's list-price estimate |
| `DEADLINE` | 07:00 | Server local time after which no new session starts; `none` to disable |
| `PHASES` | `0 1 2 3 4 5 6 7 8` | Which phases to run |
| `PHASE_BUDGET_<n>` | see script | Cap for one session of phase n |
| `ATTEMPTS` | 2 | Sessions allowed per phase |
| `MODEL` | sonnet | Main session model |
| `ADVISOR` | empty | Empty uses the advisor saved with `/advisor` |
| `PUSH_BRANCH` | 0 | 1 makes the driver push the `overnight` branch after each phase |
| `REVIEWS` | `/security-review` | Built-in review run once after Phase 7; empty to skip |
| `USE_GOAL` | 1 | Use `/goal` so a session keeps working until the phase is proven done |

## What the build sessions will never do

Push code, add a git remote, publish anything, use sudo or `systemctl`, touch containers,
volumes or networks not named `chatlab-*`, run any prune or remove-all command, open ports
beyond 127.0.0.1, or change the reverse proxy.
