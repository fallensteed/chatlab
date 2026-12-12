# State (handover between sessions)

Keep this file under 120 lines. Newest phase at the top. Each phase gets at most 15 lines:
what exists now, how to run it, numbers from the last gate, anything the next session must know.

## Current
- Phase: 2 (Identity) built, one manual step left (see Phase 2 section); not yet marked done
- Branch: overnight
- Last gate: `./scripts/gate.sh --full` GATE PASS; coverage contracts, tooling, server, web all 100/100/100; Sonar gate OK, 0 open issues

## Phase 2 Identity: built, smoke open
- Done: P2-2..P2-10 ticked. Server: OIDC code+PKCE (openid-client, jose for ID token signature), sessions in Postgres, CSRF Origin check, audit, /api/me, health, rate limit. Web: app shell, sign-in, storage lint. Docs: docs/sso.md, data-model-servers.md. ADR-017.
- Gate: `./scripts/gate.sh --full` GATE PASS (logs/gate-full-p2.txt); coverage contracts/tooling/web 100/100/100, server 99.71/96.59/99.24; Sonar OK 0 issues. Gatekeeper: accept tests and P2-2..10 PASS.
- OPEN (P2-1, gatekeeper MUST FIX): `./scripts/dev.sh up keycloak` now starts and serves realm `chatlab` discovery on 127.0.0.1:19080 (fixed realm file mode). Still to do by hand: sign in as alice (app admin) and bob via Vite 127.0.0.1:15173 with APP_ADMIN_SUBJECTS set, and record whether the Secure cookie works on http://127.0.0.1. FINDING: apps/server has no run script (only test/typecheck; bin/serve.ts needs a TS runner), so the server cannot be started for the smoke yet; add a `dev` script (e.g. node --import tsx, check licence/store) first, serving on 127.0.0.1:13000 (Vite proxy target). Then rerun gate, tick P2-1, create plan/state/phase-2.done.
- Owner notes: sign-out ends only the Chatlab session (Keycloak session stays); expired sessions/login attempts are not swept until a job runner exists (Phase 5); docs/sso.md steps unverified against vendor docs.

## Phase 1 Design pass: complete
- Done: reference notes, docs/ (architecture, data-model, workflows, events, permissions, api, threat-model, ui-system, screens), `packages/contracts` (zod, 100% coverage), `apps/web/src/styles/tokens.css`. Private channels (P1-8) ruled in ADR-015 items 1-13; all 3 advisor consultations used.
- Gate (fast): GATE PASS; contracts, tooling, server, web all 100/100/100. Gatekeeper round 1 fixed (doc length, audit dependency, STATE).
- Next phase must know: docs/data-model.md is at 249 of 250 lines (split before the next schema change); architecture Mermaid blocks unrendered; contracts choices not in docs (serverVisibility public|invite_only, authLogin returnTo optional, upload sizeBytes max checked server-side, typingStarted seq null) should be confirmed in Phase 2/3.
- Channels have no `position`; clients use channel.list order, channelOrderChanged triggers a refetch.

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
