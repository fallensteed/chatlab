# Architecture

Chatlab is one deployable TypeScript server (ADR-002, ADR-003) with a web client it serves
itself (ADR-006). PostgreSQL is the only stateful service we run (ADR-004); files go to an
S3-compatible store; sign-in is OIDC only (ADR-005). This document fixes the shape of the
system. Tables, payloads and the permission matrix live in `data-model.md`, `events.md`,
`api.md` and `permissions.md`.

## 1. System context

```mermaid
flowchart LR
  user["Person in a browser"]
  web["Web client (React, memory only)"]
  srv["Chatlab server (Fastify, N replicas)"]
  pg[("PostgreSQL: data, sessions, audit, event log")]
  s3[("S3-compatible store: file objects")]
  idp["OIDC provider (Keycloak or Authentik)"]
  user --> web
  web -- "HTTPS REST and WebSocket, session cookie" --> srv
  web -- "presigned PUT and GET, short-lived" --> s3
  srv -- "SQL, LISTEN and NOTIFY" --> pg
  srv -- "presign, head, delete" --> s3
  srv -- "discovery, code exchange with PKCE" --> idp
  user -- "sign-in page" --> idp
```

External actors: the person (through the web client, later the mobile app), the OIDC
provider, and the operator who sets configuration and secrets (ADR-009). The browser never
sees an OIDC token and never talks to PostgreSQL. It talks to the store only with a
presigned URL the server issued after a permission check (see
`plan/REFERENCES-notes.md#aws-s3-presigned-urls`).

## 2. Module map

All server code lives under `apps/server/src/modules/<module>/`.

| Module | Owns (entities) | Exports to other modules | Uses |
| --- | --- | --- | --- |
| identity | User, Session, LoginAttempt | resolve session from cookie, current user, revoke sessions of a user | audit |
| servers | Server, Membership, Role (fixed list), Invite | the permission check `authorize`, membership lookups; ports `MembershipEndedHook`, `ServerCreationPolicy` | identity, audit |
| channels | Channel, ChannelMember | channel lookup, `loadChannelScope` (visibility, deleted, caller is a ChannelMember), channel list filtered by `channel.read`; implements `MembershipEndedHook` | servers, audit |
| messaging | Message, ChannelEvent, ReadState | timeline read (`eventsAfter(channelId, seq)`), history page | channels, servers, realtime (bus port), files, audit |
| realtime | no tables | `RealtimeBus` and `TimelineReader` ports, WebSocket gateway | servers, channels |
| files | Upload | presign upload and download, attach upload to message | servers, channels, audit |
| admin | AppSetting | app-wide actions, settings; implements `ServerCreationPolicy` | identity, servers, channels, audit |
| audit | AuditEntry | `record(entry)`, audit queries for admin screens | none |

Role is a fixed list (owner, admin, moderator, member) stored on Membership, not a table
(ADR-015). ChannelEvent (the replay log, ADR-016) and AppSetting (who may create servers,
P6-2) were accepted with ADR-016; LoginAttempt, ReadState and ChannelMember (private
channels) with the ADR-015 P1-8 rulings. A channel is public (every server member reads
it) or private (only its ChannelMembers read it, owners included; `permissions.md`).

Dependencies point one way: no cycle is allowed. The order is audit, identity, servers,
channels, files, realtime, messaging, admin; a module uses only modules before it.
Realtime declares two ports: `RealtimeBus` (messaging publishes through it) and
`TimelineReader` (realtime replays through it). Messaging's `eventsAfter` implements
`TimelineReader`, and the composition root (`apps/server/src/main.ts`) wires it in, so
realtime never imports messaging. Servers declares two ports the same way:
`MembershipEndedHook` (channels implements it and deletes the user's ChannelMember rows
when a Membership leaves 'active') and `ServerCreationPolicy` (admin implements it from
AppSetting). The module order does not change.

## 3. Inside a module and the dependency rule

