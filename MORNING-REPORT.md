# Morning report

Built only from `plan/STATE.md`, the amendments in `plan/DECISIONS.md`, BACKLOG tick marks,
`git log`, `logs/overnight/ledger.tsv`, the tail of `gate-phase-0.log` and the driver log.
I did not run tests or the gate, and I did not read source. Every number below is copied
from a log, not re-measured.

## 1. What works now, and how to open it
- There is no product yet. Phase 0 (tooling, gate, services) is done. Phase 1 produced
  design documents only (`docs/architecture.md`, `data-model`, `workflows`, `permissions`,
  `events`, `api`, `threat-model`). No sign-in, chat or UI exists.
- Services, per STATE: `./scripts/dev.sh up|down|status` starts PostgreSQL.
  `./scripts/sonar.sh up|scan|report|down` runs SonarQube. Credentials are in `.env.local`.
- Gate: `./scripts/gate.sh` (fast) or `--full` (adds SonarQube and Trivy). Logs are in
  `logs/gate/`. How-to is in `docs/README.md`.
- All services bind to 127.0.0.1 only (ADR-007). From your laptop, tunnel the ports you need:

```
ssh -N \
  -L 19000:127.0.0.1:19000 -L 15432:127.0.0.1:15432 \
  -L 13000:127.0.0.1:13000 -L 15173:127.0.0.1:15173 \
  -L 19080:127.0.0.1:19080 -L 19333:127.0.0.1:19333 \
  <your-user>@<this-host>
```
  Ports: API 13000, web 15173, PostgreSQL 15432, SonarQube 19000, Keycloak 19080, S3 19333.
  Only PostgreSQL and SonarQube can exist today, and only if started. The others have
  nothing behind them yet. Then open http://127.0.0.1:19000 for SonarQube.
- Not verified: whether any service is running right now. I did not check.

## 2. Phases
| Phase | Status | Evidence |
| --- | --- | --- |
| 0 Bootstrap | **Done** | P0-1..P0-9 ticked. Commit `e247698` "gatekeeper PASS". |
| 1 Design | **Partial, blocked on budget** | P1-1, P1-2, P1-3, P1-5 ticked. P1-4, P1-6, P1-7 not. |
| 2 to 7 | **Not started** | No tick marks. The driver stopped because later phases build on Phase 1. |

- Phase 0 numbers. `gate-phase-0.log` ends `GATE PASS`. Format, lint, typecheck, test,
  secrets, audit and licences all PASS. Coverage (lines/branches/functions): contracts,
  tooling, server and web each 100/100/100. SonarQube: STATE records "Sonar gate OK, 0 open
  issues" from the `--full` gate. The phase-0 log tail is the fast gate, so it shows no
  Sonar line. I did not see the Sonar report itself.
- Phase 1 numbers. STATE says the fast gate passed on the docs-only state. There is no
  `gate-phase-1.log`, so I could not confirm it. Coverage is not meaningful, because no code
  was added. No SonarQube run for Phase 1.
- Phase 1 not done: contracts package (P1-4), UI system and tokens (P1-6), gatekeeper
  check (P1-7), simplifier pass, final gate.
- Phase 1 commits: `f445e8f`, `7e678b0`, `c07c9da`, `3bb4591`.
- `docs/reviews/` does not exist, so there is no independent review of Phase 1.

## 3. Decisions made overnight (DECISIONS.md amendments)
- Owner, earlier: data moved to `/srv/local` (ADR-012) because the system drive had 11 GB free.
- ADR-010: named exception for `argparse` (Python-2.0), a dev-only transitive dependency of
  eslint. Marked "for human review".
- ADR-013: two historic gitleaks false positives ignored by fingerprint. For review.
- ADR-003 clarified: module layout, acyclic module order, in-process jobs under an advisory lock.
- ADR-005 clarified: session cookie holds a random id and only its SHA-256 is stored.
  `Origin` is checked on state-changing requests and on the WebSocket upgrade.
- ADR-015 and ADR-016 added: every member reads every channel (no private channels); app admin
  cannot read server content. ADR-016 is the realtime sequencing design and carries the advisor's conditions.
- Advisor consultation 1 of 3 for Phase 1 was used and approved ADR-015/016 with conditions.
- ADR-014 is mentioned in STATE and git log (Phase 0 review). I did not read its text.

## 4. Problems, risks, and anything that bent a rule
- **Rule 3 (never push):** `driver.log` says "pushed the overnight branch to origin" after
  phase 0 (`logs/overnight/push.log` exists). The driver script did it, not an agent
  session. It still contradicts the written rule. Check what the remote is and what went there.
  I did not read `push.log`.
- **Budget:** Phase 1 session 1 hit its USD cap ($5.90 of $6.00) after 31 turns. It stopped
  with design work unfinished.
- **STATE.md is stale:** it says P1-5 (threat model) is not done and C1-C4 are not ticked.
  BACKLOG and git show P1-1..P1-3 and P1-5 ticked. Trust git.
- **Marker file:** `plan/state/phase-1.blocked` must be deleted before resuming (per STATE).
- **Unresolved rulings** from the data-workflow-designer:
  - LoginAttempt cookie vs ADR-005
  - ServerCreationPolicy port and module order
  - new entities LoginAttempt and ReadState
  - the `<frame>Frame` naming
- **Open owner questions:**
  - Approve the LGPL-3.0 dev-only `eslint-plugin-sonarjs` exception (ADR-008 requires it).
  - Confirm no private channels (ADR-015).
  - `sonar.sh` does not re-check conditions on an existing quality gate.
- **Unverified:**
  - The 3 Mermaid diagrams in `docs/architecture.md` were never rendered.
  - Keycloak behaviour is unchecked until P2-8.
  - 8 reference sources were studied and the rest deferred.
  - No gatekeeper has reviewed Phase 1.
- SonarQube may still be running. Stop it with `./scripts/sonar.sh down` if memory is tight.

## 5. Spend (ledger.tsv)
| Phase | Session | USD | Turns |
| --- | --- | --- | --- |
| 0 | 1 | 1.75 | 2 |
| 0 | 2 | 1.16 | 2 |
| 1 | 1 | 5.90 | 31 |
| **Total** | | **8.81** | 35 |

Phase 0 cost $2.91. Phase 1 so far cost $5.90. The ledger has no row for the final
report session (`report.065309.json`).

## 6. Suggested next three steps
1. Review the push to origin and answer the open questions: ADR-010 LGPL exception, private
   channels, and the four designer rulings. Then delete `plan/state/phase-1.blocked`.
2. Fix STATE.md to match the ticks. Raise the Phase 1 budget (the remaining cards need
   about the same again), then resume at P1-4 (contracts), then P1-6 (UI system).
3. Finish P1-7 with the gatekeeper, run `./scripts/gate.sh --full` and record Sonar
   numbers for Phase 1. Only then start Phase 2.
