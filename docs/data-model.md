# Data model

PostgreSQL holds everything (ADR-004); names match contracts and the other docs. This file holds the
conventions, the ER diagram, the identity, audit and admin tables and the migration rules. The tables
owned by a Server (server, membership, invite, channel, channel_member, message, channel_event,
upload, read_state) are in [data-model-servers.md](data-model-servers.md).
- Ids are server-generated UUIDv7. Session ids and invite codes are random (256 and 128 bit); only
  their SHA-256 is stored (`bytea`). Timestamps are UTC `timestamptz`, supplied by the server code
  (the pure rules take `now`), so no column has a time default.
- Tenant tables carry `server_id NOT NULL` and are queried through it (nullable only on AuditEntry).
  State columns are `text` with a check listing the states of `workflows.md`. Role is a fixed list.
- Lists page by cursor on a unique key (`id`, or `seq` in a channel): default 50, max 100. Lists of
  channels and channel content filter by `channel.read` in the query, before paging (`permissions.md`).
- Only the owning module (`architecture.md#2-module-map`) touches a table; others call its export.
  "Read by" names the action ids that expose rows. Each FK not leading an index gets its own.
- Lengths in the "Rule" column are CHECKs on `char_length`.

```mermaid
erDiagram
  app_user ||--o{ session : has
  app_user ||--o{ membership : holds
  server ||--o{ membership : has
  server ||--o{ invite : issues
  server ||--o{ channel : contains
  channel ||--o{ channel_member : grants
  app_user ||--o{ channel_member : joins
  channel ||--o{ message : holds
  channel ||--o{ channel_event : logs
  message ||--o{ channel_event : references
  message ||--o{ upload : attaches
  channel ||--o{ upload : scopes
  app_user ||--o{ message : writes
  app_user ||--o{ upload : uploads
  app_user ||--o{ read_state : tracks
  channel ||--o{ read_state : tracked_by
  app_user ||--o{ audit_entry : acts
  server ||--o{ audit_entry : scopes
  login_attempt
  app_setting
```

## app_user (User), module identity
| Column | Type | Rule |
| --- | --- | --- |
| id | uuid | PK |
| issuer, subject | text | NOT NULL, the OIDC `iss` and `sub`; UNIQUE (issuer, subject) |
| display_name | text | NOT NULL, 1..80, refreshed from claims at sign-in |
| email | text | NULL, from claims, shown only to app admins |
| is_app_admin | boolean | NOT NULL default false, recomputed at every sign-in from the configured claim or subject list (P2-4) |
| status | text | NOT NULL default 'active', CHECK in ('active','disabled') |
| created_at, updated_at | timestamptz | NOT NULL |

Indexes: UNIQUE (issuer, subject) serves sign-in lookup; (created_at, id) serves `app.user.list`. Read by:
`me.read` (self), `member.list` (display_name only), `app.user.list`. Retention: disabled, never hard-deleted
in v1.

## session (Session), module identity
| Column | Type | Rule |
| --- | --- | --- |
| id | uuid | PK, internal only, never sent to the browser |
| token_hash | bytea | NOT NULL UNIQUE, SHA-256 of the cookie value (ADR-005) |
| user_id | uuid | NOT NULL FK app_user ON DELETE CASCADE |
| state | text | NOT NULL default 'active', CHECK in ('active','expired','revoked') |
| created_at, last_seen_at | timestamptz | NOT NULL; last_seen_at written at most once a minute |
| idle_expires_at, absolute_expires_at | timestamptz | NOT NULL; last_seen_at + idle timeout (default 12 h); created_at + absolute timeout (default 7 days) |
| ended_at | timestamptz | NULL; set when state leaves 'active'; CHECK (state = 'active') = (ended_at IS NULL) |

Indexes: UNIQUE token_hash serves every authenticated request; (user_id) WHERE state = 'active' serves
"revoke sessions of a user" and the FK (users are never hard-deleted in v1); (ended_at) serves cleanup.
Read by: nobody. Hard delete 1 h after `ended_at`.

## login_attempt (LoginAttempt), module identity
OIDC state between login redirect and callback. The browser holds only the binding cookie (ADR-005
clarification: random 256-bit, HttpOnly, Secure, SameSite=Lax, 10 min, cleared at the callback).
| Column | Type | Rule |
| --- | --- | --- |
| id | uuid | PK |
| binding_hash | bytea | NOT NULL UNIQUE, SHA-256 of the binding cookie value |
| state_hash | bytea | NOT NULL UNIQUE, SHA-256 of the OIDC `state` |
| nonce | text | NOT NULL |
| code_verifier | text | NOT NULL; the PKCE verifier must be sent in clear to the issuer, so it cannot be hashed; single use, 10 minute life |
| return_path | text | NOT NULL, 1..512, CHECK starts with `/` (the full rule is the pure `returnTo` check) |
| expires_at | timestamptz | NOT NULL, created + 10 minutes |

