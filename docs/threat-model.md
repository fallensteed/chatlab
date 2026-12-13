# Chatlab threat model

Scope: the single Chatlab server (ADR-003 modules), the web client and the OIDC
providers (Keycloak, Authentik). Context: defence organisation, internal users, no data
kept on clients (ADR-006). Method: STRIDE per module, then the top 15 threats ranked.
Checklist source: `.claude/skills/secure-defaults`. Task ids refer to `plan/BACKLOG.md`.
Private channels follow ADR-015's P1-8 ruling: only explicit ChannelMembers read one, and
its existence, name, roster and content must stay invisible to everyone else.

## Actors and trust boundaries

| Actor | Trust | Boundary crossed |
|---|---|---|
| Signed-in member | Partly trusted; may be malicious or compromised | Browser to server (HTTPS, cookie) |
| ChannelMember | A member trusted with one private channel only | Channel-class routes, channel events |
| Server admin | Trusted inside their own server, but not inside private channels they are not in | Admin routes |
| Server owner | As admin, plus the audited, announced oversight path (`privateChannel.list`, `privateChannel.join`) | Owner routes |
| App admin | Trusted app-wide; no implicit server content; actions audited | App admin routes |
| Anonymous internet client | Untrusted | Sign-in, invite, health routes |
| Web client (browser) | Runs our code but under user control; holds no data at rest | Same-origin API and WebSocket |
| OIDC provider | Trusted for identity only; tokens checked, never forwarded | Back-channel token exchange |
| S3 store | Trusted storage; reached only by presigned URLs | Browser to S3, server to S3 |
| Operator / logs | Trusted, but logs must not hold secrets or bodies | Log pipeline |

## STRIDE per module

S = spoofing, T = tampering, R = repudiation, I = information disclosure,
D = denial of service, E = elevation of privilege.

### identity (OIDC, sessions, users)
| | Threat | Mitigation | Task |
|---|---|---|---|
| S | Forged or replayed ID token, code injection | PKCE, state, nonce, issuer, audience, expiry, signature checks | P2-2 |
| S | Session fixation or stolen session cookie | New opaque 256-bit id at sign-in (SHA-256 stored), HttpOnly, Secure, SameSite=Lax, timeouts | P2-3 |
| T | CSRF on cookie-authenticated routes; login CSRF | Origin check on every state change plus SameSite; LoginAttempt binding cookie | P2-3, P2-2 |
| R | User denies signing in | Sign-in, sign-out and failures audited with source address | P2-6 |
| I | Open redirect after sign-in leaks code or phishes | Exact redirect URI from config; return path must be relative | P2-9 |
| I | IdP tokens or cookies written to logs | Tokens stay server-side; log redaction tests | P2-10 |
| D | Sign-in flood | Rate limit on auth routes | P2-5 |
| E | Disabled user keeps a live session | Revoke sessions on disable; role change re-read on every request and fan-out, memberRoleChanged emitted (ADR-021 item 4) | P6-6 |

### servers (tenancy, membership, invites, roles)
| | Threat | Mitigation | Task |
|---|---|---|---|
| S | Guessed or replayed invite code | 128-bit random codes, expiry, max uses, rate limit on accept | P3-3, P3-8 |
| T | Member edits another server by changing ids | Check against the resource's server, not client ids | P3-6 |
| I | Cross-server data leak (tenancy) | Deny by default, cross-server tests, same 404 for not found and not allowed | P3-6 |
| E | User raises own role; last owner removed | Pure permission function, table tests, privilege tests | P3-5, P6-4 |
| E | Private access survives membership end: `MembershipEndedHook` unwired, failing or outside the transaction leaves ChannelMember rows, so leave/ban then rejoin restores the channel | Delete in the same transaction as the Membership change; no default no-op, startup fails if the port is unwired; leave, remove, ban then rejoin test | P3-10 |
| R | Membership end deletes ChannelMember rows without its own audit entry, so "who could read channel X at time T" is only partly reconstructable | Accepted for now: member entry plus earlier add entries; revisit for a defence deployment | (residual) |

### channels (including private channels)
| | Threat | Mitigation | Task |
|---|---|---|---|
| I | Private channel listed, read or counted by a non-member, owner and admin included | Step 8 in the pure resolver before the role cell; list filtered in the query | P3-4, P3-5, P3-9 |
| I | Probing ids: a different status, body or timing for "private" than for "missing" confirms existence | One loader query; `NOT_FOUND` byte-identical to a missing id; same for `subscribeDenied` | P3-9 |
| I | Position gaps: `channelView.position` (list and `channelCreated`) shows public channels at 0, 1, 3, revealing a hidden channel at 2; reorder keeps held positions, so gaps persist | Never expose the raw position: channelView has no position, clients use list order, reorder emits an empty `channelOrderChanged` (ADR-015 P1-8 item 12) | P3-9 |
| I | Name conflict: CONFLICT on create or rename tells an owner or admin a private name is taken; repeated tries enumerate names | Accepted residual (ADR-015 P1-8 item 11): owner and admin only, no id or content; per-user rate limit on create and rename | P3-9 |
| I | Count oracle: the 500-channel cap counts private channels, so a refused create reveals how many exist | Owners and admins only, and a count only; accepted residual | (residual) |
| T | Deleted channel restored or edited by moderator of another server | Server-scoped checks | P3-6 |
| E | Any ChannelMember adds any active server member; owner joins any private channel | By design; each grant is an explicit ChannelMember row, audited and announced to channel members | P3-4, P6-3 |
| D | Thousands of channels per server | Size limits on names and lists from contracts | P1-4 (contracts), P3-4 |

