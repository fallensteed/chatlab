# Backlog

One phase per session. Tick a task only when its acceptance line is proven by a test or a
command output. "Gate: fast" means `./scripts/gate.sh`. "Gate: full" means
`./scripts/gate.sh --full` (adds SonarQube and Trivy).

Phases 2 to 6 are vertical slices: each one ends with something a person can click.

---

## Phase 0: Bootstrap
Gate: full. Workers: implementer, scan-fixer. No architect cards needed; the tasks below are the cards.

- [x] P0-1 Toolchain in user space under `$CHATLAB_DATA/tools` (ADR-012): Node LTS (22 or
      newer) from the official tarball, linked into `$CHATLAB_DATA/tools/bin`, and pnpm through
      corepack. No sudo, nothing under `~/.local`, `~/.nvm` or `~/.cache`.
      Accept: versions recorded in `plan/STATE.md`; `command -v node pnpm` print paths under
      `/srv/local/chatlab-data`; `pnpm store path` is under `/srv/local/chatlab-data/cache`.
- [x] P0-2 Git: confirm branch `overnight` exists (the preflight script creates it). Add
      `.gitignore` (node_modules, dist, coverage, logs, `.env.local`), `.editorconfig`, `NOTICE`.
- [x] P0-3 Monorepo scaffold per ADR-002 and ADR-003: `apps/server`, `apps/web`,
      `packages/contracts`, `packages/tooling` (shared tsconfig, ESLint, Prettier, Vitest presets).
      Strict TypeScript. ESLint per ADR-008. Vitest with v8 coverage, thresholds 95 on lines,
      branches, functions, statements in every package.
      Accept: each package has at least one real, tested unit (for example id and pagination
      schemas in contracts, a health route in server, an app shell component in web).
- [x] P0-4 `scripts/dev.sh up|down|status`: sources `scripts/env.sh` and stops unless
      `chatlab_store_active` (ADR-012); rootless podman, network `chatlab` with subnet
      `10.89.250.0/24` (ADR-007), PostgreSQL on the ADR-007 port with a named volume. Later
      phases add services to this script. `scripts/gate.sh` and `scripts/sonar.sh` source
      `env.sh` the same way.
      Accept: `./scripts/dev.sh up` twice in a row is harmless; `status` lists only `chatlab-*`;
      `podman volume inspect` shows the volume under `/srv/local/chatlab-data/podman/storage`.
- [x] P0-5 `scripts/gate.sh` exactly per the quality-gate skill (steps, log files, summary
      lines, final `GATE PASS` or `GATE FAIL`, exit code).
- [x] P0-6 `scripts/sonar.sh up|down|scan|report`: SonarQube Community Build on the ADR-007
      port. First start: replace the default admin password, create a token, store both in
      `.env.local`. Create project `chatlab`. Create a quality gate on overall code: coverage
      at least 95, duplicated lines at most 3%, reliability, security and maintainability
      rating A, hotspots reviewed 100%; make it the project's gate. Look the endpoints up in
      the instance's own `/web_api` page; do not guess them. `report` prints at most 30 lines.
- [x] P0-7 Secret scan (gitleaks), dependency audit (`pnpm audit`), licence check and Trivy
      file system scan wired into the gate as pinned containers or local binaries.
- [x] P0-8 Install `typescript-language-server` in user space so the typescript-lsp plugin
      works. If that fails, note it in STATE and move on.
- [x] P0-9 `docs/README.md`: how to start services, run the gate, open SonarQube.

Exit: `./scripts/gate.sh --full` prints `GATE PASS` on the scaffold.

---

## Phase 1: Design pass
Gate: fast. Mostly documents plus the contracts package. Keep every document under 250 lines.

- [x] P1-1 scout: study the sources in `plan/REFERENCES.md` within the stated budget.
      Accept: `plan/REFERENCES-notes.md` has one entry per source with licence and what we adopt or reject.
