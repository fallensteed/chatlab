# Decisions (ADRs)

Status of ADR-001 to ADR-011: **proposed defaults from the planning chat**. The owner may
change any of them before launch. During the run the architect may amend one only with a
written reason below it and, for a hard-to-reverse change, one advisor consultation.

Package names below are starting choices. Before adopting any package, confirm it is
maintained and permissively licensed. If not, pick the closest maintained equivalent and
note it here.

## ADR-001 Custom central server
One central server. No federation. No end-to-end encryption, because clients must not
hold keys or history. Protection in transit is TLS; protection at rest is the platform's
storage plus server-side access control.

## ADR-002 TypeScript everywhere
Strict TypeScript for server, web, shared contracts and (later) mobile. Node on the
current LTS line (22 or newer). pnpm workspaces monorepo:
`apps/server`, `apps/web`, `packages/contracts`, `packages/tooling`, later
`packages/client-core` and `apps/mobile`.

## ADR-003 Modular monolith, pure core
One deployable server. Modules: identity, servers (tenancy), channels, messaging,
realtime, files, admin, audit. Inside each module: `domain/` holds pure functions and
types, `adapters/` holds database, network and storage code, `http/` holds routes.
Domain code never imports adapters. HTTP framework: Fastify. Validation and shared types:
zod schemas in `packages/contracts`.

## ADR-004 PostgreSQL is the only stateful service we run
PostgreSQL holds all data including sessions and the audit log. Schema in TypeScript with
Drizzle ORM; generated SQL migrations are checked in and reviewed, forward-only.
Realtime fan-out uses PostgreSQL LISTEN/NOTIFY behind a `RealtimeBus` interface, so
several replicas work without another service and the bus can be swapped later.

## ADR-005 OIDC only, sessions on the server
Authorization Code flow with PKCE against any standards-compliant issuer found by
discovery. Keycloak and Authentik are the two supported and documented providers. The
browser holds only an opaque session cookie (HttpOnly, Secure, SameSite=Lax). No tokens
reach browser JavaScript. Sessions have idle and absolute timeouts and can be revoked.

## ADR-006 Web client keeps nothing
React with Vite. State lives in memory only. No localStorage, sessionStorage, IndexedDB,
Cache API or service worker. A lint rule enforces this. The server serves the built web
assets, so there is one image to deploy.

## ADR-007 Development environment
Rootless podman, in a chatlab-only store (ADR-012). Containers are named `chatlab-*` on the
`chatlab` network, created with the fixed subnet `10.89.250.0/24` (the live services use
10.88.0.0/16 and 10.89.2-13.0/24). Ports bind to 127.0.0.1 only:

| Service | Port |
| --- | --- |
| API server | 13000 |
| Web dev server | 15173 |
| PostgreSQL | 15432 |
| SonarQube | 19000 |
| Keycloak (dev identity provider) | 19080 |
| S3-compatible store (dev) | 19333 |

Nothing is exposed through a reverse proxy. Scanners run as pinned containers where that
avoids installing tools.

## ADR-008 Quality bar
- Coverage at or above 95% lines, branches and functions per package, enforced by the
  test runner config and again by the SonarQube quality gate on overall code.
- ESLint with type-aware strict rules plus the sonarjs plugin, so most Sonar findings are
  caught before a scan. Cognitive complexity 10 or less. Functions 40 lines or less.
- SonarQube Community Build: quality gate green, no open issue above low severity,
  all security hotspots reviewed.
- gitleaks clean on the full history. Trivy: no HIGH or CRITICAL in the file system scan
  or the image. `pnpm audit` clean at high and above.

## ADR-009 Delivery
OCI image built from a Containerfile: multi-stage, non-root user, works with a read-only
root file system, health and readiness endpoints. Helm chart targets the Kubernetes
"restricted" pod security standard. External PostgreSQL, S3 and OIDC are configured by
values and secrets.

## ADR-010 Licensing
Runtime and build dependencies must be MIT, Apache-2.0, BSD or ISC. The gate checks
licences. Dev-only containers (identity provider, object store, scanners) may carry other
licences because they are not shipped. Sources consulted are logged in
`plan/REFERENCES-notes.md` with their licence.

Named exceptions (package and licence both fixed; anything else still fails the gate):

| Package | Licence | Pulled in by | Why accepted |
| --- | --- | --- | --- |
| `argparse` | Python-2.0 | eslint -> js-yaml (dev only) | PSF-style permissive licence, OSI-approved; no copyleft; never shipped |
| `@csstools/color-helpers` | MIT-0 | web dev tooling | MIT without attribution clause; more permissive than MIT |
| `minimatch`, `@isaacs/nonrecursive-glob-match` | BlueOak-1.0.0 | glob matching in tooling | permissive, OSI-approved, no copyleft |
| `tslib` | 0BSD | `@aws-sdk/client-s3` (Phase 5 S3 adapter, runtime) | BSD-family, no attribution clause, more permissive than ISC; no copyleft. Architect ruling for human review (P5-C8 gate) |
| `eslint-plugin-sonarjs`, `@sonarsource/analyzer-commons-configurations` | LGPL-3.0-only | ESLint plugin required by ADR-008 | **owner confirmed 2026-12-12** (ESLint is needed for the codebase anyway): dev-only lint plugin, not linked into or shipped with any product bundle, so LGPL obligations are not triggered; replacing it means dropping ADR-008's Sonar-aligned rules |

