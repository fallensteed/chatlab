# Security exceptions (Phase 7 review)

Findings of `plan/security-review-p7.md` that are not fixed in P7-C6. Review date of every
entry: 2026-12-12. "Sign-off" means the owner must accept or schedule the item; each is also
listed in `plan/STATE.md`. No HIGH finding exists.

| Id | Finding | Why it stays open / mitigation | Sign-off |
|---|---|---|---|
| SE-1 | Rate limiters (auth, invite accept, upload create, WS upgrade, open sockets) keep state in process memory; limits multiply by replica count and reset on restart (review #1, threat 15) | Internal testing only. Mitigation: keep the replica count low; invite codes are 128-bit so guessing stays infeasible. Needs a shared store or a pinned replica count (ADR) | Owner: yes (architecture choice) |
| SE-2 | Presigned PUT stays valid 15 minutes, so bytes can be replaced after `completeUpload` verified the object (review #2) | Needs an object ETag in the `ObjectStore` port, a stored ETag column and a re-check or copy-to-final-key; larger than a cheap fix. Mitigation: URL lifetime is short, uploader is an authenticated member, downloads are audited | Owner: no; architect to schedule |
| SE-3 | No per-user or per-server byte quota; only `maxPending` counts (review #3, threat 12) | Quota values are a product decision | Owner: yes (quota values) |
| SE-4 | Content type is the client-declared header; bytes are not sniffed (review #4) | Separate S3 origin, `nosniff`, attachment disposition outside the inline list limit impact. Magic-byte check is a later task | Owner: no |
| SE-5 | App-admin flag is re-read only at sign-in; removal leaves power until the session ends (review #6) | Sessions are bounded by SE-6 timeouts; revoke sessions of the user by hand on removal | Owner: no |
| SE-6 | Session defaults of 12 h idle and 7 days absolute are long (review #7) | Configurable; internal testing only | Owner: yes (session policy) |
| SE-7 | Areas the finished review still did not cover: headers S3 returns on the presigned GET (`nosniff`, content-type override), whether audit entries record the client address, and the servers module invite, role and ban routes (review "Still not covered") | Second pass covered revocation, `deliverServerEvent`, `contentDisposition`, log redaction, messaging/channel/admin routes and `config.ts` defaults; no finding there | Owner: yes (accept or commission follow-up review) |
| SE-8 | `isSessionUsable` does not check `user.status` (defence in depth) | Relies on disable revoking sessions (covered by tests and the second review pass) | Owner: no |

Fixed after the review: unexpected errors log only error name and Postgres code, never SQL or bound params (review #9).

Fixed in P7-C6: CSP now has `form-action 'self'` and `script-src 'self'` (review #8); the
open-socket cap reserves its slot in `admit` (review #5).