```
modules/<module>/
  domain/      pure rules (types, decisions, state transitions) and ports.ts (interfaces)
  domain/use-cases/   orchestration: load via port, decide via rule, save via port
  adapters/    Drizzle repositories, S3 client, OIDC client, LISTEN/NOTIFY bus
  http/        Fastify routes: parse with contracts, call one use case, map the result
  index.ts     the only file other modules may import
```

Rules a lint check can enforce (an ESLint `no-restricted-imports` rule, added with the
first module in Phase 2):

1. `domain/` imports only `domain/` of the same module, `packages/contracts` types and
   other modules' `index.ts`. It never imports `adapters/`, `http/`, Fastify, Drizzle,
   `pg` or an S3 client.
2. Pure rules take values and return values. No clock, no randomness, no I/O: the use
   case passes `now` and generated ids in.
3. Use cases depend on interfaces in `domain/ports.ts` only. Tests run them against
   in-memory fakes; adapters get their own integration tests against PostgreSQL.
4. `http/` holds no business rule. A route declares its permission action id
   (`permissions.md`), its request and response schema (`api.md`), and calls one use case.
5. A module never reads another module's tables. It calls the other module's export.
6. `adapters/` is the only place that knows SQL, S3 or OIDC wire details.

One request runs in one database transaction, opened by the use case through a
`UnitOfWork` port. Adapters receive the transaction handle; nothing commits halfway.

## 4. REST request path

Every route goes through the same steps. Deny is the default: a route with no declared
action id fails a startup check (P3-6).

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant F as Fastify hooks
  participant I as identity
  participant S as servers (authorize)
  participant U as Use case (domain)
  participant A as Adapters
  participant P as PostgreSQL
  B->>F: POST /api/servers/S1/channels with session cookie
  F->>F: Check Origin header and content type, assign request id
  F->>I: resolveSession(cookie value)
  I->>P: Find session by SHA-256 of the id, check idle and absolute expiry
  P-->>I: Session row and user
  I-->>F: Current user, or 401 UNAUTHENTICATED
  F->>F: Parse body with channelCreateRequest schema, or 400 VALIDATION_FAILED
  F->>S: authorize(user, channel.create, server S1)
  S->>P: Load membership of user in S1
  S-->>F: allow, or 403 FORBIDDEN (404 NOT_FOUND if not a member)
  F->>U: createChannel(command, now, newId)
  U->>A: Begin unit of work
  A->>P: INSERT channel, INSERT audit entry
  A->>P: pg_notify with a server-scope reference
  A->>P: COMMIT
  U-->>F: Channel
  F-->>B: 201 with channelCreateResponse
```

Notes:
- Non-members get the same answer as for a missing resource, so ids of other servers
  leak nothing (tenancy, P3 accept rule).
- Errors use one envelope (defined in `api.md`); logs carry the request id, never the
  cookie, tokens or message text.
- The session cookie value is a random 256-bit id; only its hash is stored (ADR-005
  clarification).

## 5. Realtime path

The `RealtimeBus` interface is declared in `modules/realtime/domain/ports.ts`:
`publish(tx, ref)` inside a transaction, and `subscribe(handler)` once per replica. The
PostgreSQL adapter uses `pg_notify`, which delivers only when the transaction commits. The
in-memory adapter (tests, single process) delivers after the unit of work commits. The
WebSocket gateway lives in the realtime module and holds connections; it never runs slow
work (`plan/REFERENCES-notes.md#zulip-architecture-overview`).