## ADR-011 Mobile (deferred to Phase 8)
React Native with Expo, sharing `packages/client-core` with the web client. Sign-in uses
the system browser with PKCE (RFC 8252). Storage is a bounded, encrypted, remotely
wipeable cache; the exact limits are decided in `docs/mobile-design.md`.

## ADR-012 Storage: application and data on the 1TB drive
The system drive is nearly full, so nothing chatlab writes may land on it.

| What | Where |
| --- | --- |
| This repository (source, `node_modules`, `logs/`, build output) | `/srv/local/chatlab` |
| Podman images, containers, volumes, networks | `/srv/local/chatlab-data/podman/storage` (chatlab-only store) |
| Bind-mounted service data, if a named volume will not do | `/srv/local/chatlab-data/volumes/<service>` with `:z` |
| Node, pnpm, language server and other user-space tools | `/srv/local/chatlab-data/tools` (binaries linked into `tools/bin`) |
| pnpm store, npm, corepack, Playwright browsers, Trivy DB | `/srv/local/chatlab-data/cache/...` |
| Temporary files | `/srv/local/chatlab-data/tmp` |

`scripts/env.sh` sets all of this (`CONTAINERS_STORAGE_CONF`, `CONTAINERS_CONF_OVERRIDE`,
`PNPM_HOME`, `npm_config_store_dir`, `PLAYWRIGHT_BROWSERS_PATH`, `TRIVY_CACHE_DIR`, `TMPDIR`,
`PATH`). The driver sources it, so sessions inherit it. Every script under `scripts/` that
runs podman, pnpm or a scanner sources it first, and every script that runs podman calls
`chatlab_store_active` and stops with an error if it returns false. Never install into
`~/.local`, `~/.cache`, `~/.npm` or `~/.nvm`, never pass `--root`/`--storage-opt` to podman,
and never edit `~/.config/containers/`.

The chatlab store is separate from the owner's live services: with `env.sh` sourced,
`podman ps` shows only chatlab objects. The `chatlab-` naming rules in `CLAUDE.md` still apply.

`/srv/local` is an older disk (high load-cycle count) meant for data that can be rebuilt.
Images and caches can be pulled again; the source code is kept safe by commits on the
`overnight` branch, which the driver pushes to GitHub after each phase.

---

## Amendments and advisor outcomes
(Add dated entries below: what changed, why, who decided.)

- 2026-12-12, owner: application and data moved to the 1TB drive (`/srv/local`) because
  the system drive had 11 GB free. ADR-012 added; ADR-007 now names the chatlab-only podman
  store and a fixed network subnet. Store smoke-tested before launch (container, named
  volume, `:z` bind mount, network, port on 127.0.0.1; live store untouched).
- 2026-12-12, owner: ADR-010 exception for `eslint-plugin-sonarjs` and
  `@sonarsource/analyzer-commons-configurations` (LGPL-3.0, dev-only) confirmed, and
  `argparse` (Python-2.0, dev-only via eslint) accepted.
- 2026-12-12, owner: private channels are required. ADR-015 amended; the Phase 1 documents
  that assumed "every member reads every channel" are updated in P1-8 before P1-4 and P1-7.
- 2026-12-12, owner: ADR-021 item 4 confirmed. A role change does not revoke sessions
  (permissions are re-checked on every request and access-changed is emitted); disabling a
  user does. Backlog P6-6 reworded to match.
- 2026-12-12, architect (for human review): ADR-010 gains a named-exception table with one
  entry, `argparse` (Python-2.0), a transitive dev-only dependency of eslint via js-yaml.
  Reason: Python-2.0 is a permissive PSF-style licence (attribution only, no copyleft), and
  replacing it means replacing eslint, which ADR-008 requires. Scoped to this package, not
  to the licence, so a new Python-2.0 package still fails the gate and needs its own entry.

- 2026-12-12, architect (P1-C2 ADR review against `plan/REFERENCES-notes.md`): ADR-001, 002,
  006, 007, 008, 009, 010 and 011 unchanged (ADR-011 agrees with `#rfc-8252`). ADR-003, 004
  and 005 get the clarifications below; ADR-015 and ADR-016 added. Keycloak specifics stay
  unverified (`#keycloak-oidc-clients`) and are checked in P2-8. Advisor consultation
  1 of 3 (Phase 1), run by the orchestrator on the whole design: ADR-015 and ADR-016
  approved with conditions: sequence by row-locking `UPDATE ... RETURNING`, not a PostgreSQL
  SEQUENCE; LISTEN on a dedicated connection with catch-up from the log after reconnect;
  a stated rule for server- and user-scope events; ChannelEvent holds references only;
  membership re-checked on fan-out and replay, ban and session revoke close sockets; a stated
  retention rule for RESYNC_REQUIRED; the Origin check covers the WebSocket upgrade. All
  conditions are written into ADR-005, ADR-016 and `docs/architecture.md#5-realtime-path`.
- 2026-12-12, architect, ADR-003 clarification. Layout `apps/server/src/modules/<module>/`
  with `domain/` (pure rules, `ports.ts`, `use-cases/`), `adapters/`, `http/` and `index.ts`
  as the only cross-module import. Modules form an acyclic order (audit, identity, servers,
  channels, files, realtime, messaging, admin). Periodic jobs run in-process under a
  PostgreSQL advisory lock. Reason: ADR-003 named the folders but not where orchestration
  lives or how modules may call each other; without it the dependency rule cannot be linted.
  Detail: `docs/architecture.md#3-inside-a-module-and-the-dependency-rule`.
