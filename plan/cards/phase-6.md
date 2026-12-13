# Phase 6 cards: Administration

Gate: full. Order: schema and database role, member admin routes, audit reads and filter,
admin module (app routes), web server settings (two cards), web app admin, privilege tests.
Choices are fixed in plan/DECISIONS.md#adr-021-phase-6-scope-and-implementation-choices and
ADR-015 (P1-8 item 13); follow them, do not re-decide. One request runs in one transaction; a
use case loads its facts, calls `authorize`, writes and records audit in that transaction.
Every route declares its action id (docs/permissions.md#matrix). Contracts exist in
packages/contracts/src/admin.ts and servers.ts; change them only where a card says so.
Server tests use real PostgreSQL (`apps/server/test/support/db.ts`). Never print `.env.local`.
Accept (backlog): the privilege tests pass (P6-C8) and each admin screen has loading, empty and
error states (P6-C5, C6, C7).

### P6-C1 Schema and least-privilege database role (P6-7, P6-8 column, app_setting) [x]
Worker: data-workflow-designer
Files: apps/server/src/modules/admin/adapters/schema.ts (new), apps/server/src/modules/audit/adapters/schema.ts,
apps/server/drizzle/ (one generated migration plus hand-written grant SQL), apps/server/src/config.ts,
apps/server/src/main.ts (migrate with the migration URL, query with the app URL), scripts/dev.sh,
apps/server/test/support/db.ts, apps/server/test/db/*.test.ts, docs/data-model.md (audit_entry, app_setting, a "Database roles" note),
packages/tooling/src/eslint-config.mjs (add `admin` to the module list)
Depends on: none
Behaviour:
- Table `app_setting` matches docs/data-model.md#app_setting-appsetting-module-admin; a key outside
  ('server_creation') is refused.
- `audit_entry` gains `channel_id uuid NULL` (no FK, so it survives purge). The migration backfills
  it: target_type 'channel' takes target_id; 'message' and 'upload' take their row's channel_id.
- A LOGIN role `chatlab_app` gets SELECT, INSERT, UPDATE, DELETE on every table and USAGE on
  sequences, but only SELECT and INSERT on `audit_entry`; default privileges cover later tables.
  The migration fails with a clear message if `chatlab_app` does not exist.
- `./scripts/dev.sh up` creates `chatlab_app` once, password generated into `.env.local`
  (`env_secret`, mode 0600); running it twice changes nothing.
- Config: `DATABASE_URL` is the app role; new required `DATABASE_MIGRATION_URL` is the owner role,
  used only by the start-up migration and then closed.
- Test support creates `chatlab_app` if missing; every test pool except truncation and
  migration connects as `chatlab_app`, so the whole suite runs under the reduced rights.
Tests first:
- as chatlab_app, INSERT and SELECT on audit_entry succeed; UPDATE, DELETE and TRUNCATE fail with permission denied
- as chatlab_app, deleting a server row still sets audit_entry.server_id to NULL (FK action runs as owner)
- backfill sets channel_id for existing channel, message and upload entries and leaves others NULL
- app_setting refuses an unknown key; schema shape lists app_setting and audit_entry.channel_id
- config refuses a missing DATABASE_MIGRATION_URL
Reference: plan/DECISIONS.md#adr-021 (items 1-2), docs/threat-model.md#audit-and-logs, docs/data-model.md#migrations,
.claude/skills/data-workflow-design
Out of scope: the audit-prune job (ADR-021 item 2 fixes how it will delete), any use case.
- [ ] done

### P6-C2 Member administration routes and role change (P6-1 members and bans, P6-6 role) [x]
Worker: implementer
Files: apps/server/src/modules/servers/domain/use-cases/update-role.ts (new), .../use-cases/unban.ts (new),
.../use-cases/remove.ts, .../use-cases/ban.ts, apps/server/src/modules/servers/http/servers.ts,
apps/server/src/modules/servers/adapters/*.ts, apps/server/test/servers/*.test.ts
Depends on: none
Routes and actions: PATCH .../members/:userId `member.updateRole`; DELETE .../members/:userId
`member.remove`; PUT .../bans/:userId `member.ban`; DELETE .../bans/:userId `member.unban`;
GET .../bans `member.listBanned` (paged, by banned_at desc, user id).
Behaviour:
- Role change applies the `rank` guard (docs/permissions.md#guards): nobody changes their own
  role; an admin cannot grant admin or owner; an owner may grant owner.
- Role change writes audit `member.updateRole` with before and after role and publishes
  `memberRoleChanged` to server members. It does not revoke sessions (ADR-021 item 4).
- Unban moves a 'banned' Membership to 'removed' (rejoin allowed); unban of a non-banned user is `NOT_FOUND`.
- Remove and ban routes call the Phase 3 use cases unchanged (events, hook, audit already there).
Tests first:
- an owner promotes a member to admin; the entry holds before and after role; memberRoleChanged reaches members
- the rank guard refuses: self change, admin granting admin, admin acting on an owner (table test)
- remove and ban by route end the membership; the target's subscriptions in that server close
- unban then rejoin succeeds; unban of an active member is NOT_FOUND; listBanned pages in order
Reference: docs/api.md (server members rows), docs/workflows.md#membership, docs/events.md (memberRoleChanged)
Out of scope: audit.listServer (P6-C3), web (P6-C5).
- [ ] done

### P6-C3 Audit reads, private-channel filter and writer rule (P6-1 audit, P6-2 audit, P6-8) [x]
Worker: implementer
Files: apps/server/src/modules/audit/domain/entry.ts, apps/server/src/modules/audit/adapters/audit-repo.ts,
apps/server/src/modules/audit/index.ts, every channel-scope audit writer (channels, messaging, files use cases),
apps/server/src/modules/channels/index.ts (export `auditVisibleChannelIds`),
apps/server/src/modules/admin/index.ts and admin/http/audit.ts (new), apps/server/src/main.ts, apps/server/test/audit/*.test.ts
Depends on: P6-C1
Routes and actions: GET /api/servers/:serverId/audit `audit.listServer`; GET /api/admin/audit `app.audit.list`.
Behaviour:
- `AuditEntryInput` gains `channelId`; every entry whose scope resolves through a channel,
  message or upload sets it (channel.*, channelMember.*, privateChannel.join, message.delete, upload.*).
- Entries with the channelId of a private channel hold ids only: no name, topic, filename or text.
- `audit.listServer`: owners get every entry of the server; admins get entries with channelId
  NULL or in `auditVisibleChannelIds(serverId, userId)` (public channels of the server, deleted or
  not, plus private ones where the caller is a ChannelMember). Filter runs in the SQL before LIMIT.
- `app.audit.list` returns all entries, by at desc, id. Neither route returns `source_address`;
  both drop `objectKey` from before and after (one mapper `toAuditView`).
Tests first:
- an admin who is not a ChannelMember sees no channel.create, channelMember.*, message.delete or upload.* entry of a private channel
- that admin sees them after being added; an owner sees them always; a purged channel's entries are hidden from admins
- paging over a mix of hidden and visible entries returns full pages and a correct nextCursor
- writer test: every private-channel entry in a scripted session holds no name, topic or filename
- app.audit.list returns the hidden entries; no response contains objectKey or source_address
Reference: docs/permissions.md#audit-row-filter, plan/DECISIONS.md#adr-021 (item 3), docs/api.md (audit rows)
Out of scope: app routes other than audit (P6-C4).
- [ ] done

### P6-C4 Admin module: settings, users, servers (P6-2, P6-6 disable) [x]
Worker: implementer
Files: apps/server/src/modules/admin/domain/*.ts, admin/adapters/*.ts, admin/http/admin.ts,
apps/server/src/modules/identity/index.ts (export `revokeAllSessionsOf`), apps/server/src/main.ts, apps/server/test/admin/*.test.ts
Depends on: P6-C3
Routes and actions: GET /api/admin/users `app.user.list`; POST .../users/:userId/disable `app.user.disable`
(guard `notSelf`); POST .../users/:userId/enable `app.user.enable`; GET /api/admin/servers `app.server.list`;
POST .../servers/:serverId/disable `app.server.disable`; POST .../enable `app.server.enable`;
DELETE /api/admin/servers/:serverId `app.server.delete`; GET and PATCH /api/admin/settings
`app.settings.read`, `app.settings.update`.
Behaviour:
- Admin implements `ServerCreationPolicy` from AppSetting (default "everyone") and `main.ts`
  wires it instead of the fixed policy (ADR-018 item 3).
- Disable sets the user 'disabled', revokes every active session, sends sessionRevoked
  ('disabled') and closes the sockets (code 4401); the next request answers `USER_DISABLED`.
- Server disable sends serverDeleted ('disabled') to members and stops fan-out of its channels;
  member routes answer `SERVER_DISABLED`; enable restores access. Delete soft-deletes and sends serverDeleted ('deleted').
- Every app action writes an audit entry with before and after status or setting; no response
  holds messages, private channel names or channel members.
Tests first:
- disabling a user ends their sessions and sockets; their next request is USER_DISABLED; enable lets them sign in again
- an app admin disabling themselves gets FORBIDDEN
- with server_creation "app_admins", a non-admin's server.create is FORBIDDEN and an app admin's succeeds
- server disable stops message events to its members and enable restores them; delete hides the server
- each app action writes one entry with actor, target, before and after (table test)
Reference: docs/api.md#app-administration, docs/workflows.md#session-module-identity, docs/events.md, docs/screens.md#6-app-admin-admin
Out of scope: web (P6-C7), the purge job.
- [x] done

### P6-C5 Web server settings: tabs, Members and Bans (P6-5) [x]
Worker: frontend-designer
Files: apps/web/src/components/Tabs.tsx, components/DataTable.tsx (paged table with skeleton, empty, error),
apps/web/src/screens/settings/*.tsx, apps/web/src/api.ts, strings.ts, their tests
Depends on: P6-C2
Behaviour:
- Settings shows Tabs General, Members, Channels, Invites, Bans, Activity per docs/screens.md#5-server-settings-serveridsettings;
  moderators see only Invites; members get NoPermission.
- Members: paged table; row menu Change role (only roles below the caller's rank, owners may set
  owner), Remove, Ban with reason and ConfirmDialog; rows the caller does not outrank have no menu;
  own row offers Leave, with LAST_OWNER shown as "Choose another owner first".
- Bans: table with name and reason, Unban per row. member events patch both tables.
- Each tab has skeleton, empty line, ErrorState with Retry; FORBIDDEN on a row action shows a toast and refetches.
Tests first:
- an admin sees no menu on an owner's row and no admin option in Change role
- banning asks for confirmation, then the row leaves Members and appears in Bans
- loading, empty and error states render for Members and Bans; Retry refetches
Reference: .claude/skills/ui-system, docs/ui-system.md, docs/screens.md#5
Out of scope: Channels, Invites, Activity (P6-C6).
- [x] done

### P6-C6 Web server settings: Channels, Invites and Activity (P6-5)
Worker: frontend-designer
Files: apps/web/src/screens/settings/*.tsx, apps/web/src/components/AuditTable.tsx (reused by P6-C7), api.ts, strings.ts, tests
Depends on: P6-C3, P6-C5
Behaviour:
- Channels: visible channels with Rename, Edit topic and Delete (ConfirmDialog says messages and files go too).
- Invites: table of codeHint, state, uses over max, expiry, creator; Create shows the code once with Copy link;
  moderators can revoke only their own.
- Activity: paged AuditTable of at, actor, action, target id; never resolves private channel names.
- Loading, empty and error states on each tab.
Tests first:
- deleting a channel asks for confirmation and removes it from the list
- a moderator sees Revoke only on invites they created; the new code is shown once
- Activity renders pages and its loading, empty and error states
Reference: docs/screens.md#5, .claude/skills/ui-system
Out of scope: the private channel members panel (ADR-021 item 5).
- [x] done

### P6-C7 Web app admin screens (P6-5)
Worker: frontend-designer
Files: apps/web/src/screens/admin/*.tsx (new), apps/web/src/router.ts, app-shell account menu, api.ts, strings.ts, tests
Depends on: P6-C4, P6-C6
Behaviour:
- `/admin` appears in the account menu only when `isAppAdmin`; others get NoPermission.
- Tabs Users, Servers, Settings, Activity per docs/screens.md#6-app-admin-admin; the caller's own
  row has no Disable; Delete server asks to type the server name; Settings radio Everyone or App admins only.
- No screen shows messages, private channel names or channel members.
- Loading, empty and error states on each tab (Users is never empty).
Tests first:
- a non-admin visiting /admin sees NoPermission and no menu entry
- disabling a user confirms first and the row shows 'disabled'; own row has no Disable
- changing the setting saves and shows the new value; each tab renders loading, empty and error
Reference: docs/screens.md#6, .claude/skills/ui-system
Out of scope: hiding "Create server" for non-admins (ADR-021 item 5).
- [x] done

### P6-C8 Privilege and audit coverage tests (P6-3, P6-4, accept)
Worker: test-engineer
Files: apps/server/test/phase6/privilege.test.ts, apps/server/test/phase6/audit-coverage.test.ts
Depends on: P6-C2, P6-C3, P6-C4
Behaviour:
- A server owner or admin calling every `app.*` route gets FORBIDDEN.
- An admin of server A calling every server- and channel-class admin route on server B gets NOT_FOUND.
- Nobody raises their own role through any route; the last owner cannot be removed, banned or leave.
- Every audited admin action in docs/permissions.md#matrix and docs/workflows.md writes one entry
  with actor, target and the documented before and after.
Tests first:
- table test over all app routes with owner, admin, moderator, member callers: FORBIDDEN
- table test over all server admin routes from a foreign server's admin: NOT_FOUND
- self role change for each role is FORBIDDEN; last owner leave answers LAST_OWNER
- table test: each admin action produces exactly one matching audit entry
Reference: docs/threat-model.md#admin, docs/permissions.md#testing-the-matrix-p3-5
Out of scope: fixing product code; report failures as findings to the orchestrator.
- [x] done