Indexes: UNIQUE state_hash serves the callback; UNIQUE binding_hash keeps bindings distinct; (expires_at)
serves cleanup. Read by: nobody. Hard delete on use or expiry.

## audit_entry (AuditEntry), module audit
| Column | Type | Rule |
| --- | --- | --- |
| id | uuid | PK |
| at | timestamptz | NOT NULL |
| actor_id | uuid | NULL FK app_user (NULL for system jobs and failed sign-ins) |
| server_id | uuid | NULL FK server ON DELETE SET NULL (NULL for app-wide entries); the FK is added by the migration that creates `server` (Phase 3) |
| action | text | NOT NULL, an action id or `auth.*` outcome from `workflows.md` |
| target_type | text | NOT NULL, an entity name |
| target_id | uuid | NULL |
| channel_id | uuid | NULL, no FK (survives a purge); the channel the entry's scope resolves through (channel, message or upload), set by the writer; filters `audit.listServer` |
| before, after | jsonb | NULL; changed fields only; never message text, codes, tokens or secrets; for a private channel never its name or topic (id only) |
| request_id | text | NOT NULL |
| source_address | inet | NULL; the client address (`request.ip`, ADR-017 item 4); CHECK (source_address IS NULL OR action LIKE 'auth.%') |

Indexes: (server_id, at DESC, id) serves `audit.listServer`; (at DESC, id) serves `app.audit.list`;
(actor_id) serves the FK. Written only through `audit.record` inside the changing transaction.
Channel-member and `privateChannel.join` entries use target_type 'channel' and the channel id; the user id
goes in `after`. Read by: `audit.listServer` (with the row filter of `permissions.md#audit-row-filter`;
`source_address` is never shown there, `auth.*` entries carry no server), `app.audit.list`.
Retention: 365 days, then hard delete through a SECURITY DEFINER function owned by the owner role (ADR-021
item 2). The Phase 6 migration backfilled `channel_id`: target_type 'channel' takes target_id; 'message' and
'upload' take their row's channel_id (rows already gone stay NULL).

## app_setting (AppSetting), module admin
| Column | Type | Rule |
| --- | --- | --- |
| key | text | PK, CHECK in ('server_creation') |
| value | jsonb | NOT NULL; `server_creation` is "everyone" or "app_admins" (default "everyone") |
| updated_at, updated_by | timestamptz, uuid | updated_at NOT NULL; updated_by NULL FK app_user |

Indexes: PK. Read by: `app.settings.read`, `server.create` (internally). Kept permanently. Created in
Phase 6.

## Migrations
- Each module declares its tables in Drizzle (`apps/server/src/modules/<module>/adapters/schema.ts`).
  `drizzle-kit generate` writes the SQL into `apps/server/drizzle/`; the SQL is checked in and reviewed in
  the card that needs it. Forward-only: a released migration is never edited.
- `migrate` (`apps/server/src/db/migrate.ts`) applies pending files in order and records them; running it
  again changes nothing. The server runs it at start-up.
- A migration must be safe while the previous server version runs: add first, remove in a later release.
- A table is created by the phase that first uses it; a foreign key to a table of a later phase is added by
  that phase's migration (today: `audit_entry.server_id`).
- Integration tests use one database per Vitest worker, `chatlab_test_<pool id>`, created and migrated once
  per run and emptied between tests (ADR-017 item 9).

## Database roles
ADR-021 item 2. The owner role (`DATABASE_MIGRATION_URL`) owns every object and runs only the start-up
migration, on a connection closed afterwards. The LOGIN role `chatlab_app` (`DATABASE_URL`) serves all
requests and jobs: SELECT, INSERT, UPDATE, DELETE on every table in schema `public` and USAGE on its
sequences, but only SELECT and INSERT on `audit_entry`; never TRUNCATE, never the `drizzle` schema. Default
privileges cover later tables only when the owner role creates them. FK actions (`audit_entry.server_id
ON DELETE SET NULL`) run as the table owner, so they still work. The grant migration fails if `chatlab_app`
is missing; `./scripts/dev.sh up` creates it once (password `CHATLAB_APP_DB_PASSWORD` in `.env.local`), and
the test suite runs as it.

## Retention jobs
Schedules and side effects: `workflows.md#periodic-jobs`.
