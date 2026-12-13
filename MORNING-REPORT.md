# Morning report: overnight run, 2026-12-12

Built only from plan/STATE.md, the DECISIONS.md amendments, BACKLOG ticks, `git log`,
`logs/overnight/ledger.tsv`, the newest gate log tail and `docs/reviews/`. I ran no tests and
read no source. Everything below is what those files claim, not something I re-checked.

## 1. What works now and how to open it
- Branch `overnight`, 107 commits. Phases 0 to 7 are ticked in the backlog. Phase 8 (mobile,
  stretch) is untouched.
- Per STATE.md: OIDC sign-in (Keycloak dev realm), servers, rooms and roles, private channels,
  realtime messaging over WebSocket with resume, S3 file uploads (SeaweedFS in dev), server
  and app admin screens, a container image, a Helm chart and a Playwright smoke test.
- Start things (from `docs/README.md` and STATE.md): `./scripts/dev.sh up|down|status`
  (Postgres, Keycloak, object store); `pnpm --filter @chatlab/server dev` serves on
  127.0.0.1:13000; `./scripts/sonar.sh up|scan|report|down` serves SonarQube on 127.0.0.1:19000
  (login in `.env.local`); `./scripts/e2e.sh` runs the browser smoke test.
- Docs to read first: `README.md`, `docs/operations.md`, `docs/testing.md`, `docs/sso.md`.
- SSH tunnel: only two ports appear in my sources (13000 app, 19000 SonarQube). I did NOT
  read ADR-007, so the Postgres, Keycloak and object-store ports are not listed here. Check
  the ADR-007 table, then add one `-L` per port:
  `ssh -N -L 13000:127.0.0.1:13000 -L 19000:127.0.0.1:19000 <user>@<host>`
  then open http://127.0.0.1:13000. Sign-in redirects to Keycloak, so its port needs
  forwarding too. Not verified: that this works from a remote browser. The public origin
  and issuer URL are configured values, so they must match what the browser sees.

## 2. Phases
Coverage is lines/branches/functions, from STATE.md. Sonar is as STATE.md reports it.
The newest gate log (`gate-phase-7.log`) ends: format, lint, typecheck, test, secrets,
audit and licences PASS, then `GATE PASS`. It has no Sonar line, so Sonar figures below
come from STATE.md only.

| Phase | Status | Coverage (server / web) | Sonar |
|---|---|---|---|
| 0 Bootstrap | done | not recorded in STATE.md | not recorded |
| 1 Design | done | contracts, tooling, server, web all 100 (fast gate) | not recorded |
| 2 Identity | done | server 99.71/96.59/99.24; web 100 | OK, 0 issues |
| 3 Servers, rooms | done | server 99.64/96.37/99.32; web 99.78/97.81/98.98 | OK, 0 issues |
| 4 Messaging | done (C8 typing/presence skipped, optional) | server 99.32/95.3/99.11; web 99.71/96.15/99.02 | OK, 0 issues |
| 5 Files | done | server 99.33/95.52/99.13; web 99.51/95.51/98.9 | OK, 0 issues |
| 6 Admin | done | server 99.45/95.34/99.23; web 99.35/96.15/98.65 | OK, 0 issues |
| 7 Delivery | done | server 99.46/95.44/99.25; web 99.35/96.15/98.65 | OK, 0 issues, 0 hotspots |

- Contracts and tooling are 100/100/100 where reported. All reported branch coverage is at
  or above 95%, so the bar holds. Branch coverage is tight (95.3 to 95.5 on the server).
- Phase 7: Trivy shows 0 HIGH/CRITICAL on the image (STATE.md). SBOM is in `docs/sbom/`.
- Phase 8: not started, by design (stretch).

## 3. Decisions made overnight (DECISIONS.md amendments)
Owner decisions (2026-12-12):
- Data moved to `/srv/local` (ADR-012) because the system drive had 11 GB free.
- Exceptions to the licence rule confirmed: `eslint-plugin-sonarjs` and
  `@sonarsource/analyzer-commons-configurations` (LGPL, dev-only), and `argparse`.
