# Phase 2 cards: Identity (sign-in end to end)

Gate: full. Order: contracts and pure rules, schema, server foundations, OIDC adapter and
mock issuer, sessions, login and callback, web shell, dev Keycloak and SSO docs.
Implementation choices are fixed in plan/DECISIONS.md#adr-017-identity-implementation-choices-phase-2;
follow them, do not re-decide. Server code goes under `apps/server/src/modules/<module>/`
(docs/architecture.md#3-inside-a-module-and-the-dependency-rule). Pure rules take `now` and
random values as arguments. Every new dependency: check licence and maintenance first (CLAUDE.md rule 6).
Accept (backlog): an integration test walks the whole code flow against the mock issuer;
tests cover session fixation, expired session, CSRF rejection and a tampered state value.
These live in P2-C5 and P2-C6.

### [x] P2-C1 Identity contracts, pure rules and the module boundary lint (P2-4, P2-9 rules)
Worker: implementer
Files: packages/contracts/src/identity.ts, apps/server/src/modules/identity/domain/{return-path,session-timing,app-admin,profile,callback-guard}.ts,
packages/tooling/src/eslint-config.mjs, matching tests
Depends on: none
Behaviour:
- `returnTo` accepts only a path starting with one `/` (not `//`, not `/\`), no control
  characters, max 512; anything else (or absent) resolves to `/`.
- `authCallbackRequest` strips unknown keys; `code`, `state`, `iss`, `error` are optional strings.
- New session: idle expiry = now + idle timeout, absolute expiry = now + absolute timeout.
- A session is usable only if state is 'active' and now is before both expiries; otherwise
  the rule says 'expired'. `last_seen_at` is touched only when it is a minute or more old,
  and the new idle expiry never passes the absolute expiry.
- App admin is true when the subject is in the configured list, or the configured claim
  equals the configured value or is an array containing it; false when neither is configured.
- Profile from ID token claims: display name from `name`, else `preferred_username`, else
  `email`, else "User"; trimmed, cut to 80 characters; email null when absent.
- Callback guard returns ok or one failure reason from a closed list: `attempt_unknown`,
  `attempt_expired`, `binding_mismatch`, `issuer_error`, `token_invalid`, `user_disabled`.
- Lint: domain files may not import `adapters/`, `http/`, fastify, drizzle-orm, pg or
  openid-client; no file imports another module's files except its `index.ts`.
Tests first:
- returnTo table test: `/`, `/s/x/c/y?a=1` kept; `//evil`, `/\evil`, `https://x`, `/a\r\nb`, 513 chars, empty fall back to `/`
- callback request schema drops `session_state` and accepts an `error`-only query
- session usability table: active in time, idle passed, absolute passed, revoked, expired
- touch is skipped under a minute and capped at the absolute expiry
- app admin table: subject listed, claim string match, claim array match, no match, nothing configured
- display name fallback order and the 80-character cut
- lint fixtures: a domain file importing an adapter, and a module importing another module's domain file, are both reported
Reference: docs/data-model.md (login_attempt, session), docs/workflows.md#session-module-identity,
docs/architecture.md#3-inside-a-module-and-the-dependency-rule, docs/api.md#health-and-sign-in-public
Out of scope: ports, use cases, database, HTTP (later cards).
- [ ] done

### [x] P2-C2 Database foundation and identity and audit schema (P2-3, P2-4, P2-6 tables)
Worker: data-workflow-designer
Files: docs/data-model.md (split), apps/server/src/db/{client,migrate}.ts,
apps/server/src/modules/identity/adapters/schema.ts, apps/server/src/modules/audit/adapters/schema.ts,
apps/server/drizzle/ (generated SQL), apps/server/drizzle.config.ts, apps/server/test/support/db.ts,
scripts/dev.sh (`up postgres`), scripts/gate-steps/test.sh
Depends on: none
Behaviour:
- docs/data-model.md is split first so every file stays under 250 lines; every
  `data-model.md#...` link in docs/ and plan/ still resolves.
- `audit_entry.source_address` (inet, NULL, only for `auth.*` entries) is added to the
  document before the schema (ADR-017 item 4).
- Drizzle schema for app_user, session, login_attempt, audit_entry matches the document:
  columns, checks, unique keys, indexes. One generated forward-only SQL migration is checked in.
- `migrate` applies pending migrations and is idempotent.
- Test helper gives each Vitest worker its own database `chatlab_test_<pool id>`, created
  and migrated once per run, and empties tables between tests.
- `./scripts/dev.sh up postgres` starts only PostgreSQL; the gate test step calls it before tests.
Tests first:
- migrate runs twice on an empty database without error
- inserting a second app_user with the same issuer and subject fails
- session check rejects state 'active' with ended_at set, and 'revoked' without it
- login_attempt rejects a duplicate state_hash
- audit_entry accepts a NULL actor and NULL server
- scripts/tests/dev.test.sh: `up postgres` does not start any other container
Reference: .claude/skills/data-workflow-design, docs/data-model.md, plan/DECISIONS.md#adr-004-postgresql-is-the-only-stateful-service-we-run
Out of scope: repositories and use cases (P2-C5, P2-C6), tables of later phases.
- [ ] done

### [x] P2-C3 Server foundations (P2-5, P2-10 logger part, CSRF Origin hook)
Worker: implementer
Files: apps/server/src/{app,config,main}.ts, apps/server/src/http/{errors,request-id,security-headers,origin-check,logging,health}.ts, tests
Depends on: P2-C2
Behaviour:
- Config is one zod schema over the environment; a missing or invalid value stops start-up
  with a message naming the variable, never its value.
- Every response carries `x-request-id` (generated, incoming header ignored); every error
  uses `errorResponse` with that id; unknown routes answer NOT_FOUND; schema failures answer
  VALIDATION_FAILED with `details`; unexpected throws answer INTERNAL without internals.
- `/health` becomes `GET /healthz` (action `health.read`, always ok) and `GET /readyz`
  (action `health.read`, UNAVAILABLE when the database ping fails).
- Security headers of ADR-017 item 6 on every response.
- POST, PUT, PATCH, DELETE without `Origin` equal to the public origin, or with a body that
  is not `application/json`, answer 403 ORIGIN_REJECTED before any handler runs.
- `/api/auth/*` is rate limited per client address (configurable, default 20 per minute):
  429 RATE_LIMITED with `Retry-After`.
- Logs are JSON; the logged URL has no query string; cookie, authorization, set-cookie and
  any `token`, `secret`, `code`, `state` field are redacted; a value holding CR/LF stays one line.
- Every route declares its action id in route config (startup check is P3-6).
Tests first:
- start-up refuses a missing OIDC issuer and does not print secret values
- error envelope carries the same request id as the header; unknown route is NOT_FOUND
- a forged incoming x-request-id is not echoed
- readyz answers 503 UNAVAILABLE when the database ping rejects
- POST without Origin, with a foreign Origin, and with a text/plain body are ORIGIN_REJECTED
- the 21st auth request in a minute is RATE_LIMITED with Retry-After
- captured log line for `/api/auth/callback?code=c&state=s` with a cookie header holds neither value
- a logged value with `\r\n` produces exactly one log line
Reference: docs/api.md#error-envelope, docs/api.md#conventions, docs/architecture.md#7-cross-cutting,
plan/DECISIONS.md#adr-017-identity-implementation-choices-phase-2, .claude/skills/secure-defaults
Out of scope: sessions, OIDC, the P3-6 startup check, serving web assets (P7).
- [ ] done

### [x] P2-C4 OIDC client adapter and in-process mock issuer (P2-1 mock, P2-2 token checks)
Worker: implementer
Files: apps/server/src/modules/identity/domain/ports.ts (OidcClient), apps/server/src/modules/identity/adapters/oidc-client.ts,
apps/server/test/support/mock-issuer.ts, tests
Depends on: P2-C1, P2-C3
Behaviour:
- `OidcClient.authorizationUrl(state, nonce, codeChallenge)` uses discovery from the
  configured issuer, the exact configured redirect URI, response type code, S256.
- `OidcClient.exchange(callbackQuery, expected)` returns verified subject, issuer and claims,
  or a `token_invalid` / `issuer_error` failure; it never throws past the port.
- Discovery is fetched on first use and cached; an unreachable issuer gives UNAVAILABLE and
  a later call retries. A non-HTTPS, non-loopback issuer is refused at start-up.
- The mock issuer runs on an ephemeral 127.0.0.1 port: discovery, JWKS, authorize (redirects
  with code and state), token (checks the PKCE verifier and client secret). Knobs per test:
  wrong nonce, wrong audience, wrong issuer, expired token, bad signature, error response.
Tests first:
- a valid code exchange returns subject and claims
- token_invalid for each knob: wrong nonce, audience, issuer, expired, bad signature (table test)
- a wrong PKCE verifier is refused by the mock and reported as token_invalid
- an issuer `error` parameter is reported as issuer_error
- discovery failure is UNAVAILABLE and the next call succeeds once the issuer is up
- an http issuer on a non-loopback host is refused
Reference: plan/DECISIONS.md#adr-017-identity-implementation-choices-phase-2, docs/threat-model.md#identity-oidc-sessions-users
Out of scope: LoginAttempt, routes, Keycloak (P2-C6, P2-C8).
- [ ] done

### [x] P2-C5 Users, sessions, audit writer, `/api/me` and sign-out (P2-3, P2-4, P2-6)
Worker: implementer
Files: apps/server/src/modules/audit/{index.ts,domain/,adapters/audit-repo.ts}, apps/server/src/modules/identity/{index.ts,
domain/use-cases/{sign-in-user,resolve-session,sign-out,read-me}.ts,adapters/{user-repo,session-repo}.ts,http/{session-hook,me,logout}.ts}, tests
Depends on: P2-C2, P2-C3
Behaviour:
- `audit.record(tx, entry)` writes one row in the caller's transaction; a rollback leaves no row.
- `signInUser` upserts the User on (issuer, subject), refreshes display name, email and
  `is_app_admin`, ends the session whose cookie came with the request, creates a new
  session with a fresh 256-bit id (only its SHA-256 stored), writes `auth.signin.succeeded`
  with source address, all in one transaction. A 'disabled' user gets no session.
- The session hook resolves the cookie by hash; a session past either expiry is marked
  'expired' with `ended_at` and the request answers UNAUTHENTICATED; a usable one is touched
  per the timing rule.
- Cookie: HttpOnly, Secure, SameSite=Lax, Path=/; no Max-Age beyond the absolute timeout.
- `GET /api/me` (action `me.read`) returns `meReadResponse`; USER_DISABLED for a disabled user.
- `POST /api/auth/logout` (action `session.revoke`) revokes the caller's session, clears the
  cookie, writes `auth.signout` with source address, answers 204.
Tests first:
- first sign-in creates a User; a second sign-in with changed claims updates it, same id
- sign-in with an existing session cookie revokes that session and issues a different id (fixation)
- the stored token hash is not the cookie value
- idle-expired and absolute-expired cookies get 401 and the row becomes 'expired'
- logout without Origin is ORIGIN_REJECTED and the session stays active (CSRF)
- logout revokes the session; the old cookie then gets 401 on `/api/me`
- `/api/me` for a disabled user is USER_DISABLED
- is_app_admin is recomputed at each sign-in (granted, then removed)
- an audit write failure rolls back the sign-in
Reference: docs/workflows.md#session-module-identity, docs/data-model.md (app_user, session, audit_entry),
docs/permissions.md#self-actions, plan/DECISIONS.md#adr-005-oidc-only-sessions-on-the-server
Out of scope: OIDC routes (P2-C6), sessionRevoked events and sockets (Phase 4), session-cleanup job, app.user.disable (P6).
- [ ] done

### [x] P2-C6 Login and callback routes, end-to-end flow (P2-2, P2-9, P2-10 flow part)
Worker: implementer
Files: apps/server/src/modules/identity/{domain/use-cases/{start-login,complete-login}.ts,adapters/login-attempt-repo.ts,
http/auth.ts}, apps/server/test/identity-flow.test.ts
Depends on: P2-C4, P2-C5
Behaviour:
- `GET /api/auth/login` (action `auth.login`) stores a LoginAttempt (state hash, nonce, PKCE
  verifier, sanitised return path, 10-minute expiry), sets the binding cookie (HttpOnly,
  Secure, SameSite=Lax, Path=/, 10 minutes) and redirects 302 to the issuer.
- `GET /api/auth/callback` (action `auth.callback`) runs the callback guard, the code
  exchange and `signInUser`; on success redirects to the stored return path.
- Any failure (unknown or tampered state, expired attempt, missing or wrong binding cookie,
  issuer error, invalid token, disabled user, malformed query) deletes the attempt if found,
  clears the binding cookie, writes `auth.signin.failed` with reason and source address,
  and redirects to `/signin-failed`. Never a 400, never a session.
- A LoginAttempt is single use: replaying the same callback fails.
- During the whole flow no log line contains the code, state, nonce, verifier, ID token,
  either cookie value, email or display name.
Tests first:
- full code flow against the mock issuer: login, authorize, callback, then `/api/me` answers the user
- tampered state redirects to /signin-failed and creates no session
- callback from a browser without the binding cookie fails (login CSRF)
- an expired LoginAttempt fails; a replayed callback fails
- returnTo `//evil.example` lands on `/` after sign-in
- the issuer's redirect URI is exactly the configured one
- captured logs of the full flow contain none of the secret values listed above
Reference: docs/workflows.md#session-module-identity, docs/data-model.md (login_attempt), docs/api.md#health-and-sign-in-public,
docs/threat-model.md#identity-oidc-sessions-users
Out of scope: RP-initiated logout (ADR-017 item 3), web screens.
- [ ] done

### [x] P2-C7 Web app shell, sign-in, route guard and storage lint (P2-7)
Worker: frontend-designer
Files: apps/web/{vite.config.ts,index.html}, apps/web/src/{main.tsx,app-shell.tsx,router.ts,api.ts,strings.ts},
apps/web/src/screens/signin/, apps/web/src/components/{Button,Skeleton,ErrorState}.tsx, packages/tooling/src/eslint-config.mjs, tests
Depends on: P2-C5, P2-C6 (routes exist; tests mock fetch)
Behaviour:
- Vite dev server on 127.0.0.1:15173 (strict port) proxies `/api` to 127.0.0.1:13000.
- On load the shell calls `GET /api/me` with a skeleton; 401 shows `/signin`; success shows
  the shell grid with landmarks and a header with the display name and "Sign out".
- "Sign in" is a full-page navigation to `/api/auth/login?returnTo=<current path>`.
- `/signin-failed` shows the sign-in screen with "Sign-in did not complete. Try again.";
  USER_DISABLED shows the disabled message without a button; UNAVAILABLE shows ErrorState with Retry.
- "Sign out" posts to `/api/auth/logout`, drops in-memory user state and shows `/signin`
  with "Your session ended".
- Lint rejects localStorage, sessionStorage, indexedDB, caches, navigator.serviceWorker and
  document.cookie in web code.
Tests first:
- a 401 from /api/me renders the sign-in screen; a 200 renders the display name
- the sign-in button points at the login route with the current path as returnTo
- /signin-failed shows the failure line; USER_DISABLED hides the button
- sign out calls logout and returns to the sign-in screen with the reason line
- lint fixture using localStorage and one using document.cookie are both reported
- the shell exposes the `nav` "Servers", `nav` "Channels" and `main` landmarks; the skeleton region has `aria-busy` (no axe-core: MPL-2.0)
Reference: docs/screens.md#1-sign-in-signin, docs/ui-system.md#layout, docs/ui-system.md#states-every-data-screen,
plan/DECISIONS.md#adr-006-web-client-keeps-nothing, .claude/skills/ui-system
Out of scope: server rail, channel list and other Phase 3 screens; serving the build from the server (P7).
- [x] done

### [x] P2-C8 Dev Keycloak realm and SSO setup guide (P2-1 Keycloak, P2-8)
Worker: implementer
Files: scripts/dev.sh, scripts/tests/dev.test.sh, dev/keycloak/chatlab-realm.template.json, docs/sso.md,
docs/README.md, plan/REFERENCES-notes.md (Keycloak and Authentik entries)
Depends on: P2-C6, P2-C7
Behaviour:
- `./scripts/dev.sh up keycloak` starts `chatlab-keycloak` (pinned image, `start-dev
  --import-realm`) on 127.0.0.1:19080, network `chatlab`, realm imported from a rendered
  copy under `/srv/local/chatlab-data/volumes/keycloak` mounted `:z`.
- Realm `chatlab`: one client with redirect URI exactly
  `http://127.0.0.1:15173/api/auth/callback`, PKCE S256 required, a groups claim in the ID
  token; users alice (in the app-admin group), bob, carol.
- Client secret, admin password and user passwords are generated into `.env.local` (mode
  0600) on first run and substituted into the rendered copy; none is committed or printed.
- docs/sso.md gives Keycloak and Authentik steps: redirect URI, scopes, ID token claims
  (`name`, `preferred_username`, `email`, groups), the app-admin setting, the env variables.
- A manual smoke (alice signs in through the Vite origin, `/api/me` shows isAppAdmin true;
  bob shows false) is recorded in plan/STATE.md, including whether the Secure cookie works on 127.0.0.1.
Tests first:
- dev.test.sh: `up keycloak` uses only chatlab- names, binds 127.0.0.1:19080 and never prints secrets
- dev.test.sh: the rendered realm holds no `${...}` placeholders and the template holds no secrets
Reference: plan/REFERENCES-notes.md#keycloak-oidc-clients (unverified; one fetch each for Keycloak and
Authentik, recorded in the notes), plan/DECISIONS.md#adr-007-development-environment, .claude/skills/reference-study
Out of scope: Authentik container, production Helm values (P7).
- [ ] done
