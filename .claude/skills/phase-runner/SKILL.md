---
name: phase-runner
description: The procedure the main session follows to run one backlog phase from start to finish. Use at the start of every phase session.
---

# Run one phase

You are the orchestrator. You coordinate and verify; workers do the building. Keep your
own context small: you hold card titles and short summaries, never file contents.

## 1. Orient (cheap)
- Read `plan/STATE.md` and only your phase's section of `plan/BACKLOG.md`.
- Run `git status --short` and `git log --oneline -5`. If a previous session left work in
  progress, continue it; do not start over.
- Run `./scripts/dev.sh up` if the phase needs services.

## 2. Plan
- If `plan/cards/phase-N.md` does not exist, ask the **architect** for it (Phase 0 uses the
  backlog tasks as cards).
- Skim the card titles. Do not rewrite the cards.

## 3. Build, card by card
For each card, in order:
1. Delegate to the worker named on the card. The prompt is: the card's id, the path to
   the cards file, and "follow your instructions". Nothing else.
2. Read the worker's summary. If it reports a design problem, ask the architect for a
   ruling (at most 12 lines) and re-issue the card once.
3. Tick the card in the cards file.

After every 3 cards and after the last one:
- **simplifier** on the range since the last simplify.
- **test-engineer** if any package is under 95% (read the coverage summary file).
- Commit with a conventional message that names the cards.

## 4. Gate
- Run the gate named in the phase (`./scripts/gate.sh` or `--full`).
- On `GATE FAIL`, send the failing step to **scan-fixer** (or the implementer for test
  failures). At most 3 rounds. Still failing: consult the advisor once, then either fix
  or mark the phase blocked.

## 5. Double-check
- Ask the **gatekeeper** for a verdict on the phase.
- `FAIL`: fix exactly the MUST FIX items through the right worker, re-run the gate, ask
  again. At most 2 rounds, then consult the advisor once.

## 6. Close
- Tick the phase's tasks in `plan/BACKLOG.md`.
- Update `plan/STATE.md` (at most 15 lines for this phase): what exists, how to run it,
  gate numbers (coverage per package, Sonar status), open questions for the owner.
- Commit. Then create the marker file `plan/state/phase-N.done` and commit that too.
- Stop. Do not begin the next phase.

## If blocked
The same problem defeated three attempts, or a hard rule in `CLAUDE.md` would have to be
broken: write the blocker and what was tried to `plan/STATE.md`, commit the working state,
create `plan/state/phase-N.blocked`, and stop.
Running low on budget or turns is never a blocker: commit, update `plan/STATE.md` and
stop without the blocked file. The driver starts a fresh session that continues.

## Advisor use
Consult the advisor only for a major or hard-to-reverse decision or a failure that
survived the loops above. At most 2 consultations per phase (3 in Phase 1). Put the
question in 5 lines and record the outcome in `plan/DECISIONS.md`.
