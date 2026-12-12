# Data model

PostgreSQL holds everything (ADR-004); names match contracts and the other docs.
- Ids are server-generated UUIDv7. Session ids and invite codes are random (256 and 128 bit); only
  their SHA-256 is stored (`bytea`). Timestamps are UTC `timestamptz`.
- Tenant tables carry `server_id NOT NULL` and are queried through it (nullable only on AuditEntry).
  State columns are `text` with a check listing the states of `workflows.md`. Role is a fixed list.
- Lists page by cursor on a unique key (`id`, or `seq` in a channel): default 50, max 100. Lists of
  channels and channel content filter by `channel.read` in the query, before paging (`permissions.md`).
- Only the owning module (`architecture.md#2-module-map`) touches a table; others call its export.
  "Read by" names the action ids that expose rows. Each FK not leading an index gets its own.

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
| state | text | NOT NULL, CHECK in ('active','expired','revoked') |
| created_at, last_seen_at | timestamptz | NOT NULL; last_seen_at written at most once a minute |
| idle_expires_at, absolute_expires_at | timestamptz | NOT NULL; last_seen_at + idle timeout (default 12 h); created_at + absolute timeout (default 7 days) |
| ended_at | timestamptz | NULL; set when state leaves 'active'; CHECK (state = 'active') = (ended_at IS NULL) |

Indexes: UNIQUE token_hash serves every authenticated request; (user_id) WHERE state = 'active' serves
"revoke sessions of a user"; (ended_at) serves cleanup. Read by: nobody. Hard delete 1 h after `ended_at`.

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
| return_path | text | NOT NULL, relative path starting with `/`, max 512 |
| expires_at | timestamptz | NOT NULL, created + 10 minutes |

Indexes: UNIQUE state_hash serves the callback; (expires_at) serves cleanup. Hard delete on use or expiry.

## server (Server), module servers
| Column | Type | Rule |
| --- | --- | --- |
| id | uuid | PK |
| name | text | NOT NULL, 1..100 |
| visibility | text | NOT NULL, CHECK in ('public','invite_only') |
| status | text | NOT NULL default 'active', CHECK in ('active','disabled') (P6-2) |
| created_by | uuid | NOT NULL FK app_user |
| created_at, updated_at, deleted_at | timestamptz | first two NOT NULL; deleted_at NULL, soft delete |

Indexes: (visibility, name, id) WHERE deleted_at IS NULL AND status = 'active' serves `server.directory`;
(created_at, id) serves `app.server.list`. Read by: `server.read`, `server.list`, `server.directory`,
`app.server.list`. Retention: soft-deleted servers disappear at once and are hard-deleted with every child row
(FKs ON DELETE CASCADE) and their objects after 30 days by the purge job.

## membership (Membership, carries Role), module servers
| Column | Type | Rule |
| --- | --- | --- |
| id | uuid | PK |
| server_id | uuid | NOT NULL FK server ON DELETE CASCADE |
| user_id | uuid | NOT NULL FK app_user; UNIQUE (server_id, user_id): one row per pair, reused on rejoin |
| role | text | NOT NULL default 'member', CHECK in ('owner','admin','moderator','member') |
| state | text | NOT NULL, CHECK in ('active','left','removed','banned') |
| ban_reason | text | NULL, max 500; CHECK (state = 'banned' OR ban_reason IS NULL) |
| joined_at, updated_at | timestamptz | NOT NULL |

Indexes: UNIQUE (server_id, user_id) serves every `authorize` call; (user_id) WHERE state = 'active' serves
`server.list`; (server_id, state, id) serves `member.list` and `member.listBanned`; (server_id) WHERE role =
'owner' AND state = 'active' serves the last-owner guard. Read by: `member.list`, `member.listBanned`.
Retention: lives with the server. Leaving keeps the row (state 'left') so a ban survives.

## invite (Invite), module servers
| Column | Type | Rule |
| --- | --- | --- |
| id | uuid | PK |
| server_id | uuid | NOT NULL FK server ON DELETE CASCADE |
| code_hash | bytea | NOT NULL UNIQUE, SHA-256 of the 128-bit code; the code is shown once |
| code_hint | text | NOT NULL, first 4 characters of the code, for the invite list |
| created_by | uuid | NOT NULL FK app_user |
| state | text | NOT NULL, CHECK in ('active','exhausted','expired','revoked') |
| max_uses | integer | NULL (unlimited) or CHECK 1..1000 |
| uses | integer | NOT NULL default 0, CHECK (uses >= 0 AND (max_uses IS NULL OR uses <= max_uses)) |
| expires_at | timestamptz | NOT NULL, at most 30 days after created_at |
| created_at, ended_at | timestamptz | created NOT NULL; ended NULL while active |

