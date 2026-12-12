# Morning report (overnight branch, 2026-12-12)

Sources only: `plan/STATE.md`, DECISIONS amendments, BACKLOG ticks, `git log`, `logs/overnight/ledger.tsv`,
the tail of `logs/overnight/gate-phase-5.log`. `docs/reviews/` does not exist. I ran no tests and read no
source. Anything below that says "per STATE" is a claim by an earlier session that I did not re-check.

## 1. What works now and how to open it
Phases 0 to 5 are marked done (82 commits). Per STATE: OIDC sign-in (Keycloak dev realm), servers,
channels, roles, private channels, messages with realtime over WebSocket, file attachments (S3-compatible
store), admin work from Phase 6 only partly (see section 2).

Start (on the host, per STATE and docs/README.md; I did not check what is running now):
- `./scripts/dev.sh up` starts the dev services (Postgres, Keycloak, SeaweedFS). `./scripts/dev.sh status` shows them.
- API server: `pnpm --filter @chatlab/server dev` (127.0.0.1:13000). Web dev server: port 15173.
  The exact web start command is not in STATE. Look in `docs/README.md`.
- SonarQube: `./scripts/sonar.sh up`, then 127.0.0.1:19000. Credentials are in `.env.local`.

Ports (ADR-007, all bound to 127.0.0.1 on the host):
API 13000, web 15173, Postgres 15432, SonarQube 19000, Keycloak 19080, S3 store 19333.

SSH tunnel from your laptop (replace user and host):
`ssh -N -L 15173:127.0.0.1:15173 -L 13000:127.0.0.1:13000 -L 19080:127.0.0.1:19080 -L 19000:127.0.0.1:19000 -L 19333:127.0.0.1:19333 -L 15432:127.0.0.1:15432 USER@HOST`
Then open http://127.0.0.1:15173. Keep the local ports equal to the remote ones: the OIDC redirect URI
and the Keycloak issuer URL are fixed to these values. Test users per STATE: alice (app admin) and bob.
Postgres and S3 tunnels are only needed for debugging.

Not verified: that the web dev server, API and Keycloak work together in a real browser. STATE says
Vite was not exercised in the Phase 2 smoke test (the callback went straight to port 13000), and the
Secure-cookie behaviour on http://127.0.0.1 in a real browser is an open owner item. Blob-URL image
previews against the CSP were also never tried by hand.

## 2. Phases
| Phase | Status | Coverage (lines/branches/functions) | SonarQube |
| --- | --- | --- | --- |
| 0 Toolchain, gate, services | done | not stated | not stated |
| 1 Design pass | done | contracts, tooling, server, web all 100/100/100 (fast gate, per STATE) | not stated |
| 2 Identity | done | contracts/tooling/web 100; server 99.71/96.59/99.24 (per STATE) | OK, 0 issues (per STATE) |
| 3 Servers, rooms, roles | done | server 99.64/96.37/99.32; web 99.78/97.81/98.98; others 100 (per STATE) | OK, 0 issues (per STATE) |
| 4 Messaging, realtime | done, C8 (typing, presence) skipped | server 99.32/95.3/99.11; web 99.71/96.15/99.02 (per STATE) | OK, 0 issues (per STATE) |
| 5 Files | done | server 99.33/95.52/99.13; web 99.51/95.51/98.9; contracts, tooling 100 (confirmed in gate-phase-5.log) | OK, 0 issues (per STATE only; the phase-5 log tail has no Sonar line) |
| 6 Administration | partial: C1, C2, C3 of 8 done | no gate run since C1 | not run |
| 7 Hardening, image, chart | not started | | |
| 8 Mobile | not started | | |

Phase 5 log tail: format, lint, typecheck, test, secrets, audit, licences all PASS, then `GATE PASS`.
That tail is the fast gate, so Sonar and Trivy are not in it. I did not open the earlier gate logs.

Phase 6 detail (STATE and git log):
- C1 schema, `app_setting`, `audit_entry.channel_id`, a `chatlab_app` database role, migrations 0005/0006:
  card tests pass, but the full gate has NOT been run on it. Migrations, config, dev.sh and test
  support all changed.
- C2 member role change, unban, ban list routes: committed. Ban list sorts by `membership.updated_at`, while
  docs/api.md says by id. The test that subscriptions close on remove was not newly added.
- C3 audit reads with private-channel filter: committed. Missing: the writer test that private-channel
  entries hold no name, topic or filename.
- C4 to C8 not started. BACKLOG P6-1 to P6-8 are all still unticked, so the tick marks lag the cards.
  Sessions ended on budget ("session 1 ran low on budget").