```mermaid
sequenceDiagram
  autonumber
  participant CA as Client A
  participant R1 as Replica 1 (messaging)
  participant P as PostgreSQL
  participant R2 as Replica 2 (realtime)
  participant CB as Client B
  CA->>R1: POST /api/channels/C1/messages with idempotency key
  R1->>R1: Session, authorize message.send, validate
  R1->>P: BEGIN
  R1->>P: UPDATE channel SET last_seq = last_seq + 1 RETURNING last_seq
  R1->>P: INSERT message and INSERT channel_event (type, message id, seq 42)
  R1->>P: pg_notify with reference channel C1, seq 42
  R1->>P: COMMIT
  R1-->>CA: 201 with the message and seq 42
  P-->>R2: Notification channel C1, seq 42
  R2->>P: TimelineReader eventsAfter(C1, last fanned-out seq) up to 42
  R2->>R2: Drop sockets whose user may no longer read C1 (membership, private channel)
  P-->>R2: Events 41 and 42 if 41 was missed, else 42
  R2-->>CB: messageCreated event, seq 42
  Note over CA,CB: Every replica does the same for its own sockets, Client A included
  Note over CA,R1: Client A matches its pending message by idempotency key
```

Ordering and resume (details in `events.md`, decision in ADR-016):
- `last_seq` comes from a row-locking `UPDATE ... RETURNING` in the same transaction as
  the Message and ChannelEvent writes, never from a PostgreSQL SEQUENCE. The lock
  serialises writers, so per-channel commit order equals seq order.
- ChannelEvent and notifications carry references (type, message id, seq), never message
  text. Fan-out and replay load the current Message row, so text reaches only authorised
  sockets.
- Each replica LISTENs on one dedicated connection outside the query pool, remembers the
  last seq it fanned out per channel and fills gaps from the log. After that connection
  reconnects it catches up every subscribed channel from the log first.
- A reconnecting client sends its last seq per channel. The server replays every later
  event, or answers RESYNC_REQUIRED when the seq is older than the 72-hour retention (below
  the oldest retained seq minus one) or more than 1000 events behind. Defaults, configurable.
- Server- and user-scope events (channel created, renamed or deleted; channel member added
  or removed; member joined, left or banned; role changed; session revoked) carry no seq
  and are never replayed. Events of a private channel reach only its ChannelMembers. After
  any reconnect the client refetches its servers, channels and memberships, then resumes.
- The upgrade requires the session cookie and an allowed `Origin` (ADR-005). A socket
  subscribes to a channel only after `authorize(user, channel.read, ...)` with the scope
  from `loadChannelScope`, and fan-out and replay re-check server membership and, for a
  private channel, ChannelMember rows. A ban, removal, role change, channel-member removal
  or session revoke closes the affected subscriptions or sockets.

## 6. Background work

No queue service. Periodic jobs (expire uploads, prune ChannelEvent past the window,
delete expired sessions) run inside the server on an interval. Each job takes a
PostgreSQL advisory lock first, so only one replica runs it at a time. A job is a use case
like any other and is tested the same way.

## 7. Cross-cutting

- **Configuration**: environment variables parsed by one zod schema at start; the server
  refuses to start on a missing or invalid value. Secrets come only from the environment
  (ADR-009) and are never logged.
- **Logging**: Fastify's JSON logger with redaction of `cookie`, `authorization`,
  `set-cookie` and any field named `token` or `secret`. User input is logged only as ids.
- **Audit**: every admin action and every sign-in outcome calls `audit.record` inside the
  same transaction as the change, so a change without its audit entry cannot commit.
- **Health**: `/healthz` (process alive) and `/readyz` (database reachable, bus listening).
- **Web assets**: the server serves the built web client from the same origin, so the
  cookie stays same-origin and CORS stays closed.

## 8. Deployment shape

One OCI image, run as N replicas behind the platform's ingress (ADR-009). Replicas share
nothing but PostgreSQL and the store: no sticky sessions are needed, because a WebSocket
on any replica receives every notification. Dev runs one replica against the ADR-007
containers.

## 9. What this document rules out

- A second stateful service (Redis, NATS, RabbitMQ) for fan-out or jobs.
- Cross-module table access and adapter imports from domain code.
- Tokens, message text or personal data in NOTIFY payloads or logs.
- Per-connection server-side event queues (Zulip style); resume is per channel from the log.
