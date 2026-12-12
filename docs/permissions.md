# Permissions

Decision: ADR-015 (fixed roles, deny by default, no channel overrides, no admin bypass).
One pure function `authorize(subject, actionId, scope)` in the servers module decides
every check. Routes and WebSocket operations declare their action id (`api.md`,
`events.md`); a route without one fails the startup check (P3-6).

## Subjects
- **anonymous**: no valid session.
- **signed-in user**: a valid session of an 'active' User.
- **app admin**: a signed-in user with `is_app_admin` (configured claim or subject list, P2-4).
- **server roles** (Membership in state 'active'), ranked high to low: owner (4), admin (3),
  moderator (2), member (1). **non-member**: no Membership, or one in 'left', 'removed' or
  'banned'.

## Resolution rule
A test follows these steps in order; the first step that decides, decides.

1. Look up the action id in the matrix below. Unknown action id: deny (`FORBIDDEN`).
2. Action class **public**: allow.
3. No valid session, or the session is not 'active' or is past an expiry: deny
   (`UNAUTHENTICATED`).
4. The User is 'disabled': deny (`USER_DISABLED`). (Disabling also revokes all sessions.)
5. Action class **app** (id starts with `app.`): deny (`FORBIDDEN`) unless the user is app
   admin; then apply the cell's guard, if any (table "Guards"). No other class ever looks at `is_app_admin`.
6. Action class **self**: allow if the action's guard in the "Self actions" table holds,
   else deny with the code listed there.
7. Action class **server**: load the Server from the scope. Missing or soft-deleted: deny
   (`NOT_FOUND`). Load the caller's Membership. None, or state not 'active': deny
   (`NOT_FOUND`, so ids of other servers leak nothing). Server 'disabled': deny
   (`SERVER_DISABLED`).
8. If the matrix cell for the caller's role is not "yes" or a named guard: deny (`FORBIDDEN`).
9. If the cell names a guard, evaluate it (table "Guards"). Fails: deny with its code.
10. Allow. Nothing reaches this step without passing steps 1 to 9.

A channel-scoped or message-scoped action resolves its Server from the Channel or Message
first (soft-deleted channel or missing message: `NOT_FOUND`), then follows step 7.

