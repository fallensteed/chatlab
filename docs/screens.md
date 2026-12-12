# Screens

Each screen lists its routes (`api.md`), events (`events.md`), the permission action ids
that hide or disable controls (`permissions.md`), and its states. Components and state
rules are in `ui-system.md`. All state is in memory (ADR-006); the URL holds the place:
`/s/:serverId/c/:channelId`, `/s/:serverId/settings`, `/admin`, `/invite`, `/signin`.

**Hide or disable.** The client learns what the caller may do from `myRole` (serverView)
and from which routes answer. A control the role can never use is hidden (a member never
sees "Server settings"). A control that is allowed in general but not now is disabled with
a visible reason (composer while offline). The server decides regardless; a `FORBIDDEN`
answer shows `NoPermission` or a toast "You cannot do that" and refetches `GET /api/me`
and `S`. Errors map by `code` through one table in `strings.ts`.

## 1. Sign in (`/signin`)
Uses: `GET /api/auth/login?returnTo=` (auth.login), `GET /api/me` (me.read).
- Content: product name, one button "Sign in" (a full-page navigation to the login route,
  which redirects to the OIDC provider). Reason line when redirected here: "Your session
  ended" (`sessionRevoked` reason 'expired' or 'signedOut') or "Your account is disabled.
  Ask an app admin" (`USER_DISABLED`, `reason` 'disabled').
- Loading: on first load `GET /api/me` shows a centred skeleton, then either the app or this
  screen. Empty: n/a. Error: `UNAVAILABLE` or issuer down: "Sign-in is unavailable right
  now" and Retry. No permission: the disabled-account message above, no button.
- After the callback the server redirects to `returnTo`; the client never sees tokens.

## 2. Shell, server rail and channel list
Uses: `GET /api/servers` (server.list), `GET S` (server.read), `GET S/channels`
(channel.list), `PUT S/channel-order` (channel.reorder), `POST S/channels` (channel.create),
`PUT /api/channels/:channelId/read-state` (readState.update), `GET /api/directory`
(server.directory), `POST /api/servers` (server.create).
Events: server scope `serverUpdated`, `serverDeleted`, `channelCreated`, `channelUpdated`,
`channelDeleted`, `channelMemberAdded`, `channelMemberRemoved`, `memberRemoved`,
`memberBanned`, `memberLeft` (own); user scope `readStateUpdated`, `sessionRevoked`;
connection `subscribeDenied`.

**Rail**: one button per server (initials avatar, name as accessible name, unread dot
when any channel is unread), then "Add server" (opens a menu: Create a server, Browse
directory, Join with an invite). "Create a server" is shown when `server.create` is
allowed; when the setting is "app_admins" and the user is not one, it is hidden, and the
directory and invite entries stay.

**Channel list** (`nav` "Channels"): server name header with a menu (Server settings when
`myRole` is owner or admin, Invite people when owner, admin or moderator, Leave server
for everyone). Below, a single `ul` in `channel.list` order; public and private channels
are mixed in one list and only the lock distinguishes them.
- `ChannelItem`: `#` icon or `LockIcon`, name, `Badge` with `unreadCount` (bold name when
  above 0), selected row uses `--color-surface-selected` and `aria-current="page"`.
