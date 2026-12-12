# Realtime events

Decision: ADR-016. Transport: one WebSocket per browser tab at `GET /api/ws`
(`realtime.connect`), JSON text frames. Every frame is typed in `packages/contracts`
(`events.ts`). Schemas are named `<type>Event` (server to client, control frames
included) and `<type>Frame` (client to server), where `<type>` equals the `type`
discriminator; the export adds the `Schema` suffix (`subscribeFrameSchema`) and the
inferred type is the PascalCase name (`SubscribeFrame`). Names match `workflows.md`.

## Envelope
Every server-to-client frame is one object:

| Field | Type | Rule |
| --- | --- | --- |
| type | string | discriminator, one of the names below; unknown types fail to parse |
| version | integer | payload version of this type, starts at 1; a breaking payload change adds a new version |
| id | uuid | unique per delivered event (UUIDv7); diagnostics only, not for dedup |
| at | timestamp | ISO 8601 UTC, when the change committed |
| scope | string | 'channel', 'server', 'user' or 'connection' |
| serverId | uuid or null | set for channel and server scope |
| channelId | uuid or null | set for channel scope and for channel* server events |
| seq | integer or null | set only for channel scope: the channel's sequence number (ADR-016) |
| payload | object | per type, below |

Rules: only channel-scope events carry `seq`. Server-, user- and connection-scope events
and ephemeral signals carry `seq: null`, are never stored and never replayed.

## Channel scope (sequenced, stored in ChannelEvent, replayable)
Receivers: every socket subscribed to the channel whose user passes `channel.read` at
delivery time, including the private-channel step (`permissions.md` step 8), re-checked
on fan-out and replay.

| Type | Schema | Payload |
| --- | --- | --- |
| messageCreated | messageCreatedEvent | `message`: messageView |
| messageEdited | messageEditedEvent | `message`: messageView |
| messageDeleted | messageDeletedEvent | `messageId`, `deletedBy` (user id) |

`messageView` (shared with `api.md`): `id`, `channelId`, `serverId`, `seq` (creation seq),
`author` (`id`, `displayName`), `body` (string, 1..4000, or null when deleted),
`state` ('live' or 'deleted'), `createdAt`, `editedAt` (or null), `clientKey` (only in
frames to the author; lets the composer match its pending message), `attachments` (at
most 10 `attachmentView`: `id`, `filename`, `contentType`, `sizeBytes`).

The log stores references only. Fan-out and replay load the current Message row, so a
replayed messageCreated for a message deleted since carries `state: 'deleted'` and
`body: null`, followed by its messageDeleted.

## Server scope (not sequenced, not replayed)
Receivers: every socket of a user with an 'active' Membership in `serverId`, except that
channelCreated, channelUpdated and channelDeleted of a private channel go only to its
ChannelMembers, and the two channelMember events go only to the receivers named below.

| Type | Schema | Payload |
| --- | --- | --- |
| serverUpdated | serverUpdatedEvent | `server`: serverView (`id`, `name`, `visibility`) |
| serverDeleted | serverDeletedEvent | `reason` ('deleted' or 'disabled'); also sent on `app.server.disable` |
| channelCreated | channelCreatedEvent | `channel`: channelView (`id`, `name`, `topic`, `visibility`, `lastSeq`; no position, a new channel is last in the order) |
| channelUpdated | channelUpdatedEvent | `channel`: channelView |
| channelOrderChanged | channelOrderChangedEvent | empty; each receiver refetches `channel.list` for its own visible order |
| channelDeleted | channelDeletedEvent | `channelId`; subscriptions to it are closed |
| channelMemberAdded | channelMemberAddedEvent | `channel`: channelView, `userId`; to all ChannelMembers including the added user, whose client adds the channel from it |
| channelMemberRemoved | channelMemberRemovedEvent | `channelId`, `userId`; to the remaining ChannelMembers and the removed user, whose subscriptions to the channel are closed at once |
| memberJoined | memberJoinedEvent | `member`: memberView (`userId`, `displayName`, `role`) |
| memberLeft | memberLeftEvent | `userId` |
| memberRemoved | memberRemovedEvent | `userId` |
| memberBanned | memberBannedEvent | `userId` (never the reason) |
| memberRoleChanged | memberRoleChangedEvent | `userId`, `role` |

A memberLeft, memberRemoved or memberBanned also goes to the target user's own sockets,
after which the server drops their subscriptions to that server's channels. The
ChannelMember rows deleted with it (membership end) emit no channelMemberRemoved; clients
drop the user from channel member lists on the member event. Owners who are not
ChannelMembers get no live events of a private channel; they refetch `privateChannel.list`.

## User scope (not sequenced, not replayed)
Receivers: the sockets of one user (`sessionRevoked`: of one session, or all for disable).