## Matrix
Columns: AA app admin (server columns use the user's own Membership, never AA),
OW owner, AD admin, MO moderator, ME member, NM non-member (signed in).
"yes" allows, "-" denies, a guard name allows when the guard holds.

| Action id | Class | AA | OW | AD | MO | ME | NM | Route or event |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| health.read | public | yes | yes | yes | yes | yes | yes | GET /healthz, GET /readyz |
| auth.login | public | yes | yes | yes | yes | yes | yes | GET /api/auth/login |
| auth.callback | public | yes | yes | yes | yes | yes | yes | GET /api/auth/callback |
| session.revoke | self | yes | yes | yes | yes | yes | yes | POST /api/auth/logout |
| me.read | self | yes | yes | yes | yes | yes | yes | GET /api/me |
| realtime.connect | self | yes | yes | yes | yes | yes | yes | GET /api/ws (upgrade) |
| server.list | self | yes | yes | yes | yes | yes | yes | GET /api/servers |
| server.directory | self | yes | yes | yes | yes | yes | yes | GET /api/directory |
| server.create | self | creation | creation | creation | creation | creation | creation | POST /api/servers |
| server.join | self | joinable | joinable | joinable | joinable | joinable | joinable | POST /api/servers/:serverId/join |
| invite.accept | self | inviteUsable | inviteUsable | inviteUsable | inviteUsable | inviteUsable | inviteUsable | POST /api/invites/accept |
| server.read | server | - | yes | yes | yes | yes | - | GET /api/servers/:serverId |
| server.update | server | - | yes | yes | - | - | - | PATCH /api/servers/:serverId |
| server.delete | server | - | yes | - | - | - | - | DELETE /api/servers/:serverId |
| member.list | server | - | yes | yes | yes | yes | - | GET .../members |
| member.leave | server | - | lastOwner | yes | yes | yes | - | DELETE .../members/me |
| member.updateRole | server | - | rank | rank | - | - | - | PATCH .../members/:userId |
| member.remove | server | - | rank | rank | rank | - | - | DELETE .../members/:userId |
| member.ban | server | - | rank | rank | - | - | - | PUT .../bans/:userId |
| member.unban | server | - | yes | yes | - | - | - | DELETE .../bans/:userId |
| member.listBanned | server | - | yes | yes | - | - | - | GET .../bans |
| invite.list | server | - | yes | yes | yes | - | - | GET .../invites |
| invite.create | server | - | yes | yes | yes | - | - | POST .../invites |
| invite.revoke | server | - | yes | yes | creator | - | - | DELETE .../invites/:inviteId |
| channel.read | server | - | yes | yes | yes | yes | - | GET .../channels, GET /api/channels/:channelId/messages, subscribe |
| channel.create | server | - | yes | yes | - | - | - | POST .../channels |
| channel.update | server | - | yes | yes | - | - | - | PATCH /api/channels/:channelId, PUT .../channel-order |
| channel.delete | server | - | yes | yes | - | - | - | DELETE /api/channels/:channelId |
| message.send | server | - | yes | yes | yes | yes | - | POST /api/channels/:channelId/messages |
| message.editOwn | server | - | author | author | author | author | - | PATCH /api/messages/:messageId |
| message.delete | server | - | yes | yes | yes | author | - | DELETE /api/messages/:messageId |
| readState.update | server | - | yes | yes | yes | yes | - | PUT /api/channels/:channelId/read-state |
| upload.create | server | - | yes | yes | yes | yes | - | POST /api/channels/:channelId/uploads |
| upload.complete | server | - | uploader | uploader | uploader | uploader | - | POST /api/uploads/:uploadId/complete |
| upload.read | server | - | yes | yes | yes | yes | - | GET /api/uploads/:uploadId/download |
| audit.listServer | server | - | yes | yes | - | - | - | GET .../audit |
| app.user.list | app | yes | - | - | - | - | - | GET /api/admin/users |
| app.user.disable | app | notSelf | - | - | - | - | - | POST /api/admin/users/:userId/disable |
| app.user.enable | app | yes | - | - | - | - | - | POST /api/admin/users/:userId/enable |
| app.server.list | app | yes | - | - | - | - | - | GET /api/admin/servers |
| app.server.disable | app | yes | - | - | - | - | - | POST /api/admin/servers/:serverId/disable |
| app.server.enable | app | yes | - | - | - | - | - | POST /api/admin/servers/:serverId/enable |
| app.server.delete | app | yes | - | - | - | - | - | DELETE /api/admin/servers/:serverId |
| app.settings.read | app | yes | - | - | - | - | - | GET /api/admin/settings |
| app.settings.update | app | yes | - | - | - | - | - | PATCH /api/admin/settings |
| app.audit.list | app | yes | - | - | - | - | - | GET /api/admin/audit |

`...` stands for `/api/servers/:serverId`. For server-class rows the AA column is "-"
because app admin gets no server right from being app admin; an app admin who is also a
member of a server acts there with that Membership's role. For public and self rows every
column reads the same, because the class does not depend on server role.

## Self actions
| Action id | Guard | Deny code |
| --- | --- | --- |
| session.revoke, me.read, realtime.connect, server.list, server.directory | none | - |
| server.create (guard `creation`) | AppSetting `server_creation` is "everyone", or it is "app_admins" and the user is app admin | `FORBIDDEN` |
| server.join (guard `joinable`) | Server exists, not deleted, 'active', visibility 'public'; caller's Membership is none, 'left' or 'removed' (already 'active' returns it unchanged) | `NOT_FOUND` if not public or missing, `BANNED` if 'banned' |
| invite.accept (guard `inviteUsable`) | Invite found by code hash, state 'active', not past `expires_at`, server 'active' and not deleted; caller not 'banned' | `INVITE_INVALID` (one code for unknown, expired, exhausted, revoked), `BANNED` |

## Guards
| Guard | Holds when | Deny code |
| --- | --- | --- |
| author | the caller wrote the Message | `FORBIDDEN` |
| uploader | the caller created the Upload | `FORBIDDEN` |
| creator | the caller created the Invite | `FORBIDDEN` |
| rank | target is not the caller; the caller is an owner, or the caller's rank is higher than the target's current rank; for `member.updateRole` the new role's rank is lower than the caller's, except that an owner may grant owner | `FORBIDDEN` |
| lastOwner | the caller is not the server's only 'active' owner | `LAST_OWNER` |
| notSelf | the target user is not the caller (app admins cannot disable themselves) | `FORBIDDEN` |

Owners may act on other owners; the acting owner stays owner, so only `member.leave` can
leave a server without an owner and only it checks `lastOwner`. Nobody can raise their own
role: `rank` refuses any target equal to the caller (P6-4).

## Realtime checks
- `realtime.connect` needs the session cookie and an allowed `Origin` (ADR-005).
- Subscribing to a channel checks `channel.read`. Fan-out and replay re-check it against
  current Membership (ADR-016). Ban, removal and session revoke close subscriptions or sockets.

## Testing the matrix (P3-5)
One table test walks every (action id, subject column) cell above and asserts allow or
the deny code; guard rows add one passing and one failing case each. Cross-server tests
(P3-6) use a member of server A on every server-class action of server B and expect `NOT_FOUND`.