Indexes: UNIQUE code_hash serves `invite.accept`; (server_id, id DESC) serves `invite.list`; (expires_at)
WHERE state = 'active' serves expiry. Read by: `invite.list` (never the code). Hard delete 30 days after
`ended_at`.

## channel (Channel), module channels
| Column | Type | Rule |
| --- | --- | --- |
| id | uuid | PK |
| server_id | uuid | NOT NULL FK server ON DELETE CASCADE |
| name | text | NOT NULL, 1..80; UNIQUE (server_id, lower(name)) WHERE deleted_at IS NULL, across both visibilities; also serves `privateChannel.list` (by name, id) (a CONFLICT may tell an owner or admin a private name is taken; accepted, ADR-015 P1-8) |
| topic | text | NOT NULL default '', 0..250 |
| visibility | text | NOT NULL default 'public', CHECK in ('public','private'); set at creation, never updated |
| position | integer | NOT NULL, CHECK >= 0; server-internal, never sent to clients (gaps would reveal hidden private channels) |
| last_seq | bigint | NOT NULL default 0; raised only by `UPDATE ... RETURNING` (ADR-016) |
| created_at, updated_at, deleted_at | timestamptz | first two NOT NULL; deleted_at NULL, soft delete |

Indexes: (server_id, position, id) WHERE deleted_at IS NULL serves `channel.list` and `channel.reorder`. Read
by: `channel.list`, `channel.read`, `privateChannel.list` (id, name, member count). Retention: soft-deleted
channels are hidden at once and hard-deleted with all child rows after 30 days.

## channel_member (ChannelMember, read grant to a private channel; ADR-015 P1-8), module channels
| Column | Type | Rule |
| --- | --- | --- |
| server_id | uuid | NOT NULL FK server ON DELETE CASCADE |
| channel_id | uuid | NOT NULL FK channel ON DELETE CASCADE; PK (channel_id, user_id) |
| user_id | uuid | NOT NULL FK app_user; must hold an 'active' Membership when added |
| added_by, added_at | uuid, timestamptz | NOT NULL; added_by FK app_user |

Indexes: PK serves the step 8 check and `channelMember.list`; (server_id, user_id) serves `channel.list`,
unread counts and the membership-end delete; (added_by) for the FK. Read by: `channelMember.list`,
`privateChannel.list` (count only). Retention: hard delete on remove, leave or when the server Membership
leaves 'active'; purged with the channel.

## message (Message), module messaging
| Column | Type | Rule |
| --- | --- | --- |
| id | uuid | PK |
| server_id | uuid | NOT NULL FK server ON DELETE CASCADE |
| channel_id | uuid | NOT NULL FK channel ON DELETE CASCADE |
| author_id | uuid | NOT NULL FK app_user |
| seq | bigint | NOT NULL, the channel seq of its creation; UNIQUE (channel_id, seq) |
| client_key | uuid | NOT NULL; UNIQUE (channel_id, author_id, client_key) is the idempotency key |
| body | text | NULL, 1..4000 while live; NULL once deleted |
| state | text | NOT NULL, CHECK in ('live','deleted'); CHECK (state = 'deleted') = (body IS NULL AND deleted_at IS NOT NULL) |
| created_at, edited_at, deleted_at | timestamptz | created NOT NULL; the others NULL |
| deleted_by | uuid | NULL FK app_user |

Indexes: UNIQUE (channel_id, seq) serves history pages (`seq < cursor ORDER BY seq DESC`) and unread counts;
UNIQUE (channel_id, author_id, client_key) serves idempotent send. Read by: `channel.read`. Retention: soft
delete makes a tombstone; text is erased in the deleting transaction. Purged with its channel.

