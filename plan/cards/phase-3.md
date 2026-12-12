# Phase 3 cards: Servers, rooms, roles

Gate: full. Order: pure permission resolver and route registry, schema, servers and
membership, membership end and invites, channels, channel members and private channels,
web, cross-module tests. Scope cuts and choices are fixed in
plan/DECISIONS.md#adr-018-phase-3-scope-and-implementation-choices (no events in Phase 3,
unread counts are 0, fixed server-creation policy, remove/ban without routes); follow them,
do not re-decide. ADR-015 P1-8 items 1-13 are the rules for private channels.
Server code goes under `apps/server/src/modules/<module>/`
(docs/architecture.md#3-inside-a-module-and-the-dependency-rule). Pure rules take `now` and
random values as arguments. One request runs in one transaction; a use case loads its facts,
calls `authorize`, writes, and records audit (`recordAudit`) in that transaction. Audit
entries about a private channel hold its id only, never its name or topic. Contracts already
exist in packages/contracts/src/{servers,channels}.ts; change them only if a card says so.
Accept (backlog): two users in different servers cannot see each other's data in any list
or detail route. It lives in P3-C8.

### [x] P3-C1 Permission resolver, action registry and the deny-by-default start-up check (P3-5, P3-6 check)
Worker: implementer
Files: apps/server/src/modules/servers/domain/{actions,authorize}.ts, apps/server/src/modules/servers/index.ts,
apps/server/src/http/route-actions.ts, apps/server/src/app.ts, matching tests
(apps/server/test/modules/servers/authorize.test.ts holds its own copy of the expected matrix)
Depends on: none
Behaviour:
- `ACTIONS` is the closed list of every action id in docs/permissions.md#matrix with its
  class and its six cells (yes, deny, or a guard name).
- `authorize(subject, actionId, facts)` follows docs/permissions.md#resolution-rule steps
  1-11 in order and returns allow or one deny code (`FORBIDDEN`, `UNAUTHENTICATED`,
  `USER_DISABLED`, `NOT_FOUND`, `SERVER_DISABLED`, `BANNED`, `INVITE_INVALID`, `LAST_OWNER`).
- Facts are plain values: session state, user status, isAppAdmin, server (missing, deleted,
  status, visibility), caller Membership (role, state or none), channel (missing, deleted,
  visibility, caller is ChannelMember), and guard facts (target role, new role, caller is
  author / uploader / creator, target is active member, active owner count, target is caller,
  creation policy, invite usable). Class app never reads server facts; no other class reads isAppAdmin.
- Step 8 runs before the role cell: a private channel without a ChannelMember row is
  `NOT_FOUND` for every role, owner included; `channelMember.*` on a public channel is `FORBIDDEN`.
- At start-up, a route without `config.action`, or with one not in `ACTIONS`, makes
  `buildApp` throw with the method and path in the message.
Tests first:
- every (action id, subject column) cell of the matrix allows or denies as the expected table says (one table test over all cells)
- every guard row allows once and denies once with its listed code (rank incl. owner-grants-owner and self-target, lastOwner, creator, activeMember, author, uploader, notSelf, creation, joinable, inviteUsable)
- resolution order: unknown action is FORBIDDEN before session; missing server beats non-member; non-member beats SERVER_DISABLED; private-channel NOT_FOUND beats the role cell
- an app admin with no Membership is NOT_FOUND on server- and channel-class actions
- buildApp throws for a route without an action and for an unknown action id; health routes pass
Reference: docs/permissions.md (whole file), plan/DECISIONS.md#adr-015-permission-model-fixed-roles-deny-by-default,
plan/REFERENCES-notes.md#discord-permissions
Out of scope: loading facts from the database (P3-C3, P3-C5), routes other than the check.
- [ ] done

### [x] P3-C2 Servers and channels schema, migration at start-up (P3-1..P3-4 tables)
Worker: data-workflow-designer
Files: apps/server/src/modules/servers/adapters/schema.ts, apps/server/src/modules/channels/adapters/schema.ts,
apps/server/drizzle/ (one generated migration), apps/server/src/main.ts, apps/server/test/db/schema-shape.test.ts,
apps/server/test/main.test.ts, apps/server/test/support/db.ts (truncate list)
Depends on: none
Behaviour:
- Drizzle tables `server`, `membership`, `invite`, `channel`, `channel_member` match
  docs/data-model-servers.md: columns, checks, unique keys (including the partial
  `UNIQUE (server_id, lower(name)) WHERE deleted_at IS NULL`), indexes and ON DELETE CASCADE.
- The same migration adds the foreign key `audit_entry.server_id -> server(id)`
  (docs/data-model.md#migrations). One forward-only SQL file, generated and checked in.
- `start()` applies pending migrations before listening; a second start changes nothing.
- No position column, no `last_seq` change and no channel column reaches any contract.
Tests first:
- schema shape: each new table has the documented columns, checks and indexes
- a second membership row for the same (server, user) is refused; a second live channel named "General" vs "general" is refused, but allowed once the first is soft-deleted
- invite `uses` above `max_uses` and a ban_reason on a non-banned membership are refused by checks
- deleting a server row cascades to membership, invite, channel and channel_member
- start() on an empty database applies all migrations; a second start() applies none
Reference: docs/data-model-servers.md, docs/data-model.md#migrations, .claude/skills/data-workflow-design,
plan/DECISIONS.md#adr-018-phase-3-scope-and-implementation-choices (item 9)
Out of scope: message, channel_event, upload, read_state, app_setting tables (Phases 4-6); repositories.
- [ ] done

### [x] P3-C3 Servers module: create, read, rename, delete, list, directory, join, member list (P3-1, P3-2)
Worker: implementer
Files: apps/server/src/modules/servers/{domain/ports.ts,domain/use-cases/*,adapters/*-repo.ts,http/*.ts,index.ts},
apps/server/src/main.ts, matching tests
Depends on: P3-C1, P3-C2
Behaviour (route: permission):
- `POST /api/servers`: server.create. Inserts the Server and an 'owner' Membership; the
  `creation` guard reads the `ServerCreationPolicy` port (main.ts wires fixed "everyone",
  ADR-018 item 3). Audit `server.create`. Returns serverView + `myRole` 'owner' (201).
- `GET /api/servers/:serverId`: server.read; `PATCH`: server.update (name and/or
  visibility, audit before/after); `DELETE`: server.delete (soft delete, audit). A deleted
  server answers `NOT_FOUND` to every route afterwards.
- `GET /api/servers`: server.list, the caller's 'active' Memberships, by name, id, paged.
  `GET /api/directory`: server.directory, public active servers, by name, id, paged.
- `POST /api/servers/:serverId/join`: server.join. Creates or reactivates the Membership as
  'member' (state none, left or removed); already 'active' returns it unchanged; 'banned'
  is `BANNED`; invite-only or missing is `NOT_FOUND`. Audit `member.join`.
- `GET /api/servers/:serverId/members`: member.list, 'active' members, by id, paged.
- Servers exports a server-scope loader (server facts + caller Membership) that channels reuses.
- Every route declares its action id and parses with the contracts schemas.
Tests first:
- create makes the caller owner and lists the server in server.list
- join of a public server makes a member; join twice returns the same membership; banned is BANNED; invite-only is NOT_FOUND
- rejoin after 'left' reactivates the same row as 'member'
- directory lists public active servers only, ordered by name then id, with a working cursor
- a member cannot rename (FORBIDDEN); an admin can; only the owner can delete
- after delete, read, join and member list answer NOT_FOUND
- each write leaves exactly one audit entry of the documented action
Reference: docs/api.md#self, docs/api.md#server-and-members, docs/workflows.md#membership-module-servers,
docs/permissions.md#self-actions, docs/architecture.md#4-rest-request-path
Out of scope: leave, remove, ban (P3-C4); invites (P3-C4); events (ADR-018 item 1); app admin routes (P6).
- [ ] done

### [x] P3-C4 Membership end with a fail-closed hook, and invites (P3-2 leave, P3-3, P3-8, P3-10)
Worker: implementer
Files: apps/server/src/modules/servers/domain/{membership,invite,invite-code}.ts, .../domain/ports.ts
(`MembershipEndedHook`), .../domain/use-cases/{end-membership,leave,remove,ban,invites}.ts,
.../adapters/invite-repo.ts, .../http/{members,invites}.ts, apps/server/src/config.ts, apps/server/src/main.ts, matching tests
Depends on: P3-C3
Behaviour (route: permission):
- Pure membership rule: the transitions of docs/workflows.md#membership-module-servers;
  leaving 'active' always sets role 'member'; ban stores the reason; anything else is refused.
- leave, remove and ban share one end-membership step that calls
  `MembershipEndedHook.membershipEnded(tx, serverId, userId)` in the same transaction.
  The hook is a required option of `createServers`: missing, it throws at construction, so
  `start()` fails. There is no default no-op. If the hook throws, the Membership change and
  its audit entry roll back.
- `DELETE /api/servers/:serverId/members/me`: member.leave (`LAST_OWNER` for the only owner).
  remove and ban are use cases only (routes in P6-1, ADR-018 item 4).
- Pure invite rule: accept outcome per docs/workflows.md#invite-module-servers (join and
  stay active, join and exhaust, already a member, expired, unusable); expiry 1..720 hours.
- Invite code: 16 random bytes as base64url (22 chars), SHA-256 stored, hint = first 4 chars;
  the code is returned once by create and never again.
- `POST /api/servers/:serverId/invites`: invite.create; `GET .../invites`: invite.list (no
  code, by id desc, paged); `DELETE .../invites/:inviteId`: invite.revoke (creator guard
  for moderators). `POST /api/invites/accept`: invite.accept, code in the body.
- Unknown, expired, exhausted and revoked codes give the same `INVITE_INVALID` body;
  an accept that sees an expired invite marks it 'expired'.
- invite.accept is rate limited per user (default 10 per minute, `INVITE_ACCEPT_RATE_LIMIT_PER_MINUTE`).
Tests first:
- membership transition table: every allowed transition and a refused one per state
- the only owner leaving gets LAST_OWNER; with a second owner leave succeeds
- leave, remove and ban each call the hook once inside the transaction; a throwing hook leaves the membership active and writes no audit entry
- createServers without a hook throws; start() without it fails
- invite code has 22 base64url chars from 16 random bytes; list and later reads never contain it
- accept: joins; last use exhausts; already a member is unchanged and uses do not grow; expired, exhausted, revoked and unknown give identical INVITE_INVALID; banned gives BANNED
- a moderator revokes only invites they created
- the 11th accept within a minute from one user is RATE_LIMITED
Reference: docs/workflows.md#invite-module-servers, docs/workflows.md#membership-module-servers,
docs/threat-model.md#servers-tenancy-membership-invites-roles, docs/api.md#server-and-members,
plan/DECISIONS.md#adr-018-phase-3-scope-and-implementation-choices (items 4, 6, 8)
Out of scope: the hook implementation (P3-C5); invite-expiry job (Phase 5 job runner); remove/ban routes, role change, unban (P6-1).
- [ ] done

### [ ] P3-C5 Channels module: list, create, rename, topic, reorder, delete, scope loader, hook (P3-4, P3-9 rate limit)
Worker: implementer
Files: apps/server/src/modules/channels/{domain/order.ts,domain/ports.ts,domain/use-cases/*,adapters/*-repo.ts,http/channels.ts,index.ts},
apps/server/src/config.ts, apps/server/src/main.ts, matching tests
Depends on: P3-C3, P3-C4
Behaviour (route: permission):
- `loadChannelScope(tx, channelId, userId)` (exported) loads Channel, server facts,
  Membership and ChannelMember presence in one query path; a missing, soft-deleted,
  foreign-server or hidden private channel yields the same `NOT_FOUND`.
- `GET /api/servers/:serverId/channels`: channel.list, public channels plus private ones
  the caller is in, filtered in the query, in position order, no position field,
  `lastReadSeq` and `unreadCount` 0 (ADR-018 item 2).
- `POST .../channels`: channel.create; appended after the highest position; a private
  channel's creator becomes its first ChannelMember in the same transaction; a taken name
  (case-insensitive, both visibilities) is `CONFLICT` with no id; a 501st live channel is
  `CONFLICT` (ADR-018 item 7).
- `PATCH /api/channels/:channelId`: channel.update (name, topic); `DELETE`: channel.delete (soft).
- `PUT .../channel-order`: channel.reorder. Pure rule: the request must hold exactly the
  caller's visible channel ids (else `CONFLICT`); they take the positions they already hold
  in the new order; hidden channels keep theirs.
- Channel create plus rename are rate limited per user (default 20 per minute,
  `CHANNEL_WRITE_RATE_LIMIT_PER_MINUTE`).
- Channels implements `MembershipEndedHook`: deletes the user's ChannelMember rows in that
  server using the given transaction; main.ts wires it into servers.
- Audit: channel.create, channel.update, channel.reorder, channel.delete; for a private
  channel the entry holds the channel id only.
Tests first:
- reorder rule: visible channels permute within their held positions; a hidden channel's position never changes; a missing or extra id is refused
- list shows public channels and only the private ones the caller belongs to, in order, without a position key
- private create makes the creator a ChannelMember; a moderator cannot create (FORBIDDEN)
- "General" after "general" is CONFLICT with no id in the body; a deleted channel's name can be reused
- the scope loader gives identical results for a random id, a deleted channel, another server's channel and a hidden private channel
- the hook removes only that user's rows in that server
- audit entries for a private channel contain no name or topic
- the 21st create or rename within a minute from one user is RATE_LIMITED
Reference: docs/api.md#channels-messages-read-state, docs/permissions.md#resolution-rule (step 8),
docs/workflows.md#other-audited-actions-no-lifecycle-of-their-own, docs/data-model-servers.md#channel-channel-module-channels,
plan/DECISIONS.md#adr-015-permission-model-fixed-roles-deny-by-default (P1-8 items 3, 4, 10, 11, 12)
Out of scope: channel members and private-channel oversight (P3-C6); messages, read state, events (Phase 4).
- [ ] done

### [ ] P3-C6 Channel members and owner oversight of private channels (P3-4 members)
Worker: implementer
Files: apps/server/src/modules/channels/{domain/use-cases/channel-members.ts,adapters/channel-member-repo.ts,http/channel-members.ts},
matching tests
Depends on: P3-C5
Behaviour (route: permission):
- `GET /api/channels/:channelId/members`: channelMember.list (by user id, paged).
- `PUT .../members/:userId`: channelMember.add; target without an 'active' Membership is
  `NOT_FOUND`; 201 on add, 200 with the same view if already a member (no second row, no audit).
- `DELETE .../members/:userId`: channelMember.remove (rank guard on server roles; target
  not a ChannelMember is `NOT_FOUND`). `DELETE .../members/me`: channelMember.leave; the
  last member may leave.
- On a public channel all four answer `FORBIDDEN`; on a private channel the caller is not in, `NOT_FOUND`.
- `GET /api/servers/:serverId/private-channels`: privateChannel.list, owner only: id, name,
  member count, by name, id, paged; no topic or member names.
- `POST .../private-channels/:channelId/join`: privateChannel.join, owner only; public,
  deleted or foreign channel is `NOT_FOUND`; 201, or 200 if already a member.
- Audit: channelMember.add (channel id, user id), channelMember.remove, channelMember.leave, privateChannel.join (channel id).
Tests first:
- a ChannelMember adds an active server member; adding twice keeps one row
- adding a user who left the server is NOT_FOUND
- a moderator removes a member but not an admin; nobody removes themself through remove
- channel member routes on a public channel are FORBIDDEN
- an admin gets FORBIDDEN on privateChannel.list and join; the owner sees counts without names
- after the last member leaves, the owner can still list and join the channel
Reference: docs/workflows.md#channel-membership-module-channels, docs/api.md#private-channel-members,
docs/permissions.md#guards
Out of scope: channelMemberAdded/Removed events and closing subscriptions (Phase 4); web panel (P6-5).
- [ ] done

### [ ] P3-C7 Web: server rail, create and join, invite accept, channel list, basic settings (P3-7)
Worker: frontend-designer
Files: apps/web/src/screens/{shell,servers,invite,settings}/*, apps/web/src/components/*, apps/web/src/api.ts,
apps/web/src/router.ts, apps/web/src/app-shell.tsx, matching tests
Depends on: P3-C3, P3-C4, P3-C5
Behaviour:
- Rail lists the caller's servers (initials avatar, name as accessible name) and an "Add
  server" menu: Create a server (dialog: name, visibility), Browse directory (list with
  Join), Join with an invite (paste a link or code).
- Selecting a server shows its channel list in `channel.list` order; private channels show
  the lock with accessible text "Private channel"; owner and admin see "Add channel"
  (dialog: name, topic, visibility).
- Server header menu: Server settings (owner, admin), Invite people (owner, admin,
  moderator: creates an invite and shows the link once with a copy button), Leave server
  (`LAST_OWNER` shows "Choose another owner first").
- `/invite#code=...` reads the code from the fragment, removes it with
  `history.replaceState`, keeps it only in memory, and follows docs/screens.md#7-invite-accept-invitecode.
- Settings General tab: rename, visibility, delete (owner only, confirm by typing the name);
  a member visiting `/s/:serverId/settings` sees NoPermission.
- Every data view has loading, empty and error states; after its own write the client
  refetches (no events in Phase 3). Nothing is written to browser storage.
Tests first:
- the rail renders servers and the add-server menu; create adds the new server and selects it
- directory Join adds the server to the rail; a BANNED answer shows "You cannot join this server"
- invite page removes the fragment, joins on "Join server", and shows the INVITE_INVALID text
- channel list shows the lock with "Private channel" text and hides "Add channel" from a member
- invite dialog shows the link once; leave as only owner shows "Choose another owner first"
- settings for a member render NoPermission; owner delete requires the typed name
- loading, empty and error states render for rail, directory and channel list
Reference: docs/screens.md#2-shell-server-rail-and-channel-list, docs/screens.md#5-server-settings-sserveridsettings,
docs/screens.md#7-invite-accept-invitecode, docs/ui-system.md, .claude/skills/ui-system
Out of scope: timeline and composer (P4-7), reorder UI, Members/Channels/Invites/Bans/Activity tabs and channel member panel (P6-5), events.
- [ ] done

### [ ] P3-C8 Tenancy, private-channel leak and membership-end tests (P3-6, P3-9, P3-10, phase accept)
Worker: test-engineer
Files: apps/server/test/phase3/{tenancy,private-channel-leak,membership-end,route-registry}.test.ts,
apps/server/test/support/ (fixtures for two servers and four roles)
Depends on: P3-C4, P3-C5, P3-C6
Behaviour:
- Tenancy: a member of server A calling every server- and channel-class route of server B
  gets `NOT_FOUND`, byte-identical (request id aside) to the answer for a random id; no
  list route (server.list, directory for invite-only B, member.list, invite.list,
  channel.list, channel members, private channels) returns any row of B.
- Private channel leak: for each role, owner included, without a ChannelMember row, every
  channel-class route on a private channel answers exactly as for a missing id;
  `channel.list` omits it and has no position field; the list a member sees is identical
  before and after a hidden channel is created between two visible ones and after a reorder;
  a reorder naming a hidden id answers exactly as one naming a random id; a name CONFLICT
  body holds no id.
- Membership end: after leave, remove or ban (then unban via the repository) and rejoin by
  directory or by invite, `channel.list` shows no private channel the user was in; a
  throwing hook rolls back the Membership change (rollback test against PostgreSQL).
- Route registry: every route of the fully wired app built by `start()` has an action id
  from the registry.
Tests first: the behaviour lines above, one test per line, run against PostgreSQL with the real app.
Reference: docs/permissions.md#testing-the-matrix-p3-5, docs/threat-model.md#channels-including-private-channels,
docs/threat-model.md#top-15-threats (rows 1, 2, 6, 15), .claude/skills/tdd-slice
Out of scope: `subscribeDenied` and event receivers (P4-10, ADR-018 item 1); audit row filter (P6-8).
- [ ] done
