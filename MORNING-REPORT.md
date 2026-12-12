# Morning report: overnight run, 2026-12-12

Sources: plan/STATE.md, DECISIONS.md amendments, BACKLOG.md ticks, git log, logs/overnight/ledger.tsv,
logs/overnight/gate-phase-*.log, driver.log. No tests were run and no code was read to write this.
`docs/reviews/` does not exist.

**Short version:** Phases 0 to 5 are done and each ended with GATE PASS. Phase 6 (Administration)
is partly done. The driver stopped after its 2 sessions ("phase 6 is not finished"). Phases 7 and 8
were not started. Total spend $60.65.

## 1. What works now and how to open it
Working: OIDC sign-in (Keycloak dev realm), sessions, servers, invites, channels (public and
private), messages with realtime WebSocket and resume, unread counts, file attachments via S3,
and (server side) admin routes. Web: rail, channel list, timeline, composer, attachments, server settings.

Start (per STATE and docs/README.md; I did NOT run any of this):
1. `./scripts/dev.sh up` (Postgres, Keycloak, S3 store; `status` to check).
2. `pnpm --filter @chatlab/server dev` with `APP_ADMIN_CLAIM=groups` and
   `APP_ADMIN_CLAIM_VALUE=chatlab-admins` (server on 13000, applies migrations at start).
   Phase 6 needs `DATABASE_MIGRATION_URL` (owner role) as well as `DATABASE_URL`; see section 4.
3. Web dev server on 15173 (command not in my sources; see `docs/README.md`).

ADR-007 ports (all bound to 127.0.0.1 on the server): API 13000, web 15173, Postgres 15432,
SonarQube 19000, Keycloak 19080, S3 store 19333.

SSH tunnel from your laptop (replace the host):
`ssh -N -L 15173:127.0.0.1:15173 -L 13000:127.0.0.1:13000 -L 19080:127.0.0.1:19080 user@host`
Then open http://127.0.0.1:15173. Keycloak (19080) must be tunnelled because the browser is
redirected to it. Add `-L 19000:127.0.0.1:19000` for SonarQube and `-L 19333:127.0.0.1:19333`
if the browser must reach the S3 store for uploads (presigned URLs; not confirmed). Test users
alice and bob are in the Keycloak dev realm (STATE phase 2).

## 2. Phases
| Phase | Status | Gate and coverage (lines/branches/functions) | Sonar |
| --- | --- | --- | --- |
| 0 Bootstrap | done | GATE PASS; all four packages 100/100/100 | not in logs |
| 1 Design | done | GATE PASS; all 100/100/100 | not in logs |
| 2 Identity | done | GATE PASS; server 99.71/96.59/99.24, others 100 | OK, 0 issues (STATE) |
| 3 Servers, roles | done | GATE PASS; server 99.64/96.37/99.32, web 99.78/98.17/98.98 | OK, 0 issues (STATE) |
| 4 Messaging | done (typing/presence skipped, optional) | GATE PASS; server 99.32/95.31/99.11, web 99.71/96.15/99.02 | OK, 0 issues (STATE) |
| 5 Files | done | GATE PASS; server 99.33/95.52/99.13, web 99.51/95.51/98.90 | OK, 0 issues (STATE) |
| 6 Administration | PARTIAL | no gate run for Phase 6 | no scan |
| 7 Delivery, 8 Mobile | not started | | |

Notes on the numbers: contracts and tooling are 100/100/100 in every log. The `gate-phase-N.log`
files show the fast gate (no Sonar line). Sonar results come from STATE, which says full gates
passed for phases 2 to 5; I did not open Sonar. Phase 3 web branches are 98.17 in the log and
97.81 in STATE; I used the log. Phase 4 and 5 branch coverage is only just above the 95% bar.

Phase 6 detail (from `git log`, backlog ticks are all still empty):
- Committed: cards and ADR-021 (d974d90); C1 schema, `app_setting`, audit `channel_id`, `chatlab_app`
  DB role (dd3c90c, 0fbb779); C2 role change, unban, ban list (1e3525a); C3 audit reads with private
  channel filter (ead02a4); C4 app admin users, servers, settings, creation policy (211416d);
  C5 web server settings tabs Members and Bans (10d0a42).
- Not committed: web Channels, Invites and Activity tabs (new files in `apps/web/src/screens/settings/`,
  `AuditTable.tsx`, `format-time.ts`, edits to `api.ts`, strings, `ChannelPane.tsx`,
  `TimelineScreen.tsx`, `docs/ui-system.md`, `plan/cards/phase-6.md`, and a new test file). I do not know whether
  that work passes tests or lint. It looks like P6-C6.
- Not started as far as the log shows: C7 and C8 (app admin web screens, privilege and accept tests;
  I could not confirm card contents without reading the cards file).
