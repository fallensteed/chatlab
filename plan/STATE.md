# State (handover between sessions)

Keep this file under 120 lines. Newest phase at the top. Each phase gets at most 15 lines:
what exists now, how to run it, numbers from the last gate, anything the next session must know.

## Current
- Phase: 0 (Bootstrap) complete, gatekeeper round 1 fixed (ADR-014)
- Branch: overnight
- Last gate: `./scripts/gate.sh --full` GATE PASS; coverage contracts, tooling, server, web all 100/100/100; Sonar gate OK, 0 open issues

## Phase 1 BLOCKED (session USD budget exhausted)
- Done and committed: C1 (reference notes, 8 sources, rest deferred), C2 (docs/architecture.md, ADR-015/016, advisor consultation 1 of 3 recorded), C3+C4 (docs/data-model, workflows, permissions, events, api).
- Gate (fast) PASS on current docs-only state. P1-1..P1-3 ticked. Not done: C5 contracts package (P1-4), C6 threat model (P1-5), C7 UI system and tokens.css (P1-6), C8 gatekeeper (P1-7), simplifier, final gate.
- Rulings from data-workflow-designer: SETTLED in P1-8 step 1 (ADR-015 P1-8 rulings, ADR-005 and ADR-016 amendments). Private-channel ruling recorded in ADR-015; advisor consultation 2 of 3 used. Docs not yet updated (P1-8 steps 2-3).
- Next session: start with P1-8 (private channels, owner decision 2026-12-12), then card C5 (P1-4), C7 (P1-6), C8 (P1-7). The blocker was the session budget only; the owner removes plan/state/phase-1.blocked before resuming. Cards C1-C4 not yet ticked in BACKLOG.

## Toolchain (P0-1)
- Node v22.24.0 (tarball in tools/node-v22.24.0-linux-x64, linked in tools/bin), pnpm 12.29.0 via corepack.
- pnpm store: /srv/local/chatlab-data/cache/pnpm-store (needs pnpm_config_store_dir, set in scripts/env.sh).

## Phase 0 summary
- Services: `./scripts/dev.sh up|down|status` (Postgres 127.0.0.1, ADR-007). SonarQube: `./scripts/sonar.sh up|scan|report|down` on 127.0.0.1:19000; credentials in `.env.local`.
- Gate: `./scripts/gate.sh` (fast) or `--full` (adds sonar, trivy-fs); logs in `logs/gate/`. See `docs/README.md`.
- Gate test step now also reads `apps/*` coverage (was only `packages/*`).
- ADR-013: two historic gitleaks false positives ignored by fingerprint.
- Stop SonarQube (`./scripts/sonar.sh down`) after a full gate if memory is tight.

## Open questions for the owner
- ANSWERED 2026-12-12 (owner): ADR-010 exception for `eslint-plugin-sonarjs` confirmed; `argparse` accepted.
- `sonar.sh` sets quality-gate conditions only when it creates the gate; it does not re-check an existing gate.

- ANSWERED 2026-12-12 (owner): private channels ARE required. ADR-015 amended; new task P1-8 updates the documents.
- ADR-015: app admin has no access to server content, only audited `app.*` actions. Phase 6 app admin screens must not show messages.
- `docs/architecture.md` Mermaid blocks (3) have not been rendered or parser-checked; no Mermaid tool is installed.

## Blockers
(none yet)