- [x] P1-2 architect: review ADR-001 to ADR-011 against the notes; amend only where needed.
      Write `docs/architecture.md`: context, module map with the dependency rule, one sequence
      diagram each for a REST request and a realtime message (Mermaid). One advisor
      consultation on the whole design, outcome recorded in DECISIONS.
- [x] P1-3 data-workflow-designer: `docs/data-model.md` (ER diagram, table specs, indexes),
      `docs/workflows.md` (state machines: session, invite, membership, message, upload),
      `docs/events.md` (realtime event contract, ordering, resume protocol),
      `docs/permissions.md` (role by action matrix and the resolution rule).
- [x] P1-8 architect, then data-workflow-designer, then security-advisor (do this before P1-4):
      private channels per the 2026-12-12 amendment of ADR-015. Architect rules on the open
      points and records them in ADR-015. Then update `docs/permissions.md` (channel-member
      scope and actions), `docs/data-model.md` (channel visibility, channel membership),
      `docs/workflows.md`, `docs/events.md` (who receives channel events), `docs/api.md`,
      `docs/architecture.md` where it repeats the old rule, and `docs/threat-model.md`.
      Also settle the four open data-workflow-designer rulings listed in `plan/STATE.md`.
      Accept: no document still says every member reads every channel; P1-4 and P1-7 work
      from the updated documents.
- [x] P1-4 implementer: `packages/contracts` with zod schemas and inferred types for every
      REST payload and realtime event named in the documents. Tested to the coverage bar.
- [x] P1-5 security-advisor: `docs/threat-model.md` (STRIDE per module, top 15 threats, each
      mapped to a backlog task or a new task added to the right phase).
- [x] P1-6 frontend-designer: `docs/ui-system.md` (tokens, type scale, spacing, colours with
      contrast ratios, component list) and screen specs with loading, empty and error states
      for: sign-in, server rail with channel list, timeline, composer with attach, server
      settings, app admin, invite accept. Tokens as CSS in `apps/web/src/styles/tokens.css`.
- [x] P1-7 gatekeeper: consistency check. Same entity names everywhere; every action in the
      permission matrix maps to a route or event; every state machine transition has an owner.
      Accept: findings fixed or listed in STATE as open questions.

Exit: documents exist and agree with each other; contracts package passes the gate.

---

## Phase 2: Identity (sign-in end to end)
Gate: full.

- [x] P2-1 Add Keycloak to `scripts/dev.sh` on the ADR-007 port with an imported realm:
      client for Chatlab, users alice (app admin), bob, carol. Add an in-process mock issuer
      for automated tests.
- [x] P2-2 Server: OIDC Authorization Code with PKCE by discovery (ADR-005). Callback,
      sign-out, state and nonce checks. Config accepts any compliant issuer.
- [x] P2-3 Server: sessions in PostgreSQL. Opaque id cookie (HttpOnly, Secure, SameSite=Lax),
      idle and absolute timeout, rotation on sign-in, revoke. CSRF defence on state-changing routes.
- [x] P2-4 Server: user record created on first sign-in (unique on issuer plus subject).
      App admin assigned from a configured claim or subject list. `GET /api/me`.
- [x] P2-5 Server foundations: error envelope, request ids, structured logs without personal
      data, `/healthz`, `/readyz`, rate limit on auth routes, security headers.
- [x] P2-6 Audit log table and writer; sign-in, sign-out and failures recorded.
- [x] P2-7 Web: app shell from the UI system, sign-in redirect, signed-in header, sign-out,
      route guard. Lint rule banning browser storage APIs (ADR-006).
- [x] P2-8 `docs/sso.md`: setup steps for Keycloak and for Authentik (redirect URIs, claims).
- [x] P2-9 Redirect safety: exact redirect URI from config; post-sign-in return path accepted only if relative (from threat model).
- [x] P2-10 Log redaction tests: tokens, cookies, message bodies and personal data never logged; CR/LF in values escaped (from threat model).

Accept: an integration test walks the whole code flow against the mock issuer; tests cover
session fixation, expired session, CSRF rejection and a tampered state value.

