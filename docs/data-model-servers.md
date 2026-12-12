# Data model: server-owned tables

Tables that belong to a Server: every row carries `server_id` and is reached through it. The
conventions, the ER diagram, the identity, audit and admin tables and the migration rules are in
[data-model.md](data-model.md). These tables arrive with the phases that need them (servers and
channels in Phase 3, messaging in Phase 4, files in Phase 5).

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
(created_at, id) serves `app.server.list`; (created_by) for the FK. Read by: `server.read`, `server.list`, `server.directory`,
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
WHERE state = 'active' serves expiry; (created_by) for the FK. Checks: `expires_at <= created_at + 30 days` and
(state = 'active') = (ended_at IS NULL). Read by: `invite.list` (never the code). Hard delete 30 days after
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
unread counts and the membership-end delete; (user_id) and (added_by) for the FKs. Read by: `channelMember.list`,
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
| body | text | NULL, 1..4000 when set; NULL once deleted, and NULL on a live message that has attachments (migration 0004) |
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
limit; (state, created_at) serves the expiry job; (server_id) and (channel_id) serve the cascades. The
message FK has no cascade: a message row is never hard-deleted while an upload points at it. Read by: `channel.read` (metadata in messages),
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