### messaging
| | Threat | Mitigation | Task |
|---|---|---|---|
| T | Stored XSS through message content | Render as text only, strict CSP | P4-7, P2-5 |
| T | Edit or delete of another user's message | Author or moderator check on server of the message | P4-1, P3-6 |
| R | Author denies a deleted message | Soft delete keeps who and when; moderator deletes audited | P4-1, P6-3 |
| I | History read past channel access, including own messages after channel-member removal | Cursor queries re-check step 8 each request | P4-1 |
| I | Unread counts, totals, page sizes or `hasMore` cursors reveal hidden channels or messages because filtering ran after paging | `channel.read` filter inside the query, before paging; tests compare responses with and without a hidden private channel | P4-5, P4-11 |
| I | A future search route returns hits from private channels | Rule: any search filters through `channel.read` in the query; P4-11 tests apply to it | P4-11 |
| D | Message spam, oversized bodies | Body size limit, per-user send rate | P4-6 |

### realtime (WebSocket gateway, bus)
| | Threat | Mitigation | Task |
|---|---|---|---|
| S | Cross-site WebSocket hijacking | Session cookie at upgrade plus Origin allow list | P4-3 |
| I | Events keep flowing after access is lost | Re-check on subscribe; drop subscriptions on role change, removal, ban, disable | P4-9 |
| I | Channel-member removal or leave leaves the socket subscribed | Close that channel's subscriptions in the same request; delivery re-checks ChannelMember rows | P4-10 |
| I | Event for server A delivered to members of B | Fan-out filtered by channel permission | P4-3 |
| I | Server-scope fan-out (a second path beside channel subscriptions) broadcasts `channelCreated/Updated/Deleted` of a private channel, or `channelMember*` events, to the whole server | Receiver set computed from ChannelMember rows at delivery; test with a connected non-member owner and admin expecting nothing | P4-10 |
| I | Resume or replay of a private channel after removal; typing or presence (P4-8) leaks activity | Replay re-checks step 8; ephemeral signals use the same receiver filter | P4-4, P4-10 |
| D | Connection or subscription flood | Connections per user, message size, subscriptions, heartbeat, idle close | P4-3, P4-6 |

### files
| | Threat | Mitigation | Task |
|---|---|---|---|
| T | Client picks object key and overwrites others | Server-chosen key scoped by server and channel | P5-2 |
| T | Upload larger or of other type than declared | Size and type in presign policy, verify object after upload | P5-3, P5-6 |
| I | Download link leaks to non-members, or to a removed ChannelMember | Presign after step 8 check, minutes of lifetime, private bucket; covered by the Phase 5 accept line | P5-2, P5-4 |
| E | Uploaded HTML or SVG runs script on our origin | `Content-Disposition: attachment` unless on the inline allow list (ADR-020 item 4); separate S3 origin | P5-6 |
| D | Storage exhaustion | Quotas from config, cleanup of expired uploads | P5-3 |

### admin
| | Threat | Mitigation | Task |
|---|---|---|---|
| E | Server admin calls app admin routes | Separate permission, privilege tests | P6-4 |
| E | Admin of server A acts on B | Server-scoped checks | P6-4 |
| R | Admin denies an action | Audit entry with actor, target, before, after | P6-3 |
| T | CSRF on admin screens | Same CSRF defence as all state changes | P2-3 |

### audit and logs
| | Threat | Mitigation | Task |
|---|---|---|---|
| T | Audit rows edited or deleted to hide action | Append-only: app DB role has insert and select only | P6-7 |
| T | Log injection (CR/LF, forged fields) | Structured JSON logs, values escaped by the logger | P2-5, P2-10 |
| I | Private roster through `audit.listServer`: an admin who is not a ChannelMember reads `channel.create`, `channelMember.add/remove/leave` and `privateChannel.join` rows and learns the channel exists, who is in it and when. ADR-015 item 11 hides only name and topic | Row filter (ADR-015 P1-8 item 13): rows whose target is a private channel go only to owners and that channel's members; `app.audit.list` keeps them all | P6-8 |
| I | Private channel name or topic in `before`/`after` | Writer test: private-channel rows hold the id only | P6-8 |
| I | Message bodies, tokens, personal data in logs | Redaction with tests; request ids instead of identities | P2-10 |
| I | Secrets in repo or image | gitleaks in gate, secrets only from env, fail closed | P0 gate, P7-3 |

