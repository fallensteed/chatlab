# State (handover between sessions)

Keep this file under 120 lines. Newest phase at the top. Each phase gets at most 15 lines:
what exists now, how to run it, numbers from the last gate, anything the next session must know.

## Current
- Phase: 0 (Bootstrap) complete, gatekeeper round 1 fixed (ADR-014)
- Branch: overnight
- Last gate: `./scripts/gate.sh --full` GATE PASS; coverage contracts, tooling, server, web all 100/100/100; Sonar gate OK, 0 open issues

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
- Confirm ADR-010 exception for LGPL-3.0 dev-only `eslint-plugin-sonarjs` (required by ADR-008).
- `sonar.sh` sets quality-gate conditions only when it creates the gate; it does not re-check an existing gate.

## Blockers
(none yet)