- 2026-12-12, architect, ADR-005 clarification. The cookie holds a random 256-bit session id;
  PostgreSQL stores only its SHA-256. State-changing requests and the WebSocket upgrade also
  require an `Origin` header equal to the configured public origin; the WebSocket upgrade is
  refused without it too (browsers do not apply CORS to WebSocket). Reason: a leaked session
  table must not yield live sessions, and SameSite=Lax alone does not stop same-site
  (sibling subdomain) requests.
- 2026-12-12, architect (P1-8), ADR-005 clarification. Besides the session cookie the
  browser may hold one more opaque cookie during sign-in: the LoginAttempt binding cookie
  (random 256-bit value, only its SHA-256 stored; HttpOnly, Secure, SameSite=Lax, Path=/,
  10-minute life, cleared at the callback whether it succeeds or fails). Lax, not Strict,
  because Strict cookies are not sent on the top-level return from the issuer; the callback
  therefore uses the query response mode, never form_post. Reason: it binds the callback to
  the browser that started the flow (login CSRF); it carries no token and no claim.
- 2026-12-12, architect (P1-8), ADR-016 extension. `channelMemberAdded` and
  `channelMemberRemoved` join the server-scope, unsequenced, never-replayed events, and a
  channel-member removal closes that channel's subscriptions like a ban. channelCreated,
  channelUpdated and channelDeleted of a private channel reach only its channel members.
  Reason: private channels (ADR-015 P1-8 ruling) must stay invisible in events.
- 2026-12-12, advisor consultation 2 of 3 (Phase 1), called by the architect on the P1-8
  rulings: approved the direction with conditions (explicit audited grants only, check as a
  resolution step returning NOT_FOUND, membership-end cleanup, rulings on name conflict,
  audit and orphans, event receivers, ADR-005 cookie clarification). All are folded into
  ADR-015's P1-8 ruling and the two entries above.
- 2026-12-12, advisor consultation 3 of 3 (Phase 1), used by the security-advisor on
  `docs/threat-model.md`. Its two open points were ruled by the architect as ADR-015 P1-8
  items 12 (no channel positions in views or events, `channelOrderChanged`) and 13
  (`audit.listServer` row filter), following the security-advisor's proposals. Phase 1 has
  no advisor consultations left.

## ADR-013 Gitleaks: two historic false positives ignored
- 2026-12-12, for human review: gitleaks rule `curl-auth-user` flagged `curl -u "$(...)"` in
  commit 2fa49f4 (`scripts/sonar.sh:55`, `scripts/tests/sonar.test.sh:8`). Both lines build the
  credential from a command substitution; no secret value is in git. History is not rewritten,
  so exactly those two fingerprints are listed in `.gitleaksignore`. The current code passes
  credentials through a curl config on stdin and no longer matches the rule. No rule is disabled.

## ADR-014 Gate hardening after the Phase 0 gatekeeper review
- 2026-12-12, for human review: the licence step now runs `pnpm licenses list -r` (whole
  workspace; before, 87 of 254 packages). Five packages found; listed as named exceptions in
  ADR-010 (the LGPL pair marked for owner confirmation).
- Lint relaxations in `packages/tooling/src/eslint-config.mjs`, all narrow: type-aware rules
  are off for `**/*.mjs`, including the tooling package's own `src/*.mjs` (plain JS sits outside any tsconfig, so type information
  does not exist); `max-lines-per-function` is off in `*.test.*` (describe blocks are long by
  nature); `no-restricted-exports` is off in `*.config.*` (Vite, Vitest and ESLint require a
  default export).
- Coverage excludes `src/**/*.d.mts` in `packages/tooling`: a declaration file with no runtime code.
- `scripts/podman.sh` now refuses to run unless `chatlab_store_active` (ADR-012).

## ADR-015 Permission model: fixed roles, deny by default
- 2026-12-12, architect, proposed (for human review). Roles per Membership are a fixed list:
  owner, admin, moderator, member (P3-5). Outside roles: non-member, and app admin (from a
  configured claim or subject list, P2-4). One pure function decides every check from
  (user, action id, scope); anything not granted by `docs/permissions.md` is denied.
