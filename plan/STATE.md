# State (handover between sessions)

Keep this file under 120 lines. Newest phase at the top. Each phase gets at most 15 lines:
what exists now, how to run it, numbers from the last gate, anything the next session must know.

## Current
- Phase: 7 done; 6 done; 5 done; 4 done; Phase 3 done; open owner item (Phase 2): real-browser Secure-cookie check on http://127.0.0.1
- Branch: overnight
- Last gate: `./scripts/gate.sh --full` GATE PASS for Phase 7

## Phase 7 Delivery hardening: done
- Done: P7-C1..C8 (cards plan/cards/phase-7.md, ADR-022). Image: `scripts/gate-steps/image-build.sh`, Containerfile (distroless debian13, nonroot, Trivy 0 HIGH/CRITICAL), SBOM docs/sbom/. Chart deploy/helm/chatlab (helm-lint, manifests steps). Smoke: `./scripts/e2e.sh` (Playwright, passes; Secure cookie on http://127.0.0.1 confirmed, Phase 2 owner item closed). Docs: README.md, docs/operations.md, docs/testing.md.
- Gate: `./scripts/gate.sh --full` GATE PASS (logs/gate-full-p7d.txt); coverage server 99.46/95.44/99.25, web 99.35/96.15/98.65, contracts/tooling 100; Sonar OK 0 issues, 0 hotspots.
- Needs owner sign-off (docs/security-exceptions.md): SE-1 rate limits multiply by replica count, SE-3 no upload byte quota, SE-6 long session defaults (12 h idle, 7 d absolute), SE-7 remaining uncovered review areas (S3 download headers, audit client address, servers-module invite/role/ban routes). Unfixed, listed, no owner action: SE-2 upload object not re-checked after complete (ETag), SE-4 content type not sniffed, SE-5 app-admin flag read only at sign-in, SE-8 isSessionUsable ignores user.status. Review #9 (DB error logging) fixed. Review: plan/security-review-p7.md.
- Driver gate failure fixed: one DB test hit the 5 s default under full-suite load; server vitest test/hook timeouts now 30 s. Re-gated: logs/gate-full-p7e.txt GATE PASS.
- Gatekeeper round 1 fixed (security review finished, #9 log leak fixed, e2e re-run on HEAD: logs/e2e/run.log). image.test.sh and docs.test.sh are not in gate.sh; run by hand.
- Notes: chart pins Kubernetes 1.31.0 and TRUST_PROXY=true; DNS egress allows any destination; migration Job egress not restricted; apps/web has no `dev` script (README uses vite exec); helm/kubeconform/playwright run as pinned containers; e2e needs the chatlab podman store.

## Phase 6 Administration: done
- Done: P6-C1..C8 (schema, chatlab_app least-privilege role, member/ban/role routes, audit reads with private-channel filter, app admin module, web server settings tabs, web /admin screens, privilege and audit coverage tests). Cards: plan/cards/phase-6.md; ADR-021.
- Gate: `./scripts/gate.sh --full` GATE PASS (logs/gate-full-p6.txt); coverage server 99.45/95.34/99.23, web 99.35/96.15/98.65, contracts/tooling 100; Sonar OK 0 issues.
- Gatekeeper: one MUST FIX (role change keeps session test) fixed in a82f0d2. Needs owner: role change does not revoke sessions (ADR-021 item 4, confirmed 2026-12-12); Create-server button stays visible to everyone; Users tab has no empty-state test (caller is always listed); no hands-on browser try of the admin screens; ban list sorts by membership.updated_at while docs/api.md says by id.

## Phase 5 Files: done
- Done: P5-C1..C8 (SeaweedFS dev store, upload table + migration 0003/0004, ObjectStore port + S3/memory adapters, upload routes + CSP, attachments on messages, job runner with upload-expiry/event-prune/session-cleanup, web composer attach/progress/chips/in-memory preview). Cards: plan/cards/phase-5.md; ADR-020.
- Gate: `./scripts/gate.sh --full` GATE PASS; coverage server 99.33/95.52/99.13, web 99.51/95.51/98.9, contracts/tooling 100; Sonar OK 0 issues.
- Owner: tslib (0BSD, via aws-sdk) added as ADR-010 named exception, needs approval. Each image preview writes an upload.read audit entry. Pending-upload cap is count-then-insert (slight overshoot under concurrency). No hands-on browser/HTTP smoke test of Blob-URL previews against the CSP. Migration 0004 relaxed message body CHECK (NULL allowed with attachments).

## Phase 4 Messaging and realtime: done (C8 typing/presence skipped, optional)
- Done: P4-C1..C7 (schema, RealtimeBus memory+pg, messages, read state/rate limits, WebSocket gateway with resume, access loss, web timeline/composer/badges, shell-level socket). Cards: plan/cards/phase-4.md; ADR-019.
- Gate: `./scripts/gate.sh --full` GATE PASS (logs/gate-full-p4.txt); coverage server 99.32/95.3/99.11, web 99.71/96.15/99.02, contracts/tooling 100; Sonar OK 0 issues.
- Notes: gateway silent-socket close can take up to 90 s (card says 75 s); replay test takes ~16 s alone (timeout 90 s); no HTTP route yet for member remove/ban; docs/data-model-servers.md message state check is weaker than the migration (amend); main.ts has uncovered lambdas to check.

## Phase 3 Servers, rooms, roles: done
- Done: P3-C1..C8 (resolver, schema, servers, membership+invites, channels, private channel members, web, isolation tests). Server migrates at start. Web: rail, create/join/invite accept, channel list, General settings. ADR-018 scope cuts: no Tabs/other settings tabs, no members step after private create, no reorder UI, no events.
- Gate: `./scripts/gate.sh --full` GATE PASS (logs/gate-full-p3.txt); coverage contracts/tooling 100/100/100, server 99.64/96.37/99.32, web 99.78/97.81/98.98; Sonar OK 0 issues. Gatekeeper round 1 fixed (reorder leak test, hook test; ADR-018 item 10).
- Notes: eslint module boundaries now cover servers/channels and apply to `src/modules` only (tests may import adapters). Moderators see NoPermission on settings (no Invites tab). Web first-channel redirect not checked in a real browser. A race in the channel-loading web test was fixed.

## Phase 2 Identity: done
- Done: P2-2..P2-10 ticked. Server: OIDC code+PKCE (openid-client, jose for ID token signature), sessions in Postgres, CSRF Origin check, audit, /api/me, health, rate limit. Web: app shell, sign-in, storage lint. Docs: docs/sso.md, data-model-servers.md. ADR-017.
- Gate: `./scripts/gate.sh --full` GATE PASS (logs/gate-full-p2.txt); coverage contracts/tooling/web 100/100/100, server 99.71/96.59/99.24; Sonar OK 0 issues. Gatekeeper: accept tests and P2-2..10 PASS.
- P2-1 smoke PASSED (curl, code flow): `pnpm --filter @chatlab/server dev` (tsx, server on 127.0.0.1:13000) with APP_ADMIN_CLAIM=groups, APP_ADMIN_CLAIM_VALUE=chatlab-admins. alice: /api/me isAppAdmin true; bob: false. Cookies are `HttpOnly; Secure; SameSite=Lax` (session Max-Age 604800); curl does not resend Secure cookies over http, so they were replayed by hand. A real-browser check of Secure cookies on http://127.0.0.1 was NOT done (browsers usually treat 127.0.0.1 as secure; unverified). Fixed: realm import defined only `groups`, so openid/profile/email scopes were rejected (invalid_scope); mapper now sits on the client. Gaps found: server does not run migrations at start (applied once by hand via applyMigrations); Vite not exercised (callback hit 13000 directly).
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
