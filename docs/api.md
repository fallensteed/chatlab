# REST API catalogue

All routes are JSON over HTTPS, same origin as the web client. Every route declares one
permission action id (`permissions.md`); a route without one fails the startup check
(P3-6). Schema names follow `<entity><Action>Request` and `<entity><Action>Response` and
are the zod names in `packages/contracts` minus the `Schema` suffix of the export
(`pageRequest` is `pageRequestSchema`, type `PageRequest`). Views (`messageView`,
`attachmentView`) are shared with `events.md`. `auditEntryView`: `id`, `at`, `actorId`,
`serverId`, `action`, `targetType`, `targetId`, `before`, `after`. Ids in paths are UUIDs (`idSchema`); a malformed id is `VALIDATION_FAILED`.

## Conventions
- Authentication: the session cookie (ADR-005). State-changing methods (POST, PUT, PATCH,
  DELETE) also need `Origin` equal to the public origin and `Content-Type:
  application/json` when a body is sent; otherwise `ORIGIN_REJECTED`.
- Request bodies are strict: unknown keys are `VALIDATION_FAILED`.
- Lists take `pageRequest` (`limit` 1..100, default 50; opaque `cursor`) and return
  `{ items, nextCursor }` with `nextCursor` null on the last page. Order is stable with a
  unique tiebreaker (stated per route); there is no offset.
- Responses never contain session ids, invite codes (except once, at creation), object
  keys, presigning credentials or OIDC tokens.
- Every response carries `x-request-id`; errors repeat it in the envelope.

## Error envelope
Defined once as `errorResponse`:

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Readable text", "requestId": "...",
  "details": [{ "path": "body.name", "issue": "too_long" }] } }