### External: web client and OIDC providers
| | Threat | Mitigation | Task |
|---|---|---|---|
| I | Data left on a shared terminal | No browser storage, lint rule, memory-only previews | P2-7, P5-5 |
| I | Secrets in the JS bundle | Only public config served at runtime | P2-7, P7-3 |
| S | Malicious or misconfigured issuer | Only issuers from config; discovery over HTTPS | P2-2 |

## Top 15 threats

Likelihood and impact: H, M, L. Ranked by impact first, then likelihood.

| # | Threat | L | I | Mitigation | Task |
|---|---|---|---|---|---|
| 1 | Cross-server data leak through client-supplied ids (tenancy) | H | H | Deny by default, check against resource's server, cross-server tests | P3-6 |
| 2 | Private channel existence, roster or content leaked to non-members (lists, counts, paging, positions, server-scope events, replay, server audit) | H | H | Step 8 before role cell, query-level filter, receiver set from ChannelMember rows, no raw positions, audit row filter | P3-9, P4-10, P4-11, P6-8 |
| 3 | Session theft or fixation | M | H | Opaque 256-bit id rotated at sign-in, hash stored, HttpOnly, Secure, SameSite, timeouts | P2-3 |
| 4 | CSRF on cookie-authenticated state changes | M | H | Origin check in addition to SameSite; login binding cookie | P2-3 |
| 5 | OIDC token forgery, code injection, replay | M | H | PKCE, state, nonce, issuer, audience, expiry, signature | P2-2 |
| 6 | Access survives its loss: events after role change, removal, ban, disable or channel-member removal; ChannelMember rows surviving membership end | H | M | Drop subscriptions; hook in the same transaction, fail at startup if unwired; rejoin test | P4-9, P4-10, P3-10 |
| 7 | Cross-site WebSocket hijacking or unauthenticated upgrade | M | H | Cookie at upgrade, Origin allow list | P4-3 |
| 8 | Disabled or demoted user keeps a live session | M | H | Revoke sessions on disable; role change re-read on every request and fan-out, memberRoleChanged emitted (ADR-021 item 4) | P6-6 |
| 9 | Privilege escalation: own role, admin of A on B, server to app admin | M | H | Pure permission function, privilege tests | P3-5, P6-4 |
| 10 | Stored XSS through messages or uploaded HTML/SVG | M | H | Text rendering, strict CSP, attachment disposition | P2-5, P5-6 |
| 11 | Admin action without accountable audit trail | M | H | Audit entry for every admin action; append-only table | P6-3, P6-7 |
| 12 | Upload type or size abuse (malware, storage exhaustion) | H | M | Presign policy limits, verify object after upload, quotas | P5-3, P5-6 |
| 13 | Presigned download link shared beyond (channel) members | M | M | Step 8 check first, minutes of lifetime, private bucket | P5-4 |
| 14 | Tokens, cookies, bodies or personal data in logs; log injection | M | M | Structured logs, redaction tests | P2-10 |
| 15 | Invite code guessing or replay | M | M | 128-bit codes, expiry, max uses, rate limit on accept | P3-8 |

Just below the top 15: open redirect after sign-in (L, M; P2-9) and the private-name
CONFLICT oracle (M, L; accepted residual, rate limited in P3-9).

## Residual risks and notes for the architect

- Internal testing only: no end-to-end encryption; the server and S3 operators can read
  content. Acceptable for this phase; a defence deployment needs encryption at rest and
  a classification decision (proposed ADR, not decided here).
- Malware scanning of uploads is not in scope; P5-6 verifies type and size only.
- Ruled (ADR-015 P1-8 item 12): channelView has no position; clients use list order,
  and reorder emits an empty `channelOrderChanged` that makes each receiver refetch.
  Residual: a member learns that some reorder happened, nothing more.
- Ruled (ADR-015 P1-8 item 13): the `audit.listServer` row filter
  (`permissions.md#audit-row-filter`); owners and that channel's members only.
- Accepted per ADR-015 P1-8 item 11: name CONFLICT oracle, ReadState of unreadable
  channels kept. Also accepted here: the 500-channel cap as a count oracle for owners and
  admins, and no audit entry of its own for membership-end deletes.
- A presigned download URL issued before a channel-member removal stays valid for its
  minutes of lifetime.
- P7-6 re-reviewed sign-in, sessions, authorisation, WebSocket and uploads: no HIGH finding.
  Fixed: CSP `form-action` and `script-src`, race in the open-socket cap. Open, recorded in
  `docs/security-exceptions.md` (SE-1 to SE-8): in-memory rate limits multiplied by replicas,
  upload bytes replaceable within the 15-minute PUT window, no byte quota, content type from
  the header only, app-admin rights lag until session end, long session timeouts, and areas
  the review did not reach.