- Because of the above, the app-admin routes and screens do not exist yet. Treat Phase 6 as unproven.

## 3. Decisions made overnight
Amendments section of DECISIONS.md (all dated 2026-12-12):
- Owner: code and data moved to `/srv/local/chatlab` and `/srv/local/chatlab-data` (ADR-012) because the
  system drive had 11 GB free. ADR-007 now names the chatlab-only podman store and subnet 10.89.250.0/24.
- Owner: ADR-010 exceptions confirmed for `eslint-plugin-sonarjs` (LGPL-3.0, dev only) and `argparse`.
- Owner: private channels are required (ADR-015 amended, P1-8 added).
- Architect: ADR-010 got a named-exception table (`argparse`). Marked "for human review".
- Architect: ADR-003 clarified (module layout, acyclic module order, jobs under an advisory lock).
  ADR-005 clarified (cookie holds a random 256-bit id, only its SHA-256 is stored). ADR-015 and ADR-016 added.
  Advisor consultation 1 of 3 for Phase 1 is recorded there.
- ADR-017 to ADR-021 exist for Phases 2 to 6 (git log). I did not read the ADR bodies beyond what STATE
  says. ADR-018 cut scope (no extra settings tabs, no reorder UI).

## 4. Problems, risks, rule bends
Needs your decision:
- ADR-021 item 4 says a role change does NOT revoke sessions, but BACKLOG P6-6 says it does. Unresolved.
- `tslib` (0BSD, pulled in by the AWS SDK) was added as a named ADR-010 exception. It needs your approval.
- Create-server button stays visible to everyone, which differs from docs/screens.md.

Open risks:
- Phase 4 session 1 ended with exit=124 (timeout) after 45 turns. Phase 4 was later finished and gated.
- Gateway silent-socket close can take up to 90 s (card says 75 s). The replay test takes about 16 s alone.
- `main.ts` has uncovered lambdas to check (Phase 4 note).
- Pending-upload cap is count-then-insert, so it can overshoot under concurrent requests.
- Each image preview writes an `upload.read` audit entry.
- Migration 0004 relaxed the message body CHECK (NULL allowed with attachments). The Phase 4 data-model doc is weaker than its migration.
- Server does not sweep expired sessions until the job runner (added in Phase 5; per STATE only).
- Sign-out ends the Chatlab session only; the Keycloak session stays.
- `docs/sso.md` steps are unverified against vendor docs. Authentik was never tried. Keycloak specifics were checked once in P2-1.
- Three Mermaid blocks in `docs/architecture.md` were never rendered.
- `sonar.sh` sets quality-gate conditions only when it creates the gate and does not re-check an existing one.
- `docs/data-model.md` was at 249 of 250 lines after Phase 1. Whether it was split later is not in STATE.
- Moderators see NoPermission on settings. The web first-channel redirect was not checked in a browser.
- ADR-015: app admin has no access to server content. Phase 6 screens must not show messages.

Rules: I found no sign in my sources that a hard rule was broken (no push, no remote, no sudo). That is
absence of evidence, not a check; I did not audit the repository or podman. The one real bend is
process: C1 was committed as `wip ... (unverified)` before its tests passed, then fixed in the next commit.
The working tree shows `MORNING-REPORT.md` as deleted. This file replaces the committed one.

## 5. Spend per phase (ledger.tsv, USD)
| Phase | Sessions | Cost |
| --- | --- | --- |
| 0 | 2 | 2.91 |
| 1 | 2 | 15.00 |
| 2 | 1 | 7.66 |
| 3 | 2 | 10.03 |
| 4 | 2 | 9.29 |
| 5 | 2 | 7.23 |
| 6 | 1 | 5.23 |
| report (earlier morning report) | 1 | 0.16 |
| Total | 13 | 57.52 |

The ledger has no row for the report run that left `logs/overnight/report.151545.json`. The ledger
status column says "success" for every row, including the exit=124 row, so it is not a reliable
success signal. Phase 1 is the largest cost, with one 2-turn session at 9.10.

## 6. Suggested next three steps
1. Bring up the stack and run `./scripts/gate.sh` (then `--full`) on the current branch to learn whether
   Phase 6 C1 to C3 are green. Fix the two known gaps in C3 and C2 (private-entry writer test, ban sort order doc).
2. Decide the ADR-021 versus P6-6 session-revocation conflict, and approve or reject `tslib`. Then
   finish Phase 6 C4 to C8 and tick P6-1 to P6-8.
3. Do a hands-on browser pass through the tunnel: sign in as alice and bob, create a server, a private
   channel, send messages and an image. This closes the Secure-cookie, Vite and CSP preview gaps before Phase 7 starts.
