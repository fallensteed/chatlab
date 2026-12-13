# P7-6 security review: sign-in, sessions, authorisation, WebSocket, uploads

Date: 2026-12-12. Read-only review of `apps/server/src` against `docs/threat-model.md`
and `.claude/skills/secure-defaults`. No code was changed. The coordinator stopped the
review early, so the scope is partial (see "Not reviewed").

Counts: high 0, medium 3, low 5.

## Findings

| # | Sev | File:line | What an attacker could do | Fix | Owner sign-off |
|---|---|---|---|---|---|
| 1 | medium | `apps/server/src/app.ts:46`; `modules/realtime/http/upgrade-admission.ts:51`; the `inviteAcceptLimiter` and `createLimiter` wiring | Every limiter (auth, invite accept, upload create, WS upgrades, open sockets per user) keeps its state in process memory. With the P7-C4 autoscaler, each limit is multiplied by the replica count, and a restart resets it. Invite guessing and sign-in floods scale with the number of pods (threat-model #15, D rows). | Back the limiters with a shared store (Postgres or Redis), or pin the replica count and record the multiplied limits in an ADR. | Yes: architecture choice (new dependency or a fixed replica count) |
| 2 | medium | `modules/files/domain/use-cases/create.ts:7,50` | The presigned PUT stays valid for 15 minutes, but `completeUpload` checks HEAD only once. The uploader can PUT different bytes of the same type and length to the same key after verification and after the file is attached, so recipients and the audit trail see different content. This is an integrity gap for records. | On complete, copy the object to a final key that the PUT URL cannot write and store its ETag, or verify the ETag again before each download presign. | No |
| 3 | medium | `modules/files/domain/upload.ts:32` | The only quota is `maxPending`, which counts uploads in state `requested`. Uploads that are `uploaded` but unattached last 24 h, and attached ones last for ever, with no byte quota per user or per server. A member can fill the bucket at the create rate times `maxBytes` (threat-model #12 says "quotas from config"). | Add per-user and per-server byte quotas that count requested, uploaded and attached bytes, enforced in `checkUploadRequest`. | Yes: quota values |
| 4 | low | `modules/files/domain/upload.ts:48` | `verifyStoredObject` compares the client-set S3 Content-Type and length only, so the bytes are never checked. A file declared `image/png` that holds other content is accepted, and it is served inline if the type is on the inline list. A separate S3 origin limits the impact. | For types on the inline list, read the first bytes on complete and check the file signature; reject on mismatch. | No |
| 5 | low | `modules/realtime/http/upgrade-admission.ts:45,51` | The open-socket check (`admit`) and the increment (`opened`) are separate steps around the upgrade, so concurrent upgrades all pass the check and exceed `openSocketsPerUser`. The upgrade rate limit bounds this. | Reserve the slot in `admit` and release it if the upgrade fails or the socket closes. | No |
| 6 | low | `modules/identity/domain/use-cases/sign-in-user.ts:35` | The app-admin flag is re-read only at sign-in. Removing a subject from `APP_ADMIN_SUBJECTS`, or the claim at the IdP, leaves app-admin power until the session ends (up to 7 days). | At start-up, revoke the sessions of users whose flag no longer matches the config, or re-evaluate the flag on each request. | No |
| 7 | low | `modules/identity/index.ts:40-41` | The default timeouts (12 h idle, 7 days absolute) are long for a defence deployment. A stolen or unattended session stays valid for days. | Set the defaults to a policy value, for example 30 min idle and 12 h absolute, and record it in an ADR. | Yes: session policy |
| 8 | low | `apps/server/src/http/security-headers.ts:14` | The CSP has no `form-action`, and `default-src` does not cover it. Injected markup could post a form to any origin. | Add `form-action 'self'` (and an explicit `script-src 'self'`) to the CSP. | No |

Defence in depth, not counted as a finding: `isSessionUsable`
(`modules/identity/domain/use-cases/check-session.ts:18`) does not check `user.status`. It
relies on user disable revoking sessions, which this review did not verify (see below).

## Checked and fine
- OIDC: PKCE S256, state stored hashed, a binding cookie for login CSRF, nonce, and a
  second `jwtVerify` for issuer, audience and signature. An issuer that is neither https
  nor loopback is refused at start-up. The return path must be relative (`returnToSchema`).
- Sessions: 256-bit random token stored as SHA-256, rotated at sign-in with the old one
  revoked. Cookie is HttpOnly, Secure, SameSite=Lax, Path=/. Idle and absolute timeouts;
  revoke on sign-out.
- CSRF: an `onRequest` hook requires the exact public Origin and a JSON or empty body on
  POST, PUT, PATCH and DELETE.
- Authorisation: a route without a known action fails at registration. The resolver
  denies by default, gives NOT_FOUND for private channels and non-members, blocks
  raising one's own role, and enforces the last-owner guard.
- WebSocket: Origin check, cookie session, `realtime.connect` permission, 16 KiB frame
  cap, frame rate, subscription cap, heartbeat with idle close, slow-consumer close,
  session re-check every 30 s, and `sessionRevoked` closes the sockets. Access is re-read
  from the database on every subscribe and every delivery.
- Uploads: permission check before presign; the key is chosen by the server; the PUT
  signs content-type and content-length; the GET lives 300 s and is audited; a missing
  upload and a hidden one give the same NOT_FOUND.

## Not reviewed (follow-up)
- Whether `setUserStatus` revokes sessions in the same transaction.
- `deliverServerEvent`, `contentDisposition`, and log redaction.
- The messaging, channel and admin route handlers.
- The default limiter and upload values in `config.ts`.