- Backlog P6-1..P6-8 are all unticked; the server side of P6-1, 2, 3, 6, 7, 8 appears covered by commits
  C1 to C4, but nobody has verified that against the backlog wording.

## 3. Decisions made overnight (all by the architect, for your review)
- ADR-018 (Phase 3): no realtime events yet, a fixed "everyone" creation policy until Phase 6,
  invite codes 128-bit and stored hashed, 500-channel cap, migrations run at server start.
- ADR-019 (Phase 4) and ADR-020 (Phase 5): scope and implementation choices; details in DECISIONS.md.
  ADR-017 (Phase 2) records OIDC choices, including one `eslint-disable` for the deprecated
  `allowInsecureRequests` (needed for the loopback http issuer) and `jose` for ID-token signatures.
- ADR-021 (Phase 6), key points:
  1. Private-channel audit entries are visible only to server owners and to admins who are members of
     that channel. App-wide audit shows all. Entries store the channel id only.
  2. **Hard to reverse:** a second database login role. `chatlab_app` (used by the server) has only
     SELECT and INSERT on `audit_entry`; the owner role runs migrations. Phase 7's chart needs both URLs.
  3. Audit API responses never include object keys or source addresses.
  4. **Contradicts the backlog:** a role change does NOT revoke sessions (only disabling a user does).
     It emits `memberRoleChanged` and is audited. This amends backlog P6-6 and the threat model. Needs your OK.
  5. Cuts: no private-channel members panel in the Channels tab; "Create server" stays visible even
     when policy is app-admins-only (the user sees a FORBIDDEN answer).
- Owner-approved amendments dated today (before the run): disk move to /srv/local (ADR-012), `eslint-plugin-sonarjs`
  and `argparse` exceptions, private channels required. Architect-made ADR-010 exception for `argparse`
  and ADR-013 gitleaks false-positive ignores are on record.
- Advisor consultations: 3 of 3 used in Phase 1; Phase 6 used 1 of 2 (architect session, per ADR-021).

## 4. Problems, risks, rule bends
- Phase 4 session 1 hit the time limit (ledger exit=124). A later session finished it.
- Phase 6 was never gated: migrations 0005/0006, config, `dev.sh` and test support changed after the last
  full gate. The first thing to learn is whether `./scripts/gate.sh` still prints GATE PASS.
- Working tree is dirty (uncommitted C6 work, see above). `MORNING-REPORT.md` from an earlier run was
  deleted in the tree and is replaced by this file. STATE.md is stale: it still says Phase 6 session 1
  and lists C2 to C5 as not done.
- Needs your approval: `tslib` (0BSD, via aws-sdk) as an ADR-010 named exception (Phase 5).
- Unverified: real-browser Secure-cookie behaviour on http://127.0.0.1 (open since Phase 2); Blob-URL
  image previews against the CSP; web first-channel redirect; the Mermaid diagrams in docs/architecture.md;
  docs/sso.md against vendor docs; Vite dev server was never exercised against the sign-in callback.
- Known gaps: pending-upload cap can overshoot slightly under concurrency; each image preview writes an
  `upload.read` audit entry; migration 0004 allows NULL message body with attachments; gateway silent-socket
  close can take up to 90 s (card says 75 s); replay test takes about 16 s; sign-out leaves the Keycloak
  session alive; ban list sorts by `membership.updated_at` while `docs/api.md` says by id; the writer test
  for "no name/topic/filename in private-channel audit entries" was missing at C3.
- Rule bends: none recorded in my sources. I did not check the working tree against hard rules 1 to 8.
- Ledger shows two `report` sessions early in the run ($0.38 total); a report existed before this one.

## 5. Spend per phase (ledger.tsv, USD)
| Phase | Sessions | Cost |
| --- | --- | --- |
| 0 | 2 | 2.91 |
| 1 | 2 | 15.00 |
| 2 | 1 | 7.66 |
| 3 | 2 | 10.03 |
| 4 | 2 | 9.29 |
| 5 | 2 | 7.23 |
| 6 | 3 | 8.14 |
| report sessions | 2 | 0.38 |
| **Total** | 16 | **60.65** |

The driver cap was $8.00 per session. Phase 1 is the most expensive; Phase 6 session 1 cost $5.23 and
session 2 only $0.85 (2 turns).

## 6. Next three steps
1. Look at the uncommitted C6 work. Run `./scripts/gate.sh`. Fix or commit it, then tick the cards.
   Update STATE.md, which is stale.
2. Finish Phase 6: C7 and C8 (app admin screens, privilege tests, accept tests). Then run the full gate with Sonar
   and the gatekeeper. Tick P6-1..P6-8.
3. Rule on the open owner items: ADR-021 item 4 (no session revoke on role change), `tslib`
   exception, create-server button behaviour. Then do the real-browser check through the tunnel.
