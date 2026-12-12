# Chatlab threat model

Scope: the single Chatlab server (ADR-003 modules), the web client and the OIDC
providers (Keycloak, Authentik). Context: defence organisation, internal users, no data
kept on clients (ADR-006). Method: STRIDE per module, then the top 15 threats ranked.
Checklist source: `.claude/skills/secure-defaults`. Task ids refer to `plan/BACKLOG.md`.

## Actors and trust boundaries

| Actor | Trust | Boundary crossed |
|---|---|---|
| Signed-in member | Partly trusted; may be malicious or compromised | Browser to server (HTTPS, cookie) |
| Server admin | Trusted only inside their own server | Admin routes |
| App admin | Trusted app-wide; actions must be audited | App admin routes |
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
| S | Session fixation or stolen session cookie | New opaque 128-bit id at sign-in, HttpOnly, Secure, SameSite=Lax, timeouts | P2-3 |
| T | CSRF on cookie-authenticated routes | CSRF token or Origin check on every state change, plus SameSite | P2-3 |
| R | User denies signing in | Sign-in, sign-out and failures audited with source address | P2-6 |
| I | Open redirect after sign-in leaks code or phishes | Exact redirect URI from config; return path must be relative | P2-9 |
| I | IdP tokens or cookies written to logs | Tokens stay server-side; log redaction tests | P2-10 |
| D | Sign-in flood | Rate limit on auth routes | P2-5 |
| E | Disabled user keeps a live session | Revoke sessions on disable and role change | P6-6 |

### servers (tenancy, membership, invites, roles)
| | Threat | Mitigation | Task |
|---|---|---|---|
| S | Guessed or replayed invite code | 128-bit random codes, expiry, max uses, rate limit on accept | P3-3, P3-8 |
| T | Member edits another server by changing ids | Check against the resource's server, not client ids | P3-6 |
| I | Cross-server data leak (tenancy) | Deny by default, cross-server tests, same 404 for not found and not allowed | P3-6 |
| E | User raises own role; last owner removed | Pure permission function, table tests, privilege tests | P3-5, P6-4 |

### channels
| | Threat | Mitigation | Task |
|---|---|---|---|
| I | Private channel listed or read by non-members | Permission per channel in the pure resolver | P3-5, P3-6 |
| T | Deleted channel restored or edited by moderator of another server | Server-scoped checks | P3-6 |
| D | Thousands of channels per server | Size limits on names and lists from contracts | P1-4 (contracts), P3-4 |

### messaging
| | Threat | Mitigation | Task |
|---|---|---|---|
| T | Stored XSS through message content | Render as text only, strict CSP | P4-7, P2-5 |
| T | Edit or delete of another user's message | Author or moderator check on server of the message | P4-1, P3-6 |
| R | Author denies a deleted message | Soft delete keeps who and when; moderator deletes audited | P4-1, P6-3 |
| I | History read past channel access | Cursor queries re-check access each request | P4-1 |
| D | Message spam, oversized bodies | Body size limit, per-user send rate | P4-6 |

### realtime (WebSocket gateway, bus)
| | Threat | Mitigation | Task |
|---|---|---|---|
| S | Cross-site WebSocket hijacking | Session cookie at upgrade plus Origin allow list | P4-3 |
| I | Events keep flowing after access is lost | Re-check on subscribe; drop subscriptions on role change, removal, ban, disable | P4-9 |
| I | Event for server A delivered to members of B | Fan-out filtered by channel permission | P4-3 |
| D | Connection or subscription flood | Connections per user, message size, subscriptions, heartbeat, idle close | P4-3, P4-6 |

### files
| | Threat | Mitigation | Task |
|---|---|---|---|
| T | Client picks object key and overwrites others | Server-chosen key scoped by server and channel | P5-2 |
| T | Upload larger or of other type than declared | Size and type in presign policy, verify object after upload | P5-3, P5-6 |
| I | Download link leaks to non-members | Presign after permission check, minutes of lifetime, private bucket | P5-2, P5-4 |
| E | Uploaded HTML or SVG runs script on our origin | `Content-Disposition: attachment` unless on inline allow list; separate S3 origin | P5-6 |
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
| 2 | Session theft or fixation | M | H | Opaque 128-bit id rotated at sign-in, HttpOnly, Secure, SameSite, timeouts | P2-3 |
| 3 | CSRF on cookie-authenticated state changes | M | H | CSRF token or Origin check in addition to SameSite | P2-3 |
| 4 | OIDC token forgery, code injection, replay | M | H | PKCE, state, nonce, issuer, audience, expiry, signature | P2-2 |
| 5 | Cross-site WebSocket hijacking or unauthenticated upgrade | M | H | Cookie at upgrade, Origin allow list | P4-3 |
| 6 | Events still delivered after access is lost | H | M | Drop subscriptions on role change, removal, ban, disable | P4-9 |
| 7 | Disabled or demoted user keeps a live session | M | H | Revoke sessions on disable and role change | P6-6 |
| 8 | Privilege escalation: own role, admin of A on B, server to app admin | M | H | Pure permission function, privilege tests | P3-5, P6-4 |
| 9 | Stored XSS through messages or uploaded HTML/SVG | M | H | Text rendering, strict CSP, attachment disposition | P2-5, P5-6 |
| 10 | Upload type or size abuse (malware, storage exhaustion) | H | M | Presign policy limits, verify object after upload, quotas | P5-3, P5-6 |
| 11 | Presigned download link shared beyond members | M | M | Permission check first, minutes of lifetime, private bucket | P5-4 |
| 12 | Admin action without accountable audit trail | M | H | Audit entry for every admin action; append-only table | P6-3, P6-7 |
| 13 | Tokens, cookies, bodies or personal data in logs; log injection | M | M | Structured logs, redaction tests | P2-10 |
| 14 | Invite code guessing or replay | M | M | 128-bit codes, expiry, max uses, rate limit on accept | P3-8 |
| 15 | Open redirect after sign-in | L | M | Exact redirect URI, relative return path only | P2-9 |

## Residual risks and notes for the architect

- Internal testing only: no end-to-end encryption; the server and S3 operators can read
  content. Acceptable for this phase; a defence deployment needs encryption at rest and
  a classification decision (proposed ADR, not decided here).
- Malware scanning of uploads is not in scope; P5-6 verifies type and size only.
- P7-6 re-reviews sign-in, sessions, authorisation, WebSocket and uploads against this file.
