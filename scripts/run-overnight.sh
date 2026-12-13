#!/usr/bin/env bash
# Overnight driver for Chatlab.
#
# Runs one fresh Claude Code session per backlog phase, so context never piles up.
# Enforces a spend cap and a deadline, re-runs the quality gate itself after each
# phase, and keeps a ledger. The driver itself uses no tokens.
#
#   Start:   nice -n 10 ./scripts/run-overnight.sh
#   Stop:    touch STOP          (the current session finishes, then the driver stops)
#   Resume:  run it again        (finished phases are skipped)
#
# Spend figures are Claude Code's own list-price estimates. On a subscription they are
# a throttle, not a bill.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1
source scripts/env.sh   # 1TB-drive paths and the chatlab podman store; sessions inherit it

# ---- settings (override with environment variables) --------------------------------
TOTAL_BUDGET_USD="${TOTAL_BUDGET_USD:-60}"      # cap for the whole run
REPORT_RESERVE_USD="${REPORT_RESERVE_USD:-2}"   # kept back for the morning report
DEADLINE="${DEADLINE:-07:00}"                   # local time, or "none"
MODEL="${MODEL:-sonnet}"                        # main session model
ADVISOR="${ADVISOR:-}"                          # empty = use the advisor saved in settings
PERMISSION_MODE="${PERMISSION_MODE:-auto}"
PHASES="${PHASES:-0 1 2 3 4 5 6 7 8}"
STRETCH_PHASES="${STRETCH_PHASES:-8}"           # failure here does not stop the run
ATTEMPTS="${ATTEMPTS:-2}"                       # sessions allowed per phase
RETRY_WAIT_MIN="${RETRY_WAIT_MIN:-20}"          # wait after a failed session (usage window)
PHASE_TIMEOUT_MIN="${PHASE_TIMEOUT_MIN:-100}"   # wall-clock limit per session
GATE_TIMEOUT_MIN="${GATE_TIMEOUT_MIN:-20}"
REVIEWS="${REVIEWS:-/security-review}"          # run once after Phase 7; empty to skip
USE_GOAL="${USE_GOAL:-1}"                       # 1 = use /goal so the session keeps going
PUSH_BRANCH="${PUSH_BRANCH:-0}"                 # 1 = the driver pushes the overnight branch to origin
CLAUDE_BIN="${CLAUDE_BIN:-claude}"
# Headless sessions otherwise stop background subagents 10 minutes after the main turn
# ends, losing half-built cards. The per-session timeout below still caps wall-clock time.
export CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS="${CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS:-0}"

# Per-session caps. Override one with, for example, PHASE_BUDGET_4=12.
declare -A PHASE_BUDGET=( [0]=7 [1]=6 [2]=8 [3]=8 [4]=9 [5]=5 [6]=6 [7]=7 [8]=4 )
declare -A PHASE_TURNS=( [0]=200 [1]=150 [2]=250 [3]=250 [4]=250 [5]=200 [6]=200 [7]=250 [8]=150 )

LOG_DIR="logs/overnight"
LEDGER="$LOG_DIR/ledger.tsv"
LAST_OUT=""
LAST_RC=0
LAST_SUBTYPE=""
LAST_COST=0

# ---- helpers ---------------------------------------------------------------------
log() { printf '%s  %s\n' "$(date '+%F %T')" "$*" | tee -a "$LOG_DIR/driver.log"; }

less_than() { awk -v a="$1" -v b="$2" 'BEGIN { exit !(a < b) }'; }

spent() { awk -F'\t' 'NR > 1 { total += $3 } END { printf "%.2f", total + 0 }' "$LEDGER"; }

seconds_left() { echo $(( DEADLINE_EPOCH - $(date +%s) )); }

is_stretch() { [[ " $STRETCH_PHASES " == *" $1 "* ]]; }

# Reads one field from the result object in a Claude Code JSON output file.
json_field() {
  jq -rs --arg field "$1" '
    [ .[] | if type == "array" then .[] else . end | objects
      | select(has("total_cost_usd") or .type == "result") ]
    | last | .[$field] // empty' "$2" 2>/dev/null
}

