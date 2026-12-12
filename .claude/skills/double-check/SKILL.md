---
name: double-check
description: Evidence-based verification before any task or phase is called done. Use for gatekeeper verdicts and before any agent reports success.
---

# Double-check

Rule: say "done" only for what you have just seen proven. Memory of an earlier run is not
evidence.

## Steps
1. **List the claims.** Every task and acceptance line in the phase, every "Behaviour"
   line on its cards.
2. **Find the evidence for each.** A named test that asserts it, or a command whose
   output shows it. Open the test and confirm it really asserts the behaviour.
3. **Run the gate fresh.** Read the numbers from its output and from
   `logs/gate/coverage-summary.txt`. Do not accept numbers quoted by a worker.
4. **Read the diff for the phase** (`git diff --stat`, then the risky files only):
   - a route without an authorisation check, or with one that defaults to allow
   - input used before validation
   - errors caught and ignored
   - secrets, tokens, real hostnames or personal data in code, tests or logs
   - leftover debug output, TODO, skipped or focused tests
   - browser storage use in the web client
   - a new dependency: maintained, permissive licence, actually needed
5. **Look for cheating.** Changes to thresholds, coverage excludes, lint config, Sonar
   settings, suppression comments, `skip`. Each needs a `plan/DECISIONS.md` entry.
6. **Try it once.** Where the phase added something a person can use, exercise the main
   path through the real interface (an HTTP call or the smoke test) and one refusal path.
7. **Check the handover.** `plan/STATE.md` matches reality; documents changed by the phase
   still agree with the code.

## Verdict
- PASS only if every claim has evidence and steps 3 to 5 found nothing.
- Otherwise FAIL with a numbered MUST FIX list: what, where, how to prove it is fixed.
- Report honestly when something could not be checked, and why.