```

`details` appears only for `VALIDATION_FAILED`. `message` is for people and never holds
personal data or internals.

| Code | HTTP | Meaning |
| --- | --- | --- |
| VALIDATION_FAILED | 400 | body, query or path failed its schema |
| UNAUTHENTICATED | 401 | no valid session |
| FORBIDDEN | 403 | the role or guard does not allow the action |
| ORIGIN_REJECTED | 403 | missing or foreign `Origin`, or wrong content type |
| USER_DISABLED | 403 | the account is disabled |
| SERVER_DISABLED | 403 | the server is disabled by an app admin |
| BANNED | 403 | the caller is banned from the server |
| NOT_FOUND | 404 | missing, deleted, in a server the caller is not a member of, or in a private channel the caller is not a ChannelMember of |
| CONFLICT | 409 | unique name taken or state changed underneath (e.g. channel name; names are unique across public and private channels) |
| LAST_OWNER | 409 | the action would leave the server without an owner |
| IDEMPOTENCY_CONFLICT | 409 | a `clientKey` reused with different content |
| UPLOAD_REJECTED | 409 | the uploaded object is missing or differs from the request |
| UPLOAD_NOT_READY | 409 | an attachment is not in state 'uploaded', or a download asked of an unattached upload |
| INVITE_INVALID | 410 | invite unknown, expired, exhausted or revoked |
| PAYLOAD_TOO_LARGE | 413 | body or declared upload size over the limit |
| UNSUPPORTED_MEDIA_TYPE | 415 | upload content type outside the allow list |
| RATE_LIMITED | 429 | over a rate limit; `Retry-After` set |
| INTERNAL | 500 | unexpected failure; details only in logs |
| UNAVAILABLE | 503 | dependency down (database, store, issuer) |

`RESYNC_REQUIRED` is a realtime code only (`events.md`).

## Limits stated here for the contracts
Server name 1..100; channel name 1..80; topic 0..250; message body 1..4000; ban reason
0..500; filename 1..255; attachments per message 0..10; invite `maxUses` null or 1..1000;
invite `expiresInHours` 1..720 (default 168); reorder list 1..500 channel ids; channel
`visibility` 'public' (default) or 'private', fixed at creation; upload
size 1..configured maximum. Strings are trimmed; a name that is empty after trimming fails.

## Routes
`S` = `/api/servers/:serverId`. Errors listed are those beyond the always-possible
`UNAUTHENTICATED` (non-public routes), `SERVER_DISABLED` (server-scoped routes),
`VALIDATION_FAILED`, `RATE_LIMITED`, `INTERNAL`.

### Health and sign-in (public)
| Method | Path | Action id | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | /healthz | health.read | - | healthResponse | - |
| GET | /readyz | health.read | - | healthResponse | UNAVAILABLE |
| GET | /assets/* | web.read | - | a built web asset, `cache-control: public, max-age=31536000, immutable`; registered only when `WEB_ROOT` is set | NOT_FOUND |
| GET | any other non-`/api` path accepting `text/html` | web.read | - | `index.html` with `cache-control: no-cache` and the security headers; only when `WEB_ROOT` is set, otherwise NOT_FOUND | NOT_FOUND |
| GET | /api/auth/login?returnTo= | auth.login | authLoginRequest (query: `returnTo` optional relative path, max 512, default `/`; an unusable value falls back to `/`) | 302 to issuer | UNAVAILABLE |
| GET | /api/auth/callback?code=&state= | auth.callback | authCallbackRequest (query, not strict: unknown keys such as `session_state` are dropped; `code`, `state`, `iss`, `error` optional; query response mode only, never form_post, so the SameSite=Lax binding cookie arrives, ADR-005) | 302 to `returnTo` or `/signin-failed` | - (every failure, including a malformed query or an issuer `error`, redirects; never 400) |
| POST | /api/auth/logout | session.revoke | - | 204 | ORIGIN_REJECTED |

### Self
| Method | Path | Action id | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | /api/me | me.read | - | meReadResponse (`id`, `displayName`, `isAppAdmin`) | USER_DISABLED |
| GET | /api/ws | realtime.connect | upgrade | WebSocket (`events.md`) | ORIGIN_REJECTED |
| GET | /api/servers | server.list | pageRequest | serverListResponse (serverView + `myRole`; by name, id) | - |
| GET | /api/directory | server.directory | pageRequest | serverDirectoryResponse (public, active; by name, id) | - |
| POST | /api/servers | server.create | serverCreateRequest (`name`, `visibility`) | serverCreateResponse (201) | FORBIDDEN |
| POST | S/join | server.join | - | serverJoinResponse (memberView) | NOT_FOUND, BANNED |
| POST | /api/invites/accept | invite.accept | inviteAcceptRequest (`code`, in the body so it never reaches logs as a URL) | inviteAcceptResponse (serverView, memberView) | INVITE_INVALID, BANNED |

### Server and members
| Method | Path | Action id | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | S | server.read | - | serverReadResponse (serverView + `myRole`) | NOT_FOUND, SERVER_DISABLED |
| PATCH | S | server.update | serverUpdateRequest (`name`?, `visibility`?; at least one) | serverUpdateResponse | NOT_FOUND, FORBIDDEN |
| DELETE | S | server.delete | - | 204 | NOT_FOUND, FORBIDDEN |
| GET | S/members | member.list | pageRequest | memberListResponse (memberView; by id) | NOT_FOUND |
| DELETE | S/members/me | member.leave | - | 204 | NOT_FOUND, LAST_OWNER |
| PATCH | S/members/:userId | member.updateRole | memberUpdateRoleRequest (`role`) | memberUpdateRoleResponse (memberView) | NOT_FOUND, FORBIDDEN |
| DELETE | S/members/:userId | member.remove | - | 204 | NOT_FOUND, FORBIDDEN |
| GET | S/bans | member.listBanned | pageRequest | memberListBannedResponse (`userId`, `displayName`, `reason`; by id) | NOT_FOUND, FORBIDDEN |
| PUT | S/bans/:userId | member.ban | memberBanRequest (`reason`?) | 204 | NOT_FOUND, FORBIDDEN |
| DELETE | S/bans/:userId | member.unban | - | 204 | NOT_FOUND, FORBIDDEN |
| GET | S/invites | invite.list | pageRequest | inviteListResponse (inviteView: `id`, `codeHint`, `state`, `uses`, `maxUses`, `expiresAt`, `createdBy`; by id desc) | NOT_FOUND, FORBIDDEN |
| POST | S/invites | invite.create | inviteCreateRequest (`maxUses`?, `expiresInHours`?) | inviteCreateResponse (inviteView + `code`, 201) | NOT_FOUND, FORBIDDEN |
| DELETE | S/invites/:inviteId | invite.revoke | - | 204 | NOT_FOUND, FORBIDDEN |
| GET | S/audit | audit.listServer | pageRequest | auditListResponse (auditEntryView; by at desc, id; entries naming a private channel only for owners and admins who are its ChannelMembers, filtered in the query before paging, `permissions.md#audit-row-filter`) | NOT_FOUND, FORBIDDEN |