# Spend allowed for the next session of a phase: its own cap or what is left, whichever is smaller.
phase_cap() {
  local override="PHASE_BUDGET_$1"
  local want="${!override:-${PHASE_BUDGET[$1]}}"
  awk -v want="$want" -v total="$TOTAL_BUDGET_USD" -v spent="$(spent)" -v reserve="$REPORT_RESERVE_USD" '
    BEGIN { left = total - spent - reserve; printf "%.2f", (want < left) ? want : left }'
}

phase_prompt() {
  local n="$1" note="${2:-}"
  local done_when="Phase $n of plan/BACKLOG.md is finished: every task under the Phase $n heading is ticked, the gate command named in that phase printed GATE PASS in this conversation, the work is committed on the overnight branch, plan/STATE.md is updated, and the file plan/state/phase-$n.done exists. Or the phase is honestly blocked: plan/state/phase-$n.blocked exists and plan/STATE.md explains the blocker."
  local how="To get there, read CLAUDE.md, plan/STATE.md and only the Phase $n section of plan/BACKLOG.md, then follow the phase-runner skill. Do not start any other phase. Running low on budget or turns is not a blocker: commit the working state, update plan/STATE.md and stop without creating the blocked file; the driver starts another session. $note"
  if [[ "$USE_GOAL" == "1" ]]; then
    printf '/goal %s %s Or stop after %s turns.' "$done_when" "$how" "${PHASE_TURNS[$n]}"
  else
    printf 'Work until this is true, then stop. %s %s' "$done_when" "$how"
  fi
}

# Runs one headless session. Records cost and status in the ledger.
run_claude() {
  local label="$1" budget="$2" turns="$3" prompt="$4"
  local limit=$(( PHASE_TIMEOUT_MIN * 60 )) left
  left="$(seconds_left)"
  (( left < limit )) && limit="$left"
  (( limit < 60 )) && limit=60

  LAST_OUT="$LOG_DIR/$label.$(date +%H%M%S).json"
  local args=( -p "$prompt" --model "$MODEL" --permission-mode "$PERMISSION_MODE"
               --output-format json --max-turns "$turns" --max-budget-usd "$budget"
               --name "chatlab-$label" )
  [[ -n "$ADVISOR" ]] && args+=( --advisor "$ADVISOR" )

  timeout --signal=INT --kill-after=120 "${limit}s" \
    "$CLAUDE_BIN" "${args[@]}" </dev/null >"$LAST_OUT" 2>"$LAST_OUT.err"
  LAST_RC=$?

  local cost turns_used is_error
  cost="$(json_field total_cost_usd "$LAST_OUT")"
  turns_used="$(json_field num_turns "$LAST_OUT")"
  is_error="$(json_field is_error "$LAST_OUT")"
  LAST_SUBTYPE="$(json_field subtype "$LAST_OUT")"
  # No readable cost means the session was cut off: assume it used its whole cap.
  [[ -z "$cost" ]] && cost="$budget"
  LAST_COST="$cost"

  printf '%s\t%s\t%s\t%s\t%s\n' "$(date -Is)" "$label" "$cost" "${turns_used:-?}" \
    "exit=$LAST_RC error=${is_error:-unknown} ${LAST_SUBTYPE:-}" >>"$LEDGER"
  log "$label finished: cost \$$cost, turns ${turns_used:-?}, exit $LAST_RC ${LAST_SUBTYPE:-}"
}

# The driver's own check: it does not take the session's word that the gate passed.
gate_passes() {
  local out="$LOG_DIR/gate-phase-$1.log"
  if [[ ! -x scripts/gate.sh ]]; then
    echo "scripts/gate.sh is missing or not executable" >"$out"
    return 1
  fi
  timeout "$(( GATE_TIMEOUT_MIN * 60 ))" ./scripts/gate.sh >"$out" 2>&1
}