| Type | Schema | Payload |
| --- | --- | --- |
| sessionRevoked | sessionRevokedEvent | `reason` ('signedOut', 'expired', 'disabled'); the server then closes the socket with code 4401 |
| readStateUpdated | readStateUpdatedEvent | `channelId`, `lastReadSeq` (keeps other tabs' unread badges in step) |

## Connection scope (control frames)
| Direction | Type | Schema | Payload |
| --- | --- | --- | --- |
| client to server | subscribe | subscribeFrame | `channels`: array (max 200) of `channelId`, `lastSeq` (integer >= 0 or null for "live only") |
| client to server | unsubscribe | unsubscribeFrame | `channelIds`: array (max 200) |
| client to server | ping | pingFrame | `nonce` (string, max 64) |
| server to client | ready | readyEvent | `userId`, `heartbeatSeconds` (30) |
| server to client | subscribed | subscribedEvent | `channelId`, `lastSeq` (channel's current seq after any replay) |
| server to client | subscribeDenied | subscribeDeniedEvent | `channelId`, `code` ('NOT_FOUND' or 'FORBIDDEN'); a private channel the user is not in gets 'NOT_FOUND', as for a missing id |
| server to client | resyncRequired | resyncRequiredEvent | `channelId`, `code` 'RESYNC_REQUIRED', `reason` ('retention' or 'tooFarBehind'), `lastSeq` |
| server to client | pong | pongEvent | `nonce` |
| server to client | error | errorEvent | the error envelope of `api.md` (bad frame, rate limited) |

Client frames are strict (unknown keys rejected, `VALIDATION_FAILED`). A frame over 16 KiB
closes the socket (code 1009).

## Ephemeral signals (optional, P4-8)
`typingStarted` (typingStartedEvent: `userId`; channel receivers; client frame
`typingFrame` with `channelId`) and presence are never stored, carry `seq: null` and are
not replayed. Dropping them is always safe.

## Ordering guarantee
- Within one channel, a client receives channel-scope events in strictly increasing `seq`
  order with no gap: the row lock on `channel.last_seq` makes commit order equal seq
  order, and each replica fills gaps from ChannelEvent before fanning out (ADR-016).
- There is no ordering between channels, and none between channel-scope and
  server-scope events.
- Delivery is at least once. Clients drop any channel event with `seq <=` the last seq
  they applied for that channel. Server- and user-scope events are idempotent by content
  (they carry the full new state or a removal).

## Resume protocol
1. The client opens the socket (cookie and `Origin` checked on upgrade, `realtime.connect`).
   The server answers `ready`.
2. After any (re)connect the client first refetches `GET /api/servers` (with `myRole`),
   then the channel list of each open server (`GET .../channels`: public channels plus
   private ones the user is in), and owners `GET .../private-channels`, because server-
   and user-scope events are not replayed.
3. The client sends `subscribe` with its last applied `seq` per channel.
4. Per channel the server checks `channel.read`, step 8 included. Fails: `subscribeDenied`.
5. Let `oldest` be the channel's oldest retained ChannelEvent seq (or `last_seq + 1` when
   none remain). If `lastSeq < oldest - 1` (older than the 72-hour retention) or
   `last_seq - lastSeq > 1000`, the server sends `resyncRequired` and subscribes the socket
   live from `last_seq`. The client reloads history (`GET .../messages`) and drops its
   timeline for that channel.
6. Otherwise the server replays every event with `seq > lastSeq` in order, then sends
   `subscribed` with the seq it reached, then live events follow. `lastSeq: null` skips
   replay.
7. Both numbers are configuration: `REALTIME_EVENT_RETENTION_HOURS` (72) and
   `REALTIME_MAX_REPLAY` (1000).

## Idempotency
- `messageSendRequest.clientKey` (UUID, generated in memory per composed message) is
  unique per (channel, author). A repeated send returns the stored message with 200;
  the same key with a different body or attachments returns `IDEMPOTENCY_CONFLICT`.
- Retries of edit and delete are safe: editing to the same body still takes a seq (the
  client dedups by seq); deleting a deleted message returns 204 with no new event.
- `readState.update` only moves `lastReadSeq` forward; an older value is a no-op.

## Liveness and limits
- The server pings every 30 s and closes a socket silent for 75 s. Per-socket send
  buffer above 1 MiB: the server closes with 1013 and the client resumes (P4-3).
- Membership, role and channel-member changes and session end close or prune subscriptions at once.
- Rate-limit numbers for frames and connections come from the threat model (P1-C6).

## Event to trigger map
| Event | Emitted by (workflows.md) |
| --- | --- |
| messageCreated, messageEdited, messageDeleted | message.send, message.editOwn, message.delete |
| memberJoined | server.join, invite.accept |
| memberLeft, memberRemoved, memberBanned, memberRoleChanged | member.leave, member.remove, member.ban, member.updateRole |
| serverUpdated, serverDeleted | server.update, server.delete, app.server.delete, app.server.disable |
| channelCreated, channelUpdated, channelDeleted | channel.create, channel.update, channel.delete |
| channelOrderChanged | channel.reorder |
| channelMemberAdded | channelMember.add, privateChannel.join |
| channelMemberRemoved | channelMember.remove, channelMember.leave |
| sessionRevoked | session.revoke, timeout, app.user.disable |
| readStateUpdated | readState.update |