### Channels, messages, read state
| Method | Path | Action id | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | S/channels | channel.list | - (at most 500 per server, unpaged) | channelListResponse (channelView + `lastReadSeq`, `unreadCount`; public channels plus private ones the caller is in, filtered in the query; in the server's order; no position field, so gaps cannot reveal hidden channels) | NOT_FOUND |
| POST | S/channels | channel.create | channelCreateRequest (`name`, `topic`?, `visibility`?) | channelCreateResponse (201; a private channel's creator is its first ChannelMember) | NOT_FOUND, FORBIDDEN, CONFLICT |
| PUT | S/channel-order | channel.reorder | channelReorderRequest (`channelIds`: every channel the caller can see, in the new order; they keep the positions they already hold, invisible channels keep theirs) | channelListResponse | NOT_FOUND, FORBIDDEN, CONFLICT |
| PATCH | /api/channels/:channelId | channel.update | channelUpdateRequest (`name`?, `topic`?; at least one; never `visibility`) | channelUpdateResponse | NOT_FOUND, FORBIDDEN, CONFLICT |
| DELETE | /api/channels/:channelId | channel.delete | - | 204 | NOT_FOUND, FORBIDDEN |
| GET | /api/channels/:channelId/messages | channel.read | messageListRequest (pageRequest; cursor encodes `seq`, newest first) | messageListResponse (messageView; by seq desc) | NOT_FOUND |
| POST | /api/channels/:channelId/messages | message.send | messageSendRequest (`clientKey`, `body`?, `attachmentIds`?; body or attachment required) | messageSendResponse (messageView; 201, or 200 on repeat) | NOT_FOUND, UPLOAD_NOT_READY, IDEMPOTENCY_CONFLICT, PAYLOAD_TOO_LARGE |
| PATCH | /api/messages/:messageId | message.editOwn | messageEditRequest (`body`) | messageEditResponse (messageView) | NOT_FOUND, FORBIDDEN |
| DELETE | /api/messages/:messageId | message.delete | - | 204 | NOT_FOUND, FORBIDDEN |
| PUT | /api/channels/:channelId/read-state | readState.update | readStateUpdateRequest (`lastReadSeq`) | readStateUpdateResponse (`lastReadSeq`, `unreadCount`) | NOT_FOUND |

### Private channel members
Channel routes resolve the private-channel step first (`permissions.md` step 8), so a
non-ChannelMember gets `NOT_FOUND`; on a public channel these routes answer `FORBIDDEN`.
`channelMemberView`: `userId`, `displayName`, `addedBy`, `addedAt`.

| Method | Path | Action id | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | /api/channels/:channelId/members | channelMember.list | pageRequest | channelMemberListResponse (channelMemberView; by user id) | NOT_FOUND, FORBIDDEN |
| PUT | /api/channels/:channelId/members/:userId | channelMember.add | - | channelMemberAddResponse (channelMemberView; 201, or 200 if already a member) | NOT_FOUND (also a target without an 'active' Membership), FORBIDDEN |
| DELETE | /api/channels/:channelId/members/:userId | channelMember.remove | - | 204 | NOT_FOUND (also a target who is not a ChannelMember), FORBIDDEN |
| DELETE | /api/channels/:channelId/members/me | channelMember.leave | - | 204 | NOT_FOUND, FORBIDDEN |
| GET | S/private-channels | privateChannel.list | pageRequest | privateChannelListResponse (`id`, `name`, `memberCount`; no topic, messages or names; by name, id) | NOT_FOUND, FORBIDDEN |
| POST | S/private-channels/:channelId/join | privateChannel.join | - | privateChannelJoinResponse (channelView; 201, or 200 if already a member) | NOT_FOUND (also a public, deleted or foreign channel), FORBIDDEN |

### Files
| Method | Path | Action id | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| POST | /api/channels/:channelId/uploads | upload.create | uploadCreateRequest (`filename`, `contentType`, `sizeBytes`) | uploadCreateResponse (`uploadId`, `putUrl`, `putHeaders`, `expiresAt`; 201) | NOT_FOUND, PAYLOAD_TOO_LARGE, UNSUPPORTED_MEDIA_TYPE, RATE_LIMITED |
| POST | /api/uploads/:uploadId/complete | upload.complete | - | uploadCompleteResponse (attachmentView) | NOT_FOUND, FORBIDDEN, UPLOAD_REJECTED |
| GET | /api/uploads/:uploadId/download | upload.read | - | uploadDownloadResponse (`url`, `expiresAt`) | NOT_FOUND, UPLOAD_NOT_READY |

### App administration
| Method | Path | Action id | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| GET | /api/admin/users | app.user.list | pageRequest | appUserListResponse (`id`, `displayName`, `email`, `status`, `isAppAdmin`; by created_at, id) | FORBIDDEN |
| POST | /api/admin/users/:userId/disable | app.user.disable | - | 204 | FORBIDDEN, NOT_FOUND |
| POST | /api/admin/users/:userId/enable | app.user.enable | - | 204 | FORBIDDEN, NOT_FOUND |
| GET | /api/admin/servers | app.server.list | pageRequest | appServerListResponse (serverView + `status`, `memberCount`; by created_at, id) | FORBIDDEN |
| POST | /api/admin/servers/:serverId/disable | app.server.disable | - | 204 | FORBIDDEN, NOT_FOUND |
| POST | /api/admin/servers/:serverId/enable | app.server.enable | - | 204 | FORBIDDEN, NOT_FOUND |
| DELETE | /api/admin/servers/:serverId | app.server.delete | - | 204 | FORBIDDEN, NOT_FOUND |
| GET | /api/admin/settings | app.settings.read | - | appSettingsReadResponse (`serverCreation`) | FORBIDDEN |
| PATCH | /api/admin/settings | app.settings.update | appSettingsUpdateRequest (`serverCreation`) | appSettingsUpdateResponse | FORBIDDEN |
| GET | /api/admin/audit | app.audit.list | pageRequest | auditListResponse (by at desc, id) | FORBIDDEN |

App admins may disable themselves only through another app admin; `app.user.disable` on
the caller returns `FORBIDDEN`.