## channel_event (ChannelEvent, the replay log of ADR-016; references only), module messaging
| Column | Type | Rule |
| --- | --- | --- |
| server_id | uuid | NOT NULL FK server ON DELETE CASCADE |
| channel_id | uuid | NOT NULL FK channel ON DELETE CASCADE |
| seq | bigint | NOT NULL; PK (channel_id, seq) |
| type | text | NOT NULL, CHECK in ('messageCreated','messageEdited','messageDeleted') |
| message_id | uuid | NOT NULL FK message ON DELETE CASCADE |
| actor_id | uuid | NOT NULL FK app_user |
| at | timestamptz | NOT NULL |

Indexes: PK (channel_id, seq) serves `eventsAfter(channelId, seq)` and the oldest-seq lookup for
RESYNC_REQUIRED; (at) serves the prune job. Read by: realtime replay only. Retention: rows older than 72 hours
are pruned (`events.md`).

## upload (Upload), module files
| Column | Type | Rule |
| --- | --- | --- |
| id | uuid | PK |
| server_id | uuid | NOT NULL FK server ON DELETE CASCADE |
| channel_id | uuid | NOT NULL FK channel ON DELETE CASCADE |
| uploader_id | uuid | NOT NULL FK app_user |
| message_id | uuid | NULL FK message; CHECK (state = 'attached') = (message_id IS NOT NULL) |
| object_key | text | NOT NULL UNIQUE, `servers/{server_id}/channels/{channel_id}/{id}` |
| filename | text | NOT NULL, 1..255, display only, never part of the key |
| content_type | text | NOT NULL, from the configured allow list |
| size_bytes | bigint | NOT NULL, CHECK > 0, at most the configured limit |
| state | text | NOT NULL, CHECK in ('requested','uploaded','attached','expired') |
| created_at, updated_at, object_deleted_at | timestamptz | first two NOT NULL; object_deleted_at NULL, set when the store confirms deletion |

Indexes: (message_id) serves attachment lists with history; (uploader_id, state) serves the per-user pending
limit; (state, created_at) serves the expiry job. Read by: `channel.read` (metadata in messages),
`upload.read` (download link). Retention: object deleted on expiry, row 7 days later.

## read_state (ReadState), module messaging
| Column | Type | Rule |
| --- | --- | --- |
| server_id | uuid | NOT NULL FK server ON DELETE CASCADE |
| channel_id | uuid | NOT NULL FK channel ON DELETE CASCADE |
| user_id | uuid | NOT NULL FK app_user; PK (user_id, channel_id) |
| last_read_seq | bigint | NOT NULL, CHECK >= 0; only moves forward |
| updated_at | timestamptz | NOT NULL |

Indexes: PK serves `readState.update` and the channel list join. Unread count = live messages with `seq >
last_read_seq` (edits and deletes also take seqs, so seqs are not subtracted). Read by: the user only. Lives
with the channel; a row for a channel the user cannot read is ignored, not deleted.

## audit_entry (AuditEntry), module audit
| Column | Type | Rule |
| --- | --- | --- |
| id | uuid | PK |
| at | timestamptz | NOT NULL |
| actor_id | uuid | NULL FK app_user (NULL for system jobs and failed sign-ins) |
| server_id | uuid | NULL FK server ON DELETE SET NULL (NULL for app-wide entries) |
| action | text | NOT NULL, an action id or `auth.*` outcome from `workflows.md` |
| target_type | text | NOT NULL, an entity name |
| target_id | uuid | NULL |
| before, after | jsonb | NULL; changed fields only; never message text, codes, tokens or secrets; for a private channel never its name or topic (id only) |
| request_id | text | NOT NULL |

Indexes: (server_id, at DESC, id) serves `audit.listServer`; (at DESC, id) serves `app.audit.list`. Written
only through `audit.record` inside the changing transaction. Channel-member and `privateChannel.join` entries use
target_type 'channel' and the channel id; the user id goes in `after`. Read by: `audit.listServer` (with the row
filter of `permissions.md#audit-row-filter`), `app.audit.list`.
Retention: 365 days, then hard delete.

## app_setting (AppSetting), module admin
| Column | Type | Rule |
| --- | --- | --- |
| key | text | PK, CHECK in ('server_creation') |
| value | jsonb | NOT NULL; `server_creation` is "everyone" or "app_admins" (default "everyone") |
| updated_at, updated_by | timestamptz, uuid | updated_at NOT NULL; updated_by NULL FK app_user |

Indexes: PK. Read by: `app.settings.read`, `server.create` (internally). Kept permanently.
Retention jobs: `workflows.md#periodic-jobs`.