- **Private channels are required (owner, 2026-12-12; replaces the earlier "no private
  channels" line).** A channel is public (every server member may read it) or private
  (only its explicit channel members may read it). Private channels must stay invisible to
  non-members in every list, detail route, search, event and replay (ADR-016 already
  re-checks `channel.read` per channel). Fixed roles still apply: no per-channel role
  overrides unless a new ADR adds them in a fixed order
  (`plan/REFERENCES-notes.md#discord-permissions`).
- **P1-8 ruling on private channels (architect, 2026-12-12; hard to reverse: adds the
  `channel_member` table and changes event receivers; advisor consultation 2 of 3).**
  1. Visibility: Channel gets `visibility` 'public' | 'private', set at creation and fixed
     (no conversion; a later ADR may add it). Public channels have no ChannelMember rows.
  2. ChannelMember (`channel_member`: server_id, channel_id, user_id, added_by, added_at;
     PK (channel_id, user_id)) is owned by the channels module. Only users with an 'active'
     server Membership can be added. Rows are hard-deleted on removal; add and remove are audited.
  3. Check placement: a new action class **channel** (every action whose scope resolves
     through a Channel, Message or Upload: channel.read/update/delete, message.*,
     readState.update, upload.*, channelMember.*). After the server step, the resolution
     loads the Channel; soft-deleted, or private without a ChannelMember row for the caller:
     deny `NOT_FOUND`, identical to a missing id. This step comes before the role cell, so
     no role, owner included, reads a private channel implicitly. A user who loses channel
     membership loses access to their own messages and uploads there too.
  4. Create: `channel.create` stays owner and admin; with `visibility: 'private'` the
     creator becomes its first ChannelMember in the same transaction.
  5. Channel member actions (class channel, so the caller is already a channel member):
     `channelMember.list` all roles; `channelMember.add` all roles (target must be an
     active server member); `channelMember.remove` owner, admin, moderator with guard `rank`;
     `channelMember.leave` all roles. `channel.update` and `channel.delete` keep owner and
     admin, and on a private channel the caller must be a channel member.
  6. Orphans and oversight: two owner-only actions of class server, so a private channel is
     never unreachable: `privateChannel.list` (id, name, member count; no topic, no messages,
     no member names) and `privateChannel.join` (adds the owner as ChannelMember, audited,
     announced to channel members like any add). Admins get neither.
  7. Server membership end: when a Membership leaves 'active' (leave, remove, ban), the
     user's ChannelMember rows in that server are deleted in the same transaction, so a
     rejoin restores nothing. Servers declares a `MembershipEndedHook` port in
     `domain/ports.ts`; channels implements it; `main.ts` wires it (the TimelineReader pattern).
  8. Purity and modules: `authorize` stays a pure function in servers; the scope carries the
     facts (channel visibility, caller is channel member). Channels exports the loader that
     fills them; messaging, files and realtime call it. Realtime now uses channels (allowed
     by the module order, which is unchanged).
  9. Events: channelCreated, channelUpdated and channelDeleted of a private channel go only
     to its channel members. New server-scope, unsequenced events: `channelMemberAdded`
     (`channel`: channelView, `userId`) to all channel members including the added user, who
     adds the channel from it; `channelMemberRemoved` (`channelId`, `userId`) to remaining
     members and the removed user, whose subscriptions to that channel are closed at once.
     Owners not in the channel get no live events; `privateChannel.list` is refetched.
  10. Lists and search: every list, count and search of channels, messages, uploads or
     unread counts filters through `channel.read` inside the query (before paging, never
     after). The channel list returns public channels plus private ones the caller is in.
     Reorder (`PUT .../channel-order`) takes the caller's visible channels and permutes them
     within the positions they already hold; invisible channels keep theirs.
  11. Accepted residuals: channel names stay unique per server across both visibilities, so
     a CONFLICT on create or rename tells an owner or admin that a name is taken (no id, no
     content). AuditEntry rows about a private channel hold its id only, never its name or
     topic. ReadState of a channel the user cannot read is ignored, not deleted.
  12. Channel order (added 2026-12-12 after the threat model): channelView carries no
     position; `channel.position` stays server-internal and clients use `channel.list`
     order. Reorder emits a new empty server-scope event `channelOrderChanged` to every
     member, who refetches `channel.list`; channelCreated appends (new channels go last).
     Reason: raw positions show gaps where hidden private channels sit, and a per-caller
     rank would need per-receiver event payloads. Accepted residual: a member learns that a
     reorder happened. Rules out positions in any view or event.
  13. Server audit row filter (added 2026-12-12): `audit.listServer` returns entries whose
     target is a channel (including all `channelMember.*` and `privateChannel.join`
     entries) to an admin only when the channel is public or the admin is its ChannelMember;
     a purged channel counts as private. Owners see all entries; `app.audit.list` is
     unfiltered. Filtered in the query, before paging. Reason: without it admins read
     private rosters, which item 6 denies them; owners already hold the oversight path.
     Rules out redacting rows in place (an id-only row still reveals existence and timing).
  - Reason: the owner's rule says only explicit members read; making every grant an
    explicit, audited, announced ChannelMember row keeps ADR-015's "no admin bypass" and a
    one-step check, while the owner-only list and join keep moderation possible and prevent
    orphaned channels. Rules out implicit owner/admin read, per-channel roles, silent
    joins, visibility conversion and post-paging filtering.
- **P1-8 rulings on the data-workflow-designer's open points (architect, 2026-12-12).**
  - LoginAttempt binding cookie: accepted; ADR-005 clarified below.
  - ServerCreationPolicy: matches the TimelineReader precedent. Servers declares the port
    in `domain/ports.ts`, admin implements it from AppSetting, `main.ts` wires it. The
    module order does not change.
  - New entities accepted, no longer "proposed": LoginAttempt (identity), ReadState
    (messaging), ChannelMember (channels).
  - `<frame>Frame` naming accepted as written in `docs/events.md`: zod schemas are named
    `<type>Event` (server to client, control frames included) and `<type>Frame` (client to
    server), where `<type>` equals the `type` discriminator; the inferred TypeScript type is
    the PascalCase of the schema name (`SubscribeFrame`).
- App admin has no implicit access to server content. It acts on servers and users only
  through `app.*` actions, each audited (P6-3).
- Reason: the backlog asks for fixed roles and table-driven tests over every matrix cell;
  overrides and admin bypass multiply cells and hide access. Rules out custom roles,
  permission bitfields, numeric power levels (`#matrix-power-levels`) and admin bypass.

## ADR-016 Realtime delivery and resume through a per-channel event log
- 2026-12-12, architect; hard to reverse (adds a table and fixes the resume contract).
  Approved by advisor consultation 1 of 3 with the conditions folded in below.
- Each channel row holds `last_seq`. A timeline change runs
  `UPDATE channel SET last_seq = last_seq + 1 ... RETURNING last_seq` in the same
  transaction as its Message and ChannelEvent writes. No PostgreSQL SEQUENCE: the row lock
  makes per-channel commit order equal sequence order, with no gaps from rollbacks.
- Every timeline change (message created, edited, deleted) appends one ChannelEvent row:
  channel id, seq, event type, message id, actor id, time. Never message text or other
  content; replay and fan-out load the current Message row. Message rows stay the source of
  truth for history; ChannelEvent is only the replay log.
- `RealtimeBus.publish(tx, ref)` issues `pg_notify` inside the transaction, delivered on
  commit. The payload is a reference (scope, channel id, seq), never content (NOTIFY
  payloads are capped, 8000 bytes by default; to confirm in P4-2).
- Each replica LISTENs on one dedicated connection, outside the query pool. It loads
  referenced events through the `TimelineReader` port and fills gaps from its last
  fanned-out seq per channel. After that connection drops and reconnects, it catches up
  every channel with live subscribers from the log before handling new notifications.
- Authorisation is re-checked, not cached for the life of a socket: fan-out and resume
  replay deliver a channel's events only to users who are still members allowed
  `channel.read`. A ban, removal, role change or session revoke closes the affected
  subscriptions, and a revoked or expired session closes its sockets.
- Retention and RESYNC_REQUIRED: ChannelEvent rows older than 72 hours are pruned. On resume,
  the server answers RESYNC_REQUIRED for a channel when the client's last seq is below that
  channel's oldest retained seq minus one, or when more than 1000 events would be replayed.
  Otherwise it replays every event after the client's seq, in order. Both numbers are
  configuration with these defaults; `docs/events.md` restates them.
- Server- and user-scope events (channel created, renamed or deleted; member joined, left
  or banned; role changed; server settings changed; session revoked) carry no sequence and
  are never replayed. After any reconnect the client refetches its server list, the channel
  list and its membership of each open server, then resumes the channels.
- Reason: one mechanism gives ordering, cross-replica fan-out and resume with PostgreSQL
  alone (ADR-004). Rules out Redis or NATS, per-connection server queues
  (`#zulip-events-system`), a PostgreSQL SEQUENCE or global sequence, content in the log or
  in NOTIFY, and replay of server- or user-scope events.

## ADR-017 Identity implementation choices (Phase 2)
- 2026-12-12, architect, for human review. None is hard to reverse; no advisor consultation.
  1. OIDC client: `openid-client` (MIT) behind an `OidcClient` port in identity; the in-process
     mock issuer for tests signs tokens with `jose` (MIT). Discovery runs lazily on the first
     login and is cached; failure answers `UNAVAILABLE`. Issuer URLs must be HTTPS, except a
     loopback host (127.0.0.1, localhost) for dev and tests. Claims come from the ID token only
     (no userinfo call). Confidential client (client_secret_basic) when a secret is configured,
     public client otherwise; PKCE S256 always.
  2. Callback query is not strict (issuers add `session_state`, `iss`); every failure redirects
     to `/signin-failed` and is audited as `auth.signin.failed` with a reason, never a 400.
  3. Sign-out is local: revoke the session and clear the cookie. No RP-initiated logout at the
     issuer in Phase 2 (open question for the owner: shared terminals keep the issuer session).
  4. `audit_entry` gains `source_address` (inet, NULL), written only for `auth.*` entries
     (threat model, identity R row). Taken from `request.ip`; `TRUST_PROXY` (default off)
     decides whether forwarded headers count.
  5. Auth rate limit uses `@fastify/rate-limit` with its in-memory store: the limit is per
     replica (effective limit = replicas x configured). ADR-004 rules out a shared store.
  6. Security headers are set by one Fastify hook, no helmet: CSP `default-src 'self'`,
     `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`; `nosniff`;
     `Referrer-Policy: no-referrer` (the callback URL holds the code); HSTS; COOP same-origin.
  7. Logs record the path without the query string on every route (codes, state and returnTo
     never reach logs). Request ids are always generated; an incoming `x-request-id` is ignored.
  8. Dev public origin is `http://127.0.0.1:15173` (Vite proxies `/api` to 13000), so the
     callback and cookies are same-origin with the web client. The Secure cookie works because
     browsers treat loopback as a secure context; P2-C8 confirms it by hand.
  9. Integration tests use one database per Vitest worker (`chatlab_test_<pool id>`) on the dev
     PostgreSQL, migrated once per run; the gate test step starts only PostgreSQL. Tests never
     need Keycloak.
  - Rules out: helmet, a shared rate-limit store, userinfo calls, form_post, logging query
    strings, trusting client request ids.
  - Amendment (P2-C4, for human review): `openid.allowInsecureRequests` is marked deprecated
    but is openid-client's only switch for the loopback http issuer this ADR allows. One
    `eslint-disable-next-line` with a reason covers that line; nothing else is disabled. The
    ID token signature is verified with `jose` against the issuer's JWKS, because openid-client
    skips that check for tokens received directly from the token endpoint.
## ADR-018 Phase 3 scope and implementation choices
- 2026-12-12, architect, for human review. None is hard to reverse; no advisor consultation.
  1. No realtime events in Phase 3: no gateway or bus exists until P4-2/P4-3. Use cases return
     results and the web client refetches after its own actions. Phase 4 adds publishing inside
     the same use cases; the receiver rules of `docs/events.md` and ADR-015 P1-8 item 9 apply then.
     The `subscribeDenied` half of P3-9 moves to P4-10; Phase 3 proves the channel scope loader
     answers a hidden private channel exactly like a missing id.
  2. `channel.list` returns `lastReadSeq` 0 and `unreadCount` 0 until P4-5 adds ReadState.
  3. `ServerCreationPolicy` is a required port of servers; until `app_setting` exists (Phase 6)
     `main.ts` wires a fixed "everyone" policy. Phase 6 replaces it with admin's AppSetting reader.
  4. `member.remove` and `member.ban` use cases land in Phase 3 because P3-10 needs every way a
     Membership leaves 'active'. Their routes, `member.updateRole`, `member.unban`,
     `member.listBanned` and `audit.listServer` land in P6-1.
  5. Action registry: the matrix of `docs/permissions.md` lives once in servers `domain/`, as a
     closed list of action ids. Start-up fails if any route has no `config.action` or one outside
     the list (P3-6). Each use case loads its facts in its own transaction and calls `authorize`.
  6. Per-user rate limits (invite accept; channel create and rename) use `@fastify/rate-limit`
     per-route settings keyed by user id, in memory per replica (ADR-017 item 5). Defaults:
     invite accept 10 per minute, channel create plus rename 20 per minute; both configurable.
  7. A create that would exceed 500 live channels in a server answers `CONFLICT` (count oracle
     accepted in `docs/threat-model.md`).
  8. Invite codes: 16 random bytes (128 bits) as base64url, 22 characters; stored as SHA-256;
     `code_hint` is the first 4 characters.
  9. The server applies pending migrations at start-up before listening (`docs/data-model.md#migrations`;
     closes the Phase 2 smoke gap).
  - Rules out: a stub event publisher, an unread-count port before Phase 4, a config switch for
    server creation, per-route ad hoc permission checks.
  10. P3-10 start-up check is tested at `createServers` (throws without `membershipEndedHook`,
      `membership-hook-required.test.ts`). `start()` always wires `channels.membershipEndedHook`, so it
      cannot be run unwired without mocking `createChannels`; the guard in `createServers` is the
      single place that fails closed. Reason recorded after gatekeeper round 1 so a human can review.

## ADR-019 Phase 4 scope and implementation choices
- 2026-12-12, architect, for human review. None is hard to reverse; no advisor consultation.
  1. Modules: `messaging` owns message, channel_event and read_state and exposes a
     `TimelineReader` (events after a seq, oldest retained seq, current message views) through
     its `index.ts`. `realtime` owns the `RealtimeBus` port, its adapters and the WebSocket
     gateway. Both join the eslint module-boundary list.
  2. WebSocket through `@fastify/websocket` (MIT, Fastify org, on `ws`, MIT), checked for
     licence and maintenance before it is added (CLAUDE.md rule 6). The upgrade route carries
     `config.action: 'realtime.connect'` like every route.
  3. Bus notifications are references for every scope, never content: `{ scope, type,
     serverId, channelId?, seq?, userId?, sessionId? }`. The receiving replica loads current
     rows (channelView, memberView, message views) and computes receivers at delivery. A
     channel-scope receiver set is computed once per event (users allowed `channel.read` from
     current Membership and ChannelMember rows), never cached per socket.
  4. Events published in Phase 4: the three timeline events, readStateUpdated, sessionRevoked
     ('signedOut' on sign-out, 'expired' found at heartbeat), and every server-scope event whose
     use case exists (serverUpdated, serverDeleted, channelCreated/Updated/Deleted,
     channelOrderChanged, channelMemberAdded/Removed, memberJoined/Left/Removed/Banned).
     memberRoleChanged lands with `member.updateRole` (P6-1); 'disabled' and app.* in Phase 6.
     The bus notification of a membership end or channel-member removal is the access-changed
     signal of P4-9: the gateway drops the target's subscriptions before delivering it.
  5. Unread counts: `channel.list` takes a `ReadStateReader` port implemented by messaging and
     wired in `main.ts`; the count runs in one query over the caller's visible channel ids.
  6. `attachmentIds` with any id answers `UPLOAD_NOT_READY` until Phase 5;
     `messageView.attachments` is always empty.
  7. Limits (configuration, in memory per replica, `createUserRateLimiter`): message.send 60 per
     minute per user; 10 open sockets per user (the 11th upgrade gets 429 `RATE_LIMITED`); 30
     upgrades per minute per user; 120 client frames per minute per socket (over: errorEvent
     `RATE_LIMITED`, frame ignored); 1000 subscriptions per socket.
  8. ChannelEvent pruning (72 h) waits for the job runner (Phase 5). Resume still answers
     `resyncRequired` from the oldest retained seq and the 1000-event cap.
  9. Web: at most 200 rendered message rows per channel, no virtualisation dependency; older
     pages by cursor. Server-scope events make the client refetch the affected list instead of
     patching state; an event removing the user from the open server or channel navigates to
     `/`. Reconnect backoff 1 s doubling to 30 s with full jitter, reset after `ready`.
  10. P4-8 (typing, presence) is optional and skipped unless budget remains.
  - Rules out: a virtualisation library, per-socket permission caches, content in NOTIFY or in
    channel_event, a second message store, server-scope replay.

- ADR-019 addendum (P4-C6): the bus notification schema gained an optional `reason` (signedOut|expired|disabled) so sessionRevoked can say why.

## ADR-020 Phase 5 scope and implementation choices
- 2026-12-12, architect, for human review. None is hard to reverse; no advisor consultation.
  1. Dev object store: SeaweedFS (Apache-2.0; plan/REFERENCES.md rules out archived MinIO and
     prefers it over Garage, AGPL). Pinned image, container `chatlab-seaweedfs`, S3 API on
     127.0.0.1:19333 (ADR-007), data under `$CHATLAB_DATA/volumes/seaweedfs`, access keys in
     `.env.local`, one private bucket `chatlab-dev` with CORS for the dev web origin only.
     Production S3 is external (ADR-009); the code speaks plain S3, nothing SeaweedFS-specific.
  2. S3 client: `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` (Apache-2.0, AWS),
     checked for licence and maintenance before adding. Presigned PUT signs `content-type` and
     `content-length`, so a body of another size or type fails the signature and stores nothing;
     `upload.complete` still HEADs the object (P5-6). Presigned GET sets
     `response-content-type` and `response-content-disposition`.
  3. `files` module owns `upload` and an `ObjectStore` port (presignPut, presignGet, head,
     delete). messaging reaches uploads only through an `AttachmentStore` port it declares and
     files implements, wired in `main.ts` (as ADR-019 item 5). Uploads of a message are listed
     in (created_at, id) order; no position column.
  4. Inline allow list: config `UPLOAD_INLINE_TYPES`, default `image/png,image/jpeg,image/gif,
     image/webp`. It must be a subset of `UPLOAD_ALLOWED_TYPES` and may never hold
     `text/html`, `image/svg+xml`, `application/xhtml+xml`, `text/xml`, `application/xml` or a
     JavaScript type; config load fails otherwise. Every other type is served `attachment`.
     Content types compare as lowercase media types; a type with parameters (`;`) is refused.
  5. Defaults (config): `UPLOAD_MAX_BYTES` 26214400; `UPLOAD_ALLOWED_TYPES` the four images plus
     `application/pdf,text/plain,application/zip`; 20 'requested' uploads per user
     (`RATE_LIMITED`); upload.create 30 per minute per user. No per-server storage quota yet.
  6. Errors: any `attachmentIds` entry that is missing, not 'uploaded', of another channel or
     of another uploader answers `UPLOAD_NOT_READY` (one code, no oracle). `upload.complete`
     on an 'uploaded' upload returns its view again; on 'attached' or 'expired' answers
     `UPLOAD_REJECTED`. A repeated `clientKey` compares body and the attachment id set.
  7. Jobs: a small runner in `apps/server/src/jobs/` (interval per job, transaction-scoped
     `pg_try_advisory_xact_lock`, errors logged, never thrown, stopped on close). Phase 5
     registers upload-expiry plus the two jobs deferred to it: event-prune (ADR-019 item 8)
     and session-cleanup (Phase 2 owner note). invite-expiry, purge, audit-prune: later.
  8. Web: the image preview fetches the presigned GET into a Blob with `cache: 'no-store'`,
     shows it by object URL and revokes it on unmount; previews only the four default inline
     image types. CSP gains `img-src 'self' blob:` and `connect-src 'self' <S3 public origin>`.
  - Rules out: MinIO, browser-chosen keys, public buckets or ACLs, POST-policy uploads, a
    queue table for deletes (state 'expired' with `object_deleted_at` NULL is the queue),
    malware scanning, drop and paste upload (extras), deleting objects of purged channels
    (waits for the purge job).

## ADR-021 Phase 6 scope and implementation choices
- 2026-12-12, architect, for human review. **Item 2 is hard to reverse** (second database
  role, changes deployment config); the orchestrator may take it to the advisor. Architect
  advisor consultation 1 of 2 for Phase 6 shaped items 1-4.
  1. P6-8 ruling: ADR-015 P1-8 item 13 stands as written. `audit.listServer` shows entries
     about a private channel only to server owners and to admins who are that channel's
     members; `app.audit.list` keeps all; writers store the private channel's id only (never
     name, topic, filename or text). Extension: the filter covers every entry whose scope
     resolves through a channel, message or upload (message.delete, upload.create,
     upload.read too), not only target_type 'channel'. Mechanism: `audit_entry.channel_id`
     (uuid NULL, no FK, backfilled by the migration), set by the writer. The admin module
     owns both audit routes; channels exports `auditVisibleChannelIds(serverId, userId)`
     (public channels, deleted or not, plus private ones the caller is in) and the audit query
     filters `channel_id IS NULL OR channel_id = ANY(...)` before LIMIT, in one transaction.
     A purged channel is in no list, so its entries are hidden from admins. Reason: keeps the
     audit module free of dependencies and the filter in SQL. Rules out post-paging filters,
     in-place redaction, audit SQL joining channel, message or upload tables.
  2. P6-7: a LOGIN role `chatlab_app` (DATABASE_URL) has DML on all tables but only SELECT and
     INSERT on `audit_entry`; the owner role (DATABASE_MIGRATION_URL) runs migrations only.
     The test suite runs as `chatlab_app`. FK `server_id ON DELETE SET NULL` runs as the table
     owner, so it still works. The later audit-prune job deletes through a SECURITY DEFINER
     function owned by the owner role that removes only rows older than the retention window.
     Phase 7's chart must carry both URLs (or run migrations as a separate job). Rules out a
     trigger-only guard (the owner could drop it) and `SET ROLE` on one login.
  3. Audit responses never contain `objectKey` or `source_address`: one mapper `toAuditView`
     drops them for both list routes (docs/api.md conventions); the stored rows keep them.
  4. P6-6: disabling a user revokes all sessions (sessionRevoked 'disabled'). A role change
     does NOT revoke sessions: no session caches a role, every request and every fan-out
     re-reads Membership (ADR-016), and channel.read does not depend on role, so revoking
     would sign the user out of every server for a change in one. It emits memberRoleChanged
     (the access-changed signal) and audits before and after. Amends the backlog P6-6 wording
     and docs/threat-model.md (E row "Disabled user keeps a live session", top-15 #8).
  5. Scope cuts: the private-channel members panel in the settings Channels tab is not built
     (members are managed where Phase 3 put them); the web keeps "Create server" visible and
     shows the FORBIDDEN answer when the policy is app_admins (no `/api/me` field added).

## ADR-022 Phase 7 scope and implementation choices
- 2026-12-12, architect, for human review. **Items 4 and 7 are hard to reverse or bend
  ADR-007** (migration credentials leave the app pod; one container off the `chatlab`
  network); the orchestrator may take them to the advisor.
  1. Tools run as pinned containers from the chatlab store (ADR-007 "scanners as pinned
     containers"): helm, kubeconform, trivy (existing 0.77.0) and the Playwright browser
     image. Nothing is installed on the host; caches go under `$CHATLAB_DATA/cache/<tool>`.
     Rules out host installs of helm/kubeconform and host Chromium (it lacks libgbm, libatk
     and libasound, and installing them needs sudo).
  2. Server build: esbuild (MIT, already in the lockfile; added as a direct devDependency of
     `@chatlab/server`) bundles `bin/serve.ts` and `bin/migrate.ts` with the workspace packages
     inlined and npm dependencies external. Web build: `vite build` to `apps/web/dist`.
     Rules out running tsx in production and a `tsc` emit (extensionless ESM imports).
  3. The server serves the built web assets (ADR-006) with `@fastify/static` (MIT, fastify
     org) when `WEB_ROOT` is set; unset keeps today's dev and test behaviour. Non-API GETs
     that accept HTML fall back to `index.html` (sent with `cache-control: no-cache`); hashed
     `/assets/*` are immutable. New `HOST` setting (default 127.0.0.1; the image sets 0.0.0.0).
  4. Migrations: `MIGRATE_ON_START` (default true, so dev is unchanged) and a `bin/migrate.ts`
     entry that migrates and exits. `DATABASE_MIGRATION_URL` is required only when migrating.
     The chart runs migrations in a pre-install/pre-upgrade hook Job that alone receives the
     owner URL; the Deployment sets `MIGRATE_ON_START=false` and never sees it (ADR-021 item 2).
     The `chatlab_app` role is created by the operator before install (docs/operations.md).
  5. Image: build stage `node:22-bookworm-slim`, runtime `gcr.io/distroless/nodejs22-debian12:nonroot`
     (both pinned by digest), UID 65532, `podman build --format docker` so HEALTHCHECK (an exec
     of a small node script calling `/healthz`) is kept. Name `localhost/chatlab-server`.
     No `--ignore-unfixed`: an unfixable HIGH or CRITICAL goes to docs/security-exceptions.md
     through the architect.
  6. Full gate adds, in order: image-build, trivy-image, helm-lint, manifests (kubeconform
     `-strict` against a pinned Kubernetes version, plus scripts/tests/chart.test.sh assertions
     on the rendered output). The image check runs the container read-only on the `chatlab`
     network against chatlab-postgres. The SBOM (CycloneDX, by trivy) is written by
     `scripts/sbom.sh` to `docs/sbom/`, not by the gate.
  7. Browser smoke (P7-5): Playwright runs in the pinned Playwright image, container
     `chatlab-e2e`, `--rm`, with pasta forwarding only ports 13000, 19080 and 19333 from the
     container's loopback to the host's, so the browser sees the same 127.0.0.1 origins as the
     server and Keycloak (a secure context, so Secure cookies work). It publishes and listens on
     nothing. Rules out `--network host` (shares the host namespace with the owner's
     services) and a `chatlab`-network browser (http on a non-loopback name drops Secure cookies).
     `scripts/e2e.sh` is run by hand, not by the gate; evidence goes to `logs/e2e/`.
  8. P7-6 (security-advisor) and P7-7 (simplifier) are agent runs by the orchestrator, not
     cards; P7-C6 fixes the review findings. Background jobs run on every replica. P7-C1
     proves two concurrent runs of each job end like one run; if one does not, that job takes
     a `pg_try_advisory_xact_lock` and skips when busy. No leader election.
  - Amendment to item 5 (2026-12-12, architect, P7-C2, for human review): the runtime stage is
    `gcr.io/distroless/nodejs22-debian13:nonroot` pinned by digest (`sha256:c9dc1b97b3c2…f684`,
    full digest in the Containerfile). Reason: the pinned debian12 digest is the newest upstream
    and still carries 1 CRITICAL and 7 HIGH (libc6, libssl3) that Debian fixed but distroless has
    not rebuilt; the debian13 image (Node 22.24, OpenSSL 3.5) scans with 0 HIGH or CRITICAL on
    trivy 0.77.0. Same layout (`/nodejs/bin/node`, UID 65532), and the bundle has no native
    addons, so the bookworm build stage stays. Rules out a documented exception for fixable
    findings, `--ignore-unfixed`, and a slim runtime with shell, apt and npm. Rule for later
    scans: re-pin to the newest digest first; only a finding with no fixed base goes to
    docs/security-exceptions.md with owner sign-off. A native addon would move the build stage
    to trixie.