---

## Phase 3: Servers, rooms, roles
Gate: full.

- [x] P3-1 Servers: create, rename, delete; visibility public or invite-only; public directory.
- [x] P3-2 Membership: join public server, leave, list members.
- [x] P3-3 Invites: create with expiry and maximum uses, revoke, accept; state machine per
      `docs/workflows.md`.
- [x] P3-4 Channels: create, rename, reorder, set topic, delete (soft). Public or private
      (ADR-015); add and remove members of a private channel. Accept: a server member who is
      not in a private channel cannot list it, read it, receive its events or replay it.
- [x] P3-5 Roles: owner, admin, moderator, member. Permission resolution is one pure
      function with table-driven tests covering every cell of `docs/permissions.md`.
- [x] P3-6 Authorisation is deny by default. A test fails if any route lacks a declared
      permission. Cross-server access tests (member of A cannot read or change B).
- [x] P3-7 Web: server rail, create server, join by directory, accept invite, channel list,
      basic server settings.
- [x] P3-8 Invite codes of at least 128 random bits; rate limit on invite acceptance (from threat model).
- [x] P3-9 Private channel leak tests: for each role, owner included, without a ChannelMember row, `NOT_FOUND` and `subscribeDenied` are identical to a missing id; `channel.list` and its order data reveal no hidden channel (no raw position gaps, per the architect's ruling); name CONFLICT carries no id; per-user rate limit on channel create and rename (from threat model).
- [x] P3-10 `MembershipEndedHook` fails closed: no default no-op, startup fails if it is unwired, deletes run in the Membership transaction (rollback test); leave, remove or ban, then rejoin by directory or invite, restores no private channel (from threat model).

Accept: two users in different servers cannot see each other's data in any list or detail route.

---

## Phase 4: Messaging and realtime
Gate: full.

- [x] P4-1 Messages: send with an idempotency key, edit, soft delete. Each channel has a
      strictly increasing sequence number. History by cursor.
- [x] P4-2 `RealtimeBus` interface with the PostgreSQL LISTEN/NOTIFY implementation (ADR-004).
- [x] P4-3 WebSocket gateway: session cookie checked on upgrade, origin check, subscribe only
      to channels the user may read, events typed from contracts, heartbeat, backpressure limit.
- [x] P4-4 Resume: client sends last seen sequence per channel; server fills the gap or tells
      the client to reload history.
- [x] P4-5 Read state: last read sequence per user and channel; unread counts.
- [x] P4-6 Per-user rate limits on send and on connections.
- [x] P4-7 Web: timeline with windowing, composer, optimistic send with reconcile, edit and
      delete, reconnect with backoff, unread badges.
- [x] P4-8 (skipped) Optional if budget allows: typing indicator and presence, both ephemeral.
- [x] P4-9 Gateway drops subscriptions when access is lost (role change, removal, ban, disable) via an access-changed event (from threat model).
- [x] P4-10 Private channel fan-out: a connected non-member (owner and admin included) receives no channelCreated, channelUpdated, channelDeleted, timeline, channelMember or typing event of a private channel; channelMember.remove and leave close that channel's subscriptions at once; resume and replay re-check ChannelMember rows (from threat model).
- [x] P4-11 Query-level filtering: history pages, unread counts, totals, `hasMore` cursors and any search are identical with and without a hidden private channel; the filter runs before paging (from threat model).

Accept: an integration test with two connected clients shows ordered delivery; a reconnect
test shows no lost or duplicated message; a non-member cannot subscribe.

---

## Phase 5: Files
Gate: full.

- [x] P5-1 Add a maintained S3-compatible store to `scripts/dev.sh` (see REFERENCES notes).
- [x] P5-2 Storage adapter: presigned upload and download with short lifetimes; object key
      scoped by server and channel; nothing public.
- [x] P5-3 Upload lifecycle per `docs/workflows.md`: requested, uploaded, attached, expired.
      Size limit and content-type allow list from config. Cleanup job for expired uploads.
- [x] P5-4 Attachments on messages. Download link issued only after a permission check.
- [x] P5-5 Web: attach from composer, progress, attachment row, image preview held in memory only.
- [x] P5-6 Verify object size and content type after upload; downloads use `Content-Disposition: attachment` unless on the inline allow list (from threat model).

Accept: a user who loses channel access can no longer obtain a download link; oversized and
disallowed uploads are refused before any bytes are stored.

---

## Phase 6: Administration
Gate: full.

- [x] P6-1 Server admin: member list, change role, remove, ban and unban, manage invites,
      manage channels, view the server's audit log.
- [x] P6-2 App admin: list and disable users, list, disable and delete servers, app settings
      (who may create servers), view the global audit log.
- [x] P6-3 Every admin action writes an audit entry with actor, target, before and after.
- [x] P6-4 Privilege tests: server admin cannot call app admin routes; admin of A cannot act
      on B; nobody can raise their own role; the last owner cannot be removed.
- [x] P6-5 Web: server settings screens and app admin screens from the UI system.
- [x] P6-6 Disabling a user revokes their sessions and emits access-changed (from threat model).
      A role change does not revoke sessions; it emits access-changed and permissions are
      re-checked on every request (ADR-021 item 4, owner confirmed 2026-12-12).
- [x] P6-7 Audit table append-only: application database role has insert and select only; test proves update and delete fail (from threat model).
- [x] P6-8 Private channels in the server audit: entries about a private channel hold its id only (writer test), and `audit.listServer` filters them per the architect's ruling (proposed: owners and that channel's members only; `app.audit.list` keeps all) (from threat model).