- Private channels are required (ADR-015 amended).
- A role change does not revoke sessions (ADR-021 item 4); disabling a user does.

Architect decisions, for your review: ADR-003 module layout, ADR-005 session cookie holds a
random id (only its SHA-256 is stored) plus an Origin check, a login-binding cookie,
ADR-016 private-channel events, `argparse` named exception. ADR-018 to ADR-022 set the scope
of Phases 3 to 7. Advisor use: 3 of 3 in Phase 1 (2 are recorded in the amendments I read).
- Phase 3 cuts: no realtime events, no reorder UI, fixed "everyone" server-creation policy
  until Phase 6 replaced it.
- Added by the architect without owner sign-off: `tslib` (0BSD, via aws-sdk) as an ADR-010
  named exception. It needs your approval.

## 4. Problems, risks, and rules that bent
Needs your sign-off (`docs/security-exceptions.md`): SE-1 rate limits multiply by replica
count; SE-3 no upload byte quota; SE-6 long sessions (12 h idle, 7 d absolute); SE-7 areas
not covered by the review (S3 download headers, audit client address, invite/role/ban routes).
Known and unfixed, no action asked: SE-2 upload not re-checked after complete; SE-4 content
type not sniffed; SE-5 app-admin flag read only at sign-in; SE-8 `isSessionUsable` ignores
user status.

Not verified:
- No hands-on browser try of the admin screens or of Blob-URL image previews against the CSP.
- Keycloak/Authentik steps in `docs/sso.md` are unchecked against vendor docs. Authentik was
  never run.
- Mermaid diagrams in `docs/architecture.md` were never rendered.
- `image.test.sh` and `docs.test.sh` are not part of `gate.sh`; run them by hand.
- Chart pins Kubernetes 1.31.0 and `TRUST_PROXY=true`; DNS egress allows any destination;
  the migration Job egress is not restricted. The chart was linted, not deployed.
- Create-server button shows for everyone; the ban list sorts differently from `docs/api.md`.
- Sign-out ends only the Chatlab session, not Keycloak's.
- Gateway can take up to 90 s to close a silent socket (card says 75 s).

Security review: `docs/reviews/security-review.md` (uncommitted until now) says "no findings",
but it is partial. It read four areas (static assets, CSRF, WebSocket upgrade, download
headers) and says it did not read the rest. Treat it as weak evidence. The in-repo
`plan/security-review-p7.md` is the fuller review; I did not read it.

Rules and process:
- Phase 4 session 1 ended with exit 124 (timeout) after $8.07; session 2 finished it.
- Phase 7 gate failed once: a DB test hit the 5 s timeout under load. The fix raised server
  test timeouts to 30 s (commit 97e2014), then the gate passed. That is a timeout change, not
  a threshold or coverage change, but it is the closest thing to bending the quality rule.
- I found no push, remote, or out-of-repo action in my sources. I did not audit for them.
- Earlier morning-report commits exist (7316bb3, 2332819); this file replaces the deleted one.

## 5. Spend per phase (ledger.tsv, USD)
| Phase | Cost |
|---|---|
| 0 | 2.91 |
| 1 | 15.00 |
| 2 | 7.66 |
| 3 | 10.03 |
| 4 | 9.29 |
| 5 | 7.23 |
| 6 | 11.05 |
| 7 | 7.08 |
| report sessions | 0.64 |
| security review | 0.16 |
| **Total** | **71.06** |

The ledger records driver sessions only. Subagent spend may or may not be included; I can't
tell from the file.

## 6. Suggested next three steps
1. Review the owner items: SE-1, SE-3, SE-6, SE-7, the `tslib` exception, and the
   Create-server button. Record answers in `plan/DECISIONS.md`.
2. Open the app through the tunnel and click through sign-in, a private channel, an
   upload with preview, and the admin screens. Nobody has done this by hand.
3. Run the unrun checks: `image.test.sh`, `docs.test.sh`, a Helm install on a throwaway
   cluster, and a real Authentik sign-in. Then decide whether to start Phase 8.
