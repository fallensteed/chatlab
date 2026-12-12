# Workflows

One state machine per lifecycle. States are the values of the `state` check constraints
in `data-model.md`, the contract enums and the code. For each machine one pure function
`next(state, trigger, facts)` returns the new state or a refusal; a table test covers
every pair of state and trigger (pairs not listed are refused). Triggers are permission
action ids (`permissions.md`) or named jobs. "Event" is the realtime event name
(`events.md`); "-" means none. "Audit" is the AuditEntry `action`; "-" means none.
Everything in one row happens in one transaction; object-store deletes run in jobs after
commit.

## Session (module identity)

```mermaid
stateDiagram-v2
  [*] --> active: auth.callback
  active --> active: request
  active --> expired: timeout
  active --> revoked: session.revoke
  active --> revoked: app.user.disable
  expired --> [*]: session-cleanup
  revoked --> [*]: session-cleanup
```

| From | Trigger | Guard | To | Owner | Side effects | Event | Audit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| (none) | auth.callback | LoginAttempt found by state hash, not expired, binding cookie matches; code exchange with PKCE succeeds; ID token valid, nonce matches; User not 'disabled' | active | identity | upsert User (issuer, subject), refresh claims and `is_app_admin`; delete LoginAttempt; clear the binding cookie; end any session whose cookie came with the request; set new cookie (rotation) | - | auth.signin.succeeded |
| (none) | auth.callback | any guard above fails | (none) | identity | delete LoginAttempt if found; clear the binding cookie; redirect to sign-in error page | - | auth.signin.failed |
| active | request | now < idle and absolute expiry | active | identity | move `idle_expires_at` (at most once a minute) | - | - |
| active | timeout (request or session-cleanup sees an expiry passed) | now >= either expiry | expired | identity | set `ended_at`; answer 401; close the session's sockets | sessionRevoked | - |
| active | session.revoke | the session is the caller's | revoked | identity | set `ended_at`; clear cookie; close the session's sockets | sessionRevoked | auth.signout |
| active | app.user.disable | caller is app admin | revoked | admin via identity | every active session of the user; close sockets | sessionRevoked | app.user.disable (one entry for the user) |
| expired, revoked | session-cleanup | `ended_at` older than 1 h | (deleted) | identity | hard delete row | - | - |

## Invite (module servers)

```mermaid
stateDiagram-v2
  [*] --> active: invite.create
  active --> active: invite.accept
  active --> exhausted: invite.accept last use
  active --> expired: invite-expiry
  active --> revoked: invite.revoke
  exhausted --> [*]: invite-expiry
  expired --> [*]: invite-expiry
  revoked --> [*]: invite-expiry
```

| From | Trigger | Guard | To | Owner | Side effects | Event | Audit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| (none) | invite.create | `permissions.md` matrix; `max_uses` null or 1..1000; `expires_at` 1 h to 30 days ahead | active | servers | random 128-bit code; store hash and hint; return code once | - | invite.create |
| active | invite.accept | `inviteUsable`; caller not already 'active' member; `max_uses` null or `uses + 1 < max_uses` | active | servers | `uses + 1`; Membership join (below) | memberJoined | invite.accept |
| active | invite.accept | `inviteUsable`; caller not already 'active' member; `uses + 1 = max_uses` | exhausted | servers | `uses + 1`; set `ended_at`; Membership join | memberJoined | invite.accept |
| active | invite.accept | caller already an 'active' member | active | servers | none; return the existing Membership (idempotent) | - | - |
| active | invite-expiry (job, or accept seeing it) | now >= `expires_at` | expired | servers | set `ended_at`; an accept gets `INVITE_INVALID` | - | - |
| active | invite.revoke | matrix (`creator` guard for moderators) | revoked | servers | set `ended_at` | - | invite.revoke |
| exhausted, expired, revoked | invite-expiry | `ended_at` older than 30 days | (deleted) | servers | hard delete row | - | - |

## Membership (module servers)

```mermaid
stateDiagram-v2
  [*] --> active: server.create, server.join, invite.accept
  active --> active: member.updateRole
  active --> left: member.leave
  active --> removed: member.remove
  active --> banned: member.ban
  left --> active: server.join, invite.accept
  removed --> active: server.join, invite.accept
  left --> banned: member.ban
  removed --> banned: member.ban
  banned --> removed: member.unban
```