- **Lock indicator**: private channels show `LockIcon` in `--color-private` before the
  name, with accessible text "Private channel" (screen readers hear "Private channel,
  design-review, 3 unread"). The same lock appears in the timeline header, the composer
  placeholder ("Message the 4 members of design-review") and the move-out dialogs.
- "Add channel" button (hidden unless owner or admin) opens the create dialog.
- Reorder: a drag handle is a mouse extra; the keyboard path is "Move up" and "Move down"
  in the item menu (owner or admin). The client sends only the channels it can see, in
  their new order (`channelIds`), and refetches `channel.list` on `channelOrderChanged`
  (also on `channelMemberAdded` for the user themself; `channelCreated` appends); a failure
  restores the old order with a toast.
- Moderators and members see no create, reorder or menu entries except "Mark as read" and
  "Leave channel" (private channels, `channelMember.leave`).

**Create channel dialog** (`channel.create`, owner or admin): fields Name (1..80, required),
Topic (0..250), and a radio group "Who can read it" with "Everyone in the server"
(public, default) and "Only people I add" (private, shows `LockIcon`). Help text under the
private option: "You cannot change this later. Owners and admins see the channel only
when added." On submit `POST S/channels`; for a private channel the dialog then opens the
members step (section 5, channel members) with the creator already listed, so adding
people is the natural next action; "Skip" closes it. Errors: `CONFLICT` "That name is
taken (names are shared by public and private channels)" beside the field;
`VALIDATION_FAILED` inline per `details[].path`; others as an `ErrorState` in the dialog.

**Private channels the owner is not in** (owner only, `privateChannel.list`): a last
section "Private channels you are not in" (collapsed, count in the heading) shows name and
member count only, no topic or messages. Each row has "Join" (`privateChannel.join`),
confirmed with: "Joining adds you to the member list and tells its members." This section
is fetched on opening and after reconnect, because owners get no live events for these
channels (`events.md`). Absent for every other role.

- Loading: `Skeleton` rows (6) in the list, rail avatars as circles. Empty (no channels):
  owner/admin "Create the first channel"; others "No channels yet. An admin will add some."
  Empty rail (no servers): full-page `EmptyState` "Join a server with an invite or browse
  the directory", plus "Create a server" when allowed. Error: `ErrorState` in the list
  region with Retry. No permission: `NOT_FOUND` for the server (removed, banned, deleted)
  shows "You no longer have access to this server" and returns to the rail; `SERVER_DISABLED`
  shows "An app admin has disabled this server". Offline: `ConnectionBanner`; the list stays.
- Live: `channelMemberRemoved` for the caller removes the private channel from the list and,
  if open, moves focus to the channel list heading and shows a toast "You were removed from
  design-review" (no reason). `channelMemberAdded` for the caller inserts the channel,
  quietly, with a toast "You were added to design-review". `channelDeleted` and
  `serverDeleted` behave likewise ("This channel was deleted").

## 3. Timeline (`/s/:serverId/c/:channelId`)
Uses: `GET /api/channels/:channelId/messages` (channel.read, cursor, newest first),
`PATCH /api/messages/:messageId` (message.editOwn), `DELETE /api/messages/:messageId`
(message.delete), read-state route above, `GET /api/uploads/:uploadId/download` (upload.read).
Events: WebSocket `subscribe` with `lastSeq`; channel scope `messageCreated`,
`messageEdited`, `messageDeleted`; connection `subscribed`, `subscribeDenied`,
`resyncRequired`, `ready`, `pong`, `error`.
- Header: `LockIcon` for private, channel name, topic, a "Members" button (opens the detail
  panel; for private channels the list is the ChannelMember list, section 5), and a
  "Channels" button below 48rem.
- Messages: author, time (viewer locale, full date on `title`/tooltip text also readable
  as text), body, "edited" mark, attachments as links named by filename with size.
  Edit and Delete in a message menu: Edit only for the author (`author` guard), Delete for
  the author, moderators, admins and owners (`message.delete`). Deleted messages show
  "Message deleted".
- Scroll up loads older pages through `nextCursor`; a "Loading earlier messages" row shows
  while fetching. New messages while scrolled up show the "New messages" button.
- `lastReadSeq` is sent when the newest message has been visible for 1 s and the tab is
  focused; `readStateUpdated` keeps other tabs in step.
- Loading: 8 skeleton message rows. Empty: "No messages yet. Say hello below." Error:
  `ErrorState` with Retry above the composer. `resyncRequired`: clear the list, refetch
  page 1, resubscribe with `lastSeq` null, no user action. Offline: `ConnectionBanner`,
  composer disabled "Reconnecting".
- No permission: `subscribeDenied` or `NOT_FOUND` renders "This channel does not exist or
  you cannot see it" with a link to the first channel; identical for a deleted channel and
  a private one the caller is not in. `FORBIDDEN` on send or edit shows a toast.

## 4. Composer with attach
Uses: `POST /api/channels/:channelId/messages` (message.send; `clientKey`, `body`,
`attachmentIds`), `POST .../uploads` (upload.create), the signed `putUrl` (browser PUT to
the object store with `putHeaders`), `POST /api/uploads/:uploadId/complete` (upload.complete).
Events: `messageCreated` (carries the author's `clientKey`, reconciles the pending message).
- Controls: multi-line `TextArea` (Enter sends, Shift+Enter newline, label "Message
  channel-name"), "Attach files" `IconButton` opening the native picker (drop and paste
  are extras), "Send" button. Send is disabled when the body is empty and no attachment is
  ready, when an attachment is still uploading, or when offline.
- Attachment chips list filename, size and a progress bar (`role="progressbar"` with
  value), "Remove" per chip. Flow per file: create, PUT, complete; failure shows the chip in
  error with the reason ("Too large", `PAYLOAD_TOO_LARGE`; "Type not allowed",
  `UNSUPPORTED_MEDIA_TYPE`; "Upload failed", `UPLOAD_REJECTED`) and "Retry" or "Remove".
  Limit 10 per message; the 11th is refused with a note.
- Pending message: shown at once, muted, "Sending". `IDEMPOTENCY_CONFLICT` or network
  failure: "Not sent" with Retry (same `clientKey`) and Discard. `VALIDATION_FAILED`: body
  over 4000 shows a counter from 3800 ("120 characters over").
- No permission: every reader may post, so there is no read-only state; if send answers `FORBIDDEN` or `NOT_FOUND` the composer is
  replaced by "You can no longer post here". Loading: composer visible but disabled until
  the channel loaded. Empty: placeholder text only.

## 5. Server settings (`/s/:serverId/settings`)
Visible to owner and admin (`server.update`); moderators reach only the Invites tab. A
direct visit by a member renders `NoPermission` ("Only owners and admins can change server
settings"). `Tabs`: General, Members, Channels, Invites, Bans, Activity.

**General** (`server.update`, `server.delete`): name, visibility radio (public or private
server), Save. "Delete server" (owner only; hidden for admin) opens `ConfirmDialog` where
the owner types the server name. Events: `serverUpdated` refreshes fields; edits in flight
by another admin cause a "Updated by someone else. Reload" notice on `CONFLICT`.

**Members** (`member.list`, `member.updateRole`, `member.remove`, `member.ban`,
`member.leave`): table of name and role, paged. Per row a menu: Change role (select
limited to roles below the caller's rank; owners may set owner), Remove, Ban (reason
0..500, `ConfirmDialog`). Rows of people the caller does not outrank have no menu
(the `rank` guard; own row has only "Leave server", which answers `LAST_OWNER` as "Choose
another owner first"). Events: `memberJoined`, `memberLeft`, `memberRemoved`,
`memberBanned`, `memberRoleChanged` patch the table.

**Channels** (owner or admin): list of channels the caller can see with Rename and Edit topic
(`channel.update`), Delete (`channel.delete`, `ConfirmDialog` naming the channel and
saying messages and files go too), and for private channels a "Members" button.
- **Channel members panel** (private channels; `channelMember.list`, `.add`, `.remove`,
  `.leave`): heading with `LockIcon` and "Only these people can read design-review". Table
  of `displayName`, who added them and when. "Add people" opens `MemberPicker` (search over
  active server members not yet in the channel; `PUT .../members/:userId`; allowed to any
  ChannelMember, so it shows for every reader, `activeMember` guard maps `NOT_FOUND` to
  "That person is no longer in the server"). "Remove" on a row (`channelMember.remove`,
  moderator or higher and `rank`; hidden for members) opens `ConfirmDialog` "Remove Ana
  from design-review? They lose access to its messages and files." Own row: "Leave channel".
  On public channels the button is absent (those answer `FORBIDDEN`). Events:
  `channelMemberAdded`, `channelMemberRemoved` patch the list; a removal of the caller
  closes the panel with the "removed" toast of section 2.
- Owners also get "Private channels you are not in" here (same data as section 2).
- Reordering is only in the channel list (section 2).

**Invites** (`invite.list`, `invite.create`, `invite.revoke`): table with `codeHint`, state,
uses over max, expiry, creator. "Create invite" dialog (max uses 1..1000 or unlimited,
expires in hours 1..720, default 168); on success the full code is shown once in a read-only
field with "Copy link" (clipboard API on user action, no storage) and the note "This code
is shown only now". Revoke: moderators only on their own invites (`creator`), others on all.

**Bans** (`member.listBanned`, `member.unban`; owner and admin): table with name and
reason, "Unban" per row.
**Activity** (`audit.listServer`; owner and admin): paged table `at`, actor, action, target.
Admins do not see entries about private channels they are not in (`permissions.md#audit-row-filter`).

States for all tabs: skeleton table; empty line with next action ("No bans. People you ban
appear here"); `ErrorState` with Retry; `FORBIDDEN` row actions show a toast and refetch;
`SERVER_DISABLED` banner. Mutations disable their button and set `aria-busy` while pending.

## 6. App admin (`/admin`)
Shown in the account menu only when `isAppAdmin` (`GET /api/me`); others reaching it get
`NoPermission` ("This area is for app admins"). Tabs: Users, Servers, Settings, Activity.
It never shows messages, channel names of private channels or channel members (ADR-015).
- Users (`app.user.list`, `.disable`, `.enable`): name, email, status, admin flag; Disable and
  Enable with `ConfirmDialog` ("Disabling signs the person out everywhere"); the caller's own
  row has no Disable (`notSelf`; a `FORBIDDEN` answer is shown as "Ask another app admin").
- Servers (`app.server.list`, `.disable`, `.enable`, `.delete`): name, status, member count;
  Delete asks to type the server name. Server settings are not reachable from here.
- Settings (`app.settings.read`, `.update`): "Who can create servers", radio "Everyone" or
  "App admins only"; Save.
- Activity (`app.audit.list`): paged audit table.
- States as in section 5; empty Users never occurs (the admin exists).

## 7. Invite accept (`/invite#code=...`)
Uses: `POST /api/invites/accept` (invite.accept; `code` in the body). The code travels in
the URL fragment so it never reaches server logs; the page reads it from `location.hash`,
removes it with `history.replaceState`, and keeps it only in memory.
- Not signed in: shows "Sign in to join" (login with `returnTo` the invite path including the
  fragment); after sign-in it continues here.
- Signed in: one dialog-like page "Join this server?" with "Join server" and "Not now". On
  success go to the server's first channel; already a member goes there too.
- Loading: button busy. Empty (no code in the fragment): "This link is incomplete. Ask for a
  new invite." Error: `INVITE_INVALID` "This invite has expired or was revoked. Ask for a new
  one" (no way to tell which); `BANNED` "You cannot join this server"; others `ErrorState`
  with Retry. No permission: `USER_DISABLED` as on sign-in.
