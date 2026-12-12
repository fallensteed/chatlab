# Phase 4 cards: Messaging and realtime

Gate: full. Order: schema, bus port and adapters, messaging use cases and routes, read
state and limits, gateway with resume, access loss and private fan-out, web, optional
ephemeral signals. Choices are fixed in plan/DECISIONS.md#adr-019-phase-4-scope-and-implementation-choices
and plan/DECISIONS.md#adr-016-realtime-delivery-and-resume-through-a-per-channel-event-log;
follow them, do not re-decide. Server code goes under `apps/server/src/modules/{messaging,realtime}/`
(docs/architecture.md#3-inside-a-module-and-the-dependency-rule). Pure rules take `now` and
random values as arguments. One request runs in one transaction; a use case loads its facts
(`loadChannelScope`), calls `authorize`, writes, publishes a bus reference and records audit
in that transaction. Contracts already exist in packages/contracts/src/{messaging,events}.ts;
change them only if a card says so. Realtime tests use real PostgreSQL and real WebSocket
clients against the app built by `test/support/app.ts`.
Accept (backlog): two connected clients see ordered delivery (P4-C5); a reconnect loses and
duplicates nothing (P4-C5); a non-member cannot subscribe (P4-C5, P4-C6).

### [x] P4-C1 Messaging schema: message, channel_event, read_state (P4-1, P4-5 tables)
Worker: data-workflow-designer
Files: apps/server/src/modules/messaging/adapters/schema.ts, apps/server/src/modules/messaging/index.ts (schema export only),
apps/server/drizzle/ (one generated migration), apps/server/test/db/schema-shape.test.ts,
apps/server/test/db/messaging-constraints.test.ts, apps/server/test/support/db.ts (truncate list)
Depends on: none
Behaviour:
- Drizzle tables `message`, `channel_event`, `read_state` match docs/data-model-servers.md
  (columns, checks, unique keys, indexes, ON DELETE CASCADE); no `upload` table (Phase 5).
- The message state check holds: a 'deleted' row has NULL body and a deleted_at; a 'live' row
  has a body of 1..4000 and no deleted_at.
- A second message with the same (channel, author, client_key) or the same (channel, seq) is
  refused by the database; so is a second channel_event with the same (channel, seq).
- read_state refuses `last_read_seq < 0`; deleting a channel row removes its messages,
  events and read states.
Tests first:
- schema shape lists the three tables with the documented columns and indexes
- the message state check refuses a deleted row with a body and a live row without one
- duplicate idempotency key, duplicate message seq and duplicate event seq are refused
- negative last_read_seq is refused; channel delete cascades to the three tables
Reference: docs/data-model-servers.md#message-message-module-messaging, #channel_event-channelevent-the-replay-log-of-adr-016-references-only-module-messaging, #read_state-readstate-module-messaging,
docs/data-model.md#migrations, .claude/skills/data-workflow-design
Out of scope: use cases, the prune job (ADR-019 item 8), upload.
- [x] done

### [x] P4-C2 RealtimeBus port, in-memory and PostgreSQL LISTEN/NOTIFY adapters (P4-2)
Worker: implementer
Files: apps/server/src/modules/realtime/domain/{ports,notification}.ts, apps/server/src/modules/realtime/adapters/{memory-bus,pg-bus}.ts,
apps/server/src/modules/realtime/index.ts, packages/tooling/src/eslint-config.mjs (add messaging, realtime to the module list),
apps/server/test/modules/realtime/{notification,memory-bus,pg-bus}.test.ts
Depends on: none
Behaviour:
- `RealtimeBus` has `publish(tx, ref)` and `subscribe(handler)`; `ref` is the reference of
  ADR-019 item 3, validated by a zod schema; a ref with any other key is refused before send.
- The PostgreSQL adapter sends `pg_notify` inside the given transaction: a rolled-back
  transaction delivers nothing; a committed one delivers once to every subscribed replica.
- It LISTENs on one dedicated connection outside the query pool. When that connection drops
  it reconnects with backoff and calls the handler's `onReconnect` before new notifications,
  so the gateway can catch up from the log.
- The in-memory adapter delivers after the unit of work commits and never on rollback.
- The encoded ref stays far below the 8000-byte NOTIFY cap (record the cap in
  plan/REFERENCES-notes.md once confirmed from the PostgreSQL docs).
Tests first:
- a ref with content keys (body, name) is refused by the notification schema
- committed publish reaches two pg-bus subscribers once each; rolled-back publish reaches none
- after the listen connection is terminated the adapter reconnects and calls onReconnect first
- memory bus delivers on commit and drops on rollback
Reference: plan/DECISIONS.md#adr-004-postgresql-is-the-only-stateful-service-we-run, docs/architecture.md#5-realtime-path
Out of scope: gateway, sockets, which events exist (P4-C3, P4-C6).
- [x] done

### [x] P4-C3 Messages: send with idempotency key, edit, soft delete, history by cursor (P4-1, P4-11 history)
Worker: implementer
Files: apps/server/src/modules/messaging/domain/{message,ports}.ts, .../domain/use-cases/{send,edit,delete,history}.ts,
.../adapters/{message-repo,timeline-reader}.ts, .../http/messages.ts, apps/server/src/modules/messaging/index.ts,
apps/server/src/main.ts (wiring), apps/server/test/modules/messaging/*.test.ts
Depends on: P4-C1, P4-C2
Behaviour:
- Routes and permissions as docs/api.md#channels-messages-read-state: POST messages
  `message.send`, PATCH `message.editOwn`, DELETE `message.delete`, GET messages `channel.read`.
- Send, edit and delete each raise `channel.last_seq` by `UPDATE ... RETURNING`, append one
  ChannelEvent and publish one channel-scope ref in the same transaction; seqs in a channel
  are strictly increasing with no gap, also under 20 concurrent sends.
- A repeated `clientKey` with the same body returns the stored message with 200 and no new
  seq; with a different body `IDEMPOTENCY_CONFLICT`; any `attachmentIds` `UPLOAD_NOT_READY`.
- Edit by a non-author is `FORBIDDEN`; editing to the same body still takes a seq. Delete
  nulls the body, sets deleted_at and deleted_by; deleting a deleted message is 204 with no
  new seq; a delete by a non-author is audited (message id, author id, no text).
- History pages by seq desc with a `seq` cursor; deleted messages appear as tombstones; a
  private channel without a ChannelMember row is `NOT_FOUND` exactly like a random id.
- `TimelineReader` returns events after a seq (in order, with current message views) and
  the oldest retained seq; `clientKey` appears only in views built for the author.
Tests first:
- send creates seq last_seq+1 and one channel_event; 20 concurrent sends get seqs 1..20
- repeat with same key returns 200 and the same message; different body is IDEMPOTENCY_CONFLICT
- attachmentIds answers UPLOAD_NOT_READY; body over 4000 is VALIDATION_FAILED
- edit by author takes a seq; edit by another user is FORBIDDEN
- delete by moderator tombstones and audits; repeat delete is 204 without a new seq
- history pages newest first with stable cursors; hidden private channel answers like a random id
- a rolled-back send leaves no message, event, seq change or notification
Reference: docs/workflows.md#message-module-messaging, docs/events.md#idempotency, docs/threat-model.md#messaging
Out of scope: read state, rate limits (P4-C4), sockets (P4-C5), uploads (Phase 5).
- [x] done

### [x] P4-C4 Read state, unread counts and the send rate limit (P4-5, P4-6 send, P4-11 counts)
Worker: implementer
Files: apps/server/src/modules/messaging/domain/use-cases/read-state.ts, .../adapters/read-state-repo.ts,
.../http/read-state.ts, apps/server/src/modules/channels/domain/ports.ts (ReadStateReader port),
apps/server/src/modules/channels/domain/use-cases/ (channel.list), apps/server/src/main.ts, apps/server/src/config.ts,
apps/server/test/modules/messaging/read-state.test.ts, apps/server/test/phase4/query-filtering.test.ts
Depends on: P4-C3
Behaviour:
- PUT read-state (`readState.update`) only moves `lastReadSeq` forward, refuses a value above
  the channel's `last_seq` with `VALIDATION_FAILED`, returns `lastReadSeq`
  and `unreadCount`, and publishes a user-scope `readStateUpdated` ref.
- `channel.list` returns real `lastReadSeq` and `unreadCount` (live messages with seq above
  it) through the `ReadStateReader` port, in one query over the visible channel ids
  (replaces ADR-018 item 2).
- With and without a hidden private channel (with messages and a read state of another
  user), `channel.list`, every history page, its `hasMore`/`nextCursor` and every unread
  count are byte-identical (request id aside).
- message.send beyond 60 per minute per user answers `RATE_LIMITED`; the limit is config.
Tests first:
- read state moves forward; an older value is a no-op; above last_seq is VALIDATION_FAILED
- unread count ignores deleted messages and edits; channel.list shows it per channel
- responses are identical with and without a hidden private channel (table over the routes)
- the 61st send in a minute is RATE_LIMITED; a configured limit of 2 refuses the third
Reference: docs/data-model-servers.md#read_state-readstate-module-messaging, docs/threat-model.md#messaging,
plan/DECISIONS.md#adr-019-phase-4-scope-and-implementation-choices (items 5, 7)
Out of scope: socket delivery of readStateUpdated (P4-C5), connection limits (P4-C5).
- [x] done

### [x] P4-C5 WebSocket gateway: upgrade checks, subscribe, fan-out, heartbeat, limits, resume (P4-3, P4-4, P4-6 connections)
Worker: implementer
Files: apps/server/src/modules/realtime/domain/{resume,subscriptions}.ts, .../http/gateway.ts, .../adapters/fan-out.ts,
apps/server/src/modules/realtime/index.ts, apps/server/src/main.ts, apps/server/src/config.ts, apps/server/package.json (@fastify/websocket),
apps/server/test/modules/realtime/{resume,gateway}.test.ts, apps/server/test/phase4/{ordered-delivery,reconnect}.test.ts
Depends on: P4-C3, P4-C4
Behaviour:
- `GET /api/ws` (`realtime.connect`) upgrades only with a valid session cookie and an
  allowed `Origin`; otherwise 401 / `ORIGIN_REJECTED` and no socket. The server sends `ready`.
- `subscribe` checks `channel.read` per channel (step 8 included); a missing, deleted or
  hidden private channel gets `subscribeDenied` 'NOT_FOUND' identically.
- Pure `planResume(lastSeq, oldestSeq, lastSeqOfChannel, maxReplay)` returns live, replay or
  resync per docs/events.md#resume-protocol; replay sends every event after lastSeq in order,
  then `subscribed`; resync sends `resyncRequired` and subscribes live from last_seq.
- Fan-out loads referenced events through `TimelineReader`, fills gaps from its last
  fanned-out seq per channel, catches up on bus `onReconnect`, and delivers only to sockets
  whose user is in the receiver set computed once per event. `readStateUpdated` goes to the
  user's sockets.
- Client frames are parsed with `clientFrameSchema`; a bad frame gets errorEvent
  `VALIDATION_FAILED`; a frame over 16 KiB closes 1009; ping gets pong; server pings every
  30 s and closes a socket silent for 75 s; send buffer over 1 MiB closes 1013.
- Limits of ADR-019 item 7: 11th open socket and 31st upgrade per minute are refused with
  429; frames over 120 per minute get errorEvent `RATE_LIMITED`.
Tests first:
- planResume table: null lastSeq, in range, below oldest-1, more than 1000 behind
- upgrade without cookie, with a foreign Origin, and as a disabled user is refused
- two connected clients both receive 50 sends in strictly increasing seq order (accept)
- a client that disconnects during sends and resubscribes with its last seq gets every missed event once and no duplicate (accept)
- a non-member and a non-ChannelMember get subscribeDenied NOT_FOUND identical to a random id (accept)
- oversized frame closes 1009; silent socket closes after 75 s (fake timers); 11th socket gets 429
Reference: docs/events.md (whole file), docs/permissions.md#realtime-checks, docs/threat-model.md#realtime-websocket-gateway-bus,
plan/REFERENCES-notes.md#zulip-events-system, .claude/skills/secure-defaults
Out of scope: server-scope events and access-loss drops (P4-C6), typing (P4-C8).
- [x] done

### [x] P4-C6 Access loss and server-scope events with private-channel receiver rules (P4-9, P4-10)
Worker: implementer
Files: apps/server/src/modules/{servers,channels,identity}/ use cases (publish refs through an injected bus port),
apps/server/src/modules/realtime/adapters/fan-out.ts (server- and user-scope receivers), apps/server/src/main.ts,
apps/server/test/phase4/{access-loss,private-fan-out}.test.ts
Depends on: P4-C5
Behaviour:
- The use cases of ADR-019 item 4 publish their server-scope ref in their own transaction;
  receivers follow docs/events.md#server-scope-not-sequenced-not-replayed, computed from
  current rows at delivery.
- A connected non-ChannelMember owner and admin receive no channelCreated, channelUpdated,
  channelDeleted, channelMemberAdded/Removed or timeline event of a private channel.
- memberLeft, memberRemoved and memberBanned reach the target's sockets, then the gateway
  drops every subscription of the target in that server; channelMember.remove and leave
  drop that channel's subscription before the next timeline event; serverDeleted drops all.
- Resume of a private channel after removal gets `subscribeDenied` 'NOT_FOUND' with no replay.
- Sign-out sends `sessionRevoked` 'signedOut' to that session's sockets and closes 4401; a
  session found expired at heartbeat gets 'expired' and 4401.
Tests first:
- non-member owner and admin sockets receive nothing for create, rename, delete, member add/remove and messages of a private channel
- after channelMember.remove, the removed user's socket gets channelMemberRemoved and no later messageCreated
- after member.remove and member.ban, the target's sockets get the event and no later event of that server
- resubscribe after removal with an old lastSeq gets subscribeDenied and no replayed event
- sign-out closes the session's sockets with 4401 after sessionRevoked; other sessions stay open
- public channelCreated reaches every active member; serverUpdated reaches members only
Reference: docs/events.md#server-scope-not-sequenced-not-replayed, docs/threat-model.md#realtime-websocket-gateway-bus,
plan/DECISIONS.md#adr-015-permission-model-fixed-roles-deny-by-default (P1-8 item 9)
Out of scope: memberRoleChanged and app.* events (Phase 6), typing (P4-C8).
- [x] done

### [x] P4-C7 Web: timeline, composer, optimistic send, edit and delete, reconnect, unread badges (P4-7)
Worker: frontend-designer
Files: apps/web/src/realtime/{socket,timeline-store}.ts, apps/web/src/screens/timeline/*, apps/web/src/screens/shell/ (badges),
apps/web/src/strings.ts, matching tests. Commit the realtime client first, then the screens.
Depends on: P4-C5, P4-C6
Behaviour:
- The socket client parses frames with `realtimeEventSchema`, reconnects with the backoff of
  ADR-019 item 9, after `ready` refetches servers and channel lists, then subscribes with the
  last applied seq per channel; it drops channel events with seq at or below the last applied.
- `resyncRequired` clears the channel's list, refetches page 1 and resubscribes with null.
- The timeline renders at most 200 rows, loads older pages through `nextCursor` on scroll to
  top, shows tombstones as "Message deleted" and an "edited" mark; text renders as text only.
- Send shows a pending row at once and replaces it when `messageCreated` with the same
  `clientKey` arrives; a failure shows "Not sent" with Retry (same key) and Discard.
- Edit is offered to the author only; Delete to the author and moderator and up.
- Unread badges come from `channel.list` and update on `readStateUpdated`; read state is sent
  once the newest message has been visible 1 s in a focused tab.
- Server-scope events trigger a refetch of the affected list; losing the open channel or
  server navigates to `/`. Offline shows the connection banner and disables the composer.
Tests first:
- duplicate and old-seq events are dropped; a gap-free sequence applies in order
- backoff delays grow 1, 2, 4 ... 30 s with jitter and reset after ready
- pending message reconciles by clientKey; failed send offers Retry with the same key
- resyncRequired clears and reloads the channel; subscribeDenied shows the cannot-see state
- message body with HTML renders as literal text; edit hidden for non-authors
- badge shows unreadCount and clears on readStateUpdated
Reference: docs/screens.md#3-timeline-sschannelid, docs/screens.md#4-composer-with-attach, docs/events.md#resume-protocol,
plan/REFERENCES-notes.md#wai-aria-feed, .claude/skills/ui-system
Out of scope: attachments UI (Phase 5), typing and presence (P4-C8), any browser storage.
- [x] done

### [ ] P4-C8 OPTIONAL, skip unless budget remains: typing indicator and presence, ephemeral (P4-8)
Worker: implementer
Files: apps/server/src/modules/realtime/ (typing frame, presence), apps/web/src/screens/timeline/ (typing line)
Depends on: P4-C6, P4-C7
Behaviour:
- A `typing` frame for a channel the sender may read emits `typingStarted` (seq null) to that
  channel's receiver set only; never stored, never replayed; one per user per channel per 3 s.
- A non-ChannelMember of a private channel receives no typing or presence signal of it.
Tests first:
- typing reaches subscribed channel readers only and is not replayed on resume
- a non-member owner receives no typing signal of a private channel
Reference: docs/events.md#ephemeral-signals-optional-p4-8, docs/threat-model.md#realtime-websocket-gateway-bus
Out of scope: anything stored; read receipts.
- [ ] done (skipped: optional, no typing or presence in Phase 4)