| From | Trigger | Guard | To | Owner | Side effects | Event | Audit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| (none) | server.create | `creation` (AppSetting, read through the `ServerCreationPolicy` port that admin implements and `main.ts` wires, as with `TimelineReader`) | active | servers | insert Server; Membership role 'owner'; no channel (the client offers to create one) | - | server.create |
| (none), left, removed | server.join | `joinable` | active | servers | role 'member'; `joined_at` = now | memberJoined | member.join |
| (none), left, removed | invite.accept | `inviteUsable` | active | servers | role 'member'; Invite row above | memberJoined | invite.accept |
| active | member.updateRole | `rank` | active | servers | set role; re-check the target's live subscriptions | memberRoleChanged | member.updateRole (before, after role) |
| active | member.leave | `lastOwner` | left | servers | role 'member'; membership end (below); close subscriptions | memberLeft | member.leave |
| active | member.remove | `rank` | removed | servers | role 'member'; membership end; close subscriptions | memberRemoved | member.remove (before role) |
| active, left, removed | member.ban | `rank` (on the stored role when not 'active'); not self | banned | servers | role 'member'; store reason; membership end if it was 'active'; close subscriptions | memberBanned | member.ban (before state, reason) |
| banned | member.unban | matrix | removed | servers | clear reason | - | member.unban |

A banned user cannot join or accept an invite (`BANNED`). Rows live as long as the Server.
**Membership end**: when a Membership leaves 'active', the servers use case calls the
`MembershipEndedHook` port (declared in servers `domain/ports.ts`, implemented by channels,
wired in `main.ts`), which deletes the user's ChannelMember rows in that server in the same
transaction. It emits no channelMemberRemoved and writes no audit entry of its own: the
member event and audit entry of the row above cover it, and a rejoin restores nothing.

## Channel membership (module channels)
Only private channels have ChannelMember rows (ADR-015 P1-8). There is no state column: a
row exists (member) or not. Every trigger below except `privateChannel.join` is class
channel, so the caller is already a ChannelMember (`permissions.md` step 8).

```mermaid
stateDiagram-v2
  [*] --> member: channel.create (private), channelMember.add, privateChannel.join
  member --> [*]: channelMember.remove, channelMember.leave, membership end, purge
```

| From | Trigger | Guard | To | Owner | Side effects | Event | Audit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| (none) | channel.create | matrix; `visibility: 'private'` | member | channels | the creator becomes the first ChannelMember, same transaction as the Channel | channelCreated (to the creator only) | channel.create (channel id; no name, no topic) |
| (none) | channelMember.add | `activeMember`; target not yet a ChannelMember | member | channels | insert row (`added_by` = caller) | channelMemberAdded | channelMember.add (channel id, user id) |
| member | channelMember.add | target already a ChannelMember | member | channels | none (idempotent) | - | - |
| (none) | privateChannel.join | owner; Channel private, live, in this server | member | channels | insert row (`added_by` = caller) | channelMemberAdded | privateChannel.join (channel id) |
| member | channelMember.remove | `rank` on the target's server role; target is a ChannelMember | (deleted) | channels | delete row; close the target's subscriptions to the channel | channelMemberRemoved | channelMember.remove (channel id, user id) |
| member | channelMember.leave | caller is a ChannelMember | (deleted) | channels | delete row; close the caller's subscriptions to the channel | channelMemberRemoved | channelMember.leave (channel id) |
| member | membership end | Membership leaves 'active' | (deleted) | channels via hook | delete every row of the user in the server | (member event) | (member entry) |
| member | purge | Channel or Server purged | (deleted) | channels | FK cascade | - | - |

The last member may leave; the owner's `privateChannel.list` and `privateChannel.join`
keep such a channel reachable. ReadState of a channel the user can no longer read is
ignored, not deleted.

## Message (module messaging)

```mermaid
stateDiagram-v2
  [*] --> live: message.send
  live --> live: message.editOwn
  live --> deleted: message.delete
```