Accept: the privilege tests pass and each admin screen has loading, empty and error states.

---

## Phase 7: Delivery hardening
Gate: full, plus image and chart checks.

- [ ] P7-1 `Containerfile`: multi-stage, non-root, read-only root file system friendly,
      health check. Server serves the built web assets (ADR-006). Image builds with podman.
- [ ] P7-2 Helm chart `deploy/helm/chatlab` per ADR-009: Deployment with 2 replicas and
      probes, Service, Ingress that allows WebSocket, autoscaler, disruption budget, network
      policy, migration Job, values for external PostgreSQL, S3 and OIDC.
      Accept: `helm lint` and a schema check of the rendered manifests pass in the gate.
- [ ] P7-3 Trivy image scan with no HIGH or CRITICAL. Software bill of materials in `docs/sbom/`.
- [ ] P7-4 SonarQube: gate green, no open issue above low severity, all hotspots reviewed.
- [ ] P7-5 Browser smoke test (Playwright, Chromium only) against the dev stack: sign in,
      create server, create channel, send message, second user receives it, upload a file.
- [ ] P7-6 security-advisor reviews sign-in, sessions, authorisation, WebSocket and upload
      code against `docs/threat-model.md`. Findings fixed or recorded with owner sign-off needed.
- [ ] P7-7 Whole-branch simplification pass by the simplifier, then the gate again.
- [ ] P7-8 Docs: root `README.md` quick start, `docs/operations.md` (configuration, migrations,
      backup, scaling notes), `docs/testing.md`.

Accept: a newcomer can follow the README from clone to a running app on this machine.

---

## Phase 8: Mobile groundwork (stretch)
Gate: fast.

- [ ] P8-1 `docs/mobile-design.md`: storage decision with numbers (what is cached, for how
      long, how it is encrypted and wiped), contentless push, sign-in per RFC 8252, mapping
      to OWASP MASVS controls, offline behaviour.
- [ ] P8-2 `packages/client-core`: API client and the sync state machine as pure TypeScript,
      shared by web and mobile, tested to the coverage bar. Move the web client onto it if
      that is a small change.
- [ ] P8-3 `apps/mobile`: Expo skeleton with sign-in, server list and a read-only timeline.
      Logic unit-tested. No device builds.

Accept: gate passes with the new packages included in coverage.