# Lets the owner follow progress on GitHub. Only the driver pushes; sessions never do.
push_progress() {
  [[ "$PUSH_BRANCH" == "1" ]] || return 0
  if timeout 120 git push -q origin overnight >>"$LOG_DIR/push.log" 2>&1; then
    log "pushed the overnight branch to origin"
  else
    log "push failed (see $LOG_DIR/push.log); carrying on"
  fi
}

# True when the last session stopped on its own caps: a max_* result, or 90% or more of
# its budget spent. A blocked marker written then is a budget stop, not a real blocker.
ran_out_of_budget() {
  [[ "$LAST_SUBTYPE" == *max_* ]] && return 0
  awk -v cost="$LAST_COST" -v cap="$1" 'BEGIN { exit !(cost >= 0.9 * cap) }'
}

# After a session that failed for a reason other than its own caps, wait: the usual
# cause is a usage window that needs time to reset.
wait_if_transient() {
  [[ "$LAST_RC" -eq 0 ]] && return 0
  [[ "$LAST_SUBTYPE" == *max_* ]] && return 0
  local wait_s=$(( RETRY_WAIT_MIN * 60 ))
  (( $(seconds_left) < wait_s + 900 )) && return 0
  log "session failed (exit $LAST_RC); waiting $RETRY_WAIT_MIN minutes before retrying"
  sleep "$wait_s"
}

# Returns 0 = phase done, 1 = phase not finished, 2 = stop the run (budget, deadline, STOP).
run_phase() {
  local n="$1" note="" attempt cap
  rm -f "plan/state/phase-$n.blocked"

  for (( attempt = 1; attempt <= ATTEMPTS; attempt++ )); do
    if [[ -f STOP ]]; then log "STOP file found"; return 2; fi
    if (( $(seconds_left) < 900 )); then log "deadline reached before phase $n"; return 2; fi
    cap="$(phase_cap "$n")"
    if less_than "$cap" 1; then
      log "budget used up before phase $n (spent \$$(spent) of \$$TOTAL_BUDGET_USD)"
      return 2
    fi

    log "phase $n, session $attempt of $ATTEMPTS: cap \$$cap"
    run_claude "phase-$n-session-$attempt" "$cap" "${PHASE_TURNS[$n]}" "$(phase_prompt "$n" "$note")"

    if [[ -f "plan/state/phase-$n.blocked" ]]; then
      if (( attempt < ATTEMPTS )) && ran_out_of_budget "$cap"; then
        log "phase $n marked blocked after spending \$$LAST_COST of its \$$cap cap; treating it as a budget stop and retrying"
        rm -f "plan/state/phase-$n.blocked"
        note="Your previous session ran out of budget and marked the phase blocked; the driver removed that marker because a budget limit is not a blocker. Continue from plan/STATE.md and the git log; do not start over."
        continue
      fi
      log "phase $n reported a blocker; see plan/STATE.md"
      return 1
    fi

    if [[ -f "plan/state/phase-$n.done" ]]; then
      if gate_passes "$n"; then
        log "phase $n done; the driver's gate re-check passed"
        push_progress
        return 0
      fi
      log "phase $n was marked done but the driver's gate re-check failed"
      rm -f "plan/state/phase-$n.done"
      note="The driver re-ran ./scripts/gate.sh after your last session and it failed. Read the last 40 lines of $LOG_DIR/gate-phase-$n.log and fix that first."
    else
      note="An earlier session ended before this phase was finished. Continue from plan/STATE.md and the git log; do not start over."
      (( attempt < ATTEMPTS )) && wait_if_transient
    fi
  done
  return 1
}

# Optional built-in review commands, run once after the hardening phase. Findings are
# saved for the owner; nothing is changed.
run_reviews() {
  [[ -n "$REVIEWS" && -f plan/state/phase-7.done ]] || return 0
  mkdir -p docs/reviews
  local command name cap
  for command in $REVIEWS; do
    name="${command#/}"
    [[ -s "docs/reviews/$name.md" ]] && continue
    cap="$(awk -v total="$TOTAL_BUDGET_USD" -v spent="$(spent)" -v reserve="$REPORT_RESERVE_USD" '
      BEGIN { left = total - spent - reserve; printf "%.2f", (left < 2) ? left : 2 }')"
    less_than "$cap" 0.5 && { log "no budget left for $command"; return 0; }
    run_claude "review-$name" "$cap" 60 "$command"
    json_field result "$LAST_OUT" >"docs/reviews/$name.md"
  done
}