| From | Trigger | Guard | To | Owner | Side effects | Event | Audit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| (none) | message.send | matrix (step 8: Channel live, and the caller a ChannelMember if private); body 1..4000 or at least one attachment; at most 10 uploads, each 'uploaded', same channel, uploader is sender; `client_key` unused for (channel, author) | live | messaging | `last_seq + 1` by `UPDATE ... RETURNING`; insert Message and ChannelEvent; uploads to 'attached'; `pg_notify` reference | messageCreated | - |
| (none) | message.send | same `client_key` already used by this author in this channel | (no change) | messaging | return the stored Message with 200; a different body gets `IDEMPOTENCY_CONFLICT` | - | - |
| live | message.editOwn | `author`; body 1..4000 | live | messaging | `last_seq + 1`; set body, `edited_at`; insert ChannelEvent; notify | messageEdited | - |
| live | message.delete | matrix (`author` for members; moderator and up for any message) | deleted | messaging | `last_seq + 1`; body NULL, `deleted_at`, `deleted_by`; insert ChannelEvent; its uploads to 'expired'; notify | messageDeleted | message.delete only when the caller is not the author (message id, author id; no text) |

'deleted' is terminal; the tombstone keeps the timeline's seq history whole. Message rows go
when the channel or server is purged (`data-model-servers.md`).

## Upload (module files)

```mermaid
stateDiagram-v2
  [*] --> requested: upload.create
  requested --> uploaded: upload.complete
  requested --> expired: upload.complete check fails
  requested --> expired: upload-expiry
  uploaded --> attached: message.send
  uploaded --> expired: upload-expiry
  attached --> expired: message.delete
  expired --> [*]: upload-expiry
```

| From | Trigger | Guard | To | Owner | Side effects | Event | Audit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| (none) | upload.create | matrix; Channel live; declared size 1..configured max; content type in allow list; filename 1..255; caller has fewer than 20 'requested' uploads | requested | files | object key from ids; presigned PUT bound to key, size and type, 15 min life | - | upload.create (upload id, object key) |
| requested | upload.complete | `uploader`; HEAD finds the object; size and type equal the declared ones | uploaded | files | record verified size | - | - |
| requested | upload.complete | `uploader`; object missing, size or type differs | expired | files | queue object delete; answer `UPLOAD_REJECTED` | - | - |
| requested | upload-expiry | created more than 1 h ago | expired | files | queue object delete | - | - |
| uploaded | message.send | see Message row | attached | messaging via files | set `message_id` | (messageCreated) | - |
| uploaded | upload-expiry | not attached within 24 h | expired | files | queue object delete | - | - |
| attached | message.delete | message moved to 'deleted' | expired | messaging via files | clear `message_id`; queue object delete | (messageDeleted) | - |
| expired | upload-expiry | object deleted, `object_deleted_at` older than 7 days | (deleted) | files | hard delete row | - | - |

`upload.read` (download link) is not a transition: it needs state 'attached', step 8
(`permissions.md`) on the upload's channel at the moment of asking, and a presigned GET of 5 minutes. Each
issuance writes audit `upload.read` (upload id, object key), as `#aws-s3-presigned-urls` advises.

## Other audited actions (no lifecycle of their own)
server.update, server.delete, channel.create, channel.update, channel.reorder,
channel.delete, app.user.enable, app.server.disable, app.server.enable, app.server.delete,
app.settings.update. Each writes before and after of the changed fields, except that an
entry about a private channel holds its id only, never its name or topic. Server and
channel changes emit serverUpdated, serverDeleted, channelCreated, channelUpdated,
channelDeleted (for a private channel only to its ChannelMembers, `events.md`) and, for
channel.reorder, channelOrderChanged (empty, to every member);
`app.server.disable` emits serverDeleted to members' sockets (the server vanishes for them
until enabled). ReadState updates emit readStateUpdated to the user's other sockets.

## Periodic jobs
Each takes a PostgreSQL advisory lock first (`architecture.md#6-background-work`).
| Job | Every | Does |
| --- | --- | --- |
| session-cleanup | 5 min | mark timed-out sessions 'expired'; delete ended rows older than 1 h; delete expired login attempts |
| invite-expiry | 5 min | 'active' invites past `expires_at` become 'expired'; delete ended rows older than 30 days |
| upload-expiry | 5 min | expire stale uploads, delete objects, delete rows 7 days after object deletion |
| event-prune | 15 min | delete ChannelEvent rows older than the retention window |
| purge | 1 h | hard-delete servers and channels soft-deleted more than 30 days ago |
| audit-prune | 1 day | delete AuditEntry rows older than 365 days |