fallback_report() {
  {
    echo "# Morning report (written by the driver; the report session did not finish)"
    echo
    echo "Spent (list-price estimate): \$$(spent) of \$$TOTAL_BUDGET_USD"
    echo
    echo "## Phases"
    local n
    for n in $PHASES; do
      if [[ -f "plan/state/phase-$n.done" ]]; then echo "- Phase $n: done"
      elif [[ -f "plan/state/phase-$n.blocked" ]]; then echo "- Phase $n: blocked (see plan/STATE.md)"
      else echo "- Phase $n: not finished"; fi
    done
    echo
    echo "## Ledger"
    echo '```'
    cat "$LEDGER"
    echo '```'
    echo
    echo "Read plan/STATE.md next."
  } >MORNING-REPORT.md
}

write_report() {
  local prompt="Write MORNING-REPORT.md in the repository root, at most 120 lines, for the owner who was asleep. Use only: plan/STATE.md, the amendments section of plan/DECISIONS.md, the tick marks in plan/BACKLOG.md, git log --oneline, $LEDGER, the last 20 lines of the newest $LOG_DIR/gate-phase-*.log, and docs/reviews/ if present. Do not run tests, do not change code, do not read source files. Sections: 1. What works now and how to open it, including an SSH tunnel command for the ADR-007 ports. 2. Each phase: done, partial or blocked, with coverage and SonarQube numbers from the logs. 3. Decisions made overnight. 4. Problems, risks, and anything that bent a rule. 5. Spend per phase from the ledger. 6. The next three steps you suggest. Be factual and say plainly what was not verified. Commit the file."
  rm -f MORNING-REPORT.md
  run_claude "report" "$REPORT_RESERVE_USD" 40 "$prompt"
  [[ -s MORNING-REPORT.md ]] || fallback_report
}

# ---- main --------------------------------------------------------------------------
mkdir -p "$LOG_DIR" plan/state plan/cards

exec 9>"$LOG_DIR/.lock"
if ! flock -n 9; then
  echo "Another overnight run is already active in this repository." >&2
  exit 1
fi

./scripts/preflight.sh || exit 1

[[ -f "$LEDGER" ]] || printf 'time\tsession\tcost_usd\tturns\tstatus\n' >"$LEDGER"

START_EPOCH="$(date +%s)"
if [[ "$DEADLINE" == "none" ]]; then
  DEADLINE_EPOCH=$(( START_EPOCH + 7 * 24 * 3600 ))
else
  DEADLINE_EPOCH="$(date -d "today $DEADLINE" +%s)"
  (( DEADLINE_EPOCH <= START_EPOCH )) && DEADLINE_EPOCH="$(date -d "tomorrow $DEADLINE" +%s)"
fi

trap 'log "interrupted"; exit 130' INT TERM

log "run started: budget \$$TOTAL_BUDGET_USD (already spent \$$(spent)), deadline $(date -d "@$DEADLINE_EPOCH" '+%F %R'), model $MODEL"

for n in $PHASES; do
  if [[ -f "plan/state/phase-$n.done" ]]; then
    log "phase $n already done; skipping"
    continue
  fi
  run_phase "$n"
  case $? in
    0) ;;
    2) break ;;
    *) if is_stretch "$n"; then
         log "stretch phase $n not finished; carrying on"
       else
         log "stopping here: phase $n is not finished and later phases build on it"
         break
       fi ;;
  esac
done

run_reviews
write_report
push_progress

log "run finished: spent \$$(spent) of \$$TOTAL_BUDGET_USD. Read MORNING-REPORT.md."
