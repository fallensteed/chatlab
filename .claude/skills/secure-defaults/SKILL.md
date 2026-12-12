---
name: secure-defaults
description: Security checklist for Chatlab code that touches sign-in, sessions, authorisation, WebSocket, uploads, admin actions or logging. Use when writing or reviewing such code.
---

# Secure defaults

## Sign-in (OIDC)
- Authorization Code with PKCE. Verify state, nonce, issuer, audience, expiry and signature.
- Redirect URIs come from config, exact match. No open redirects after sign-in.
- Tokens from the identity provider stay on the server and are never logged.

## Sessions
- Opaque random id (at least 128 bits) in a cookie: HttpOnly, Secure, SameSite=Lax, path `/`.
- New id at sign-in. Idle and absolute timeouts. Server-side revoke on sign-out, user
  disable and role change.
- State-changing requests need a CSRF defence in addition to SameSite.

## Authorisation
- Deny by default. Every route and every realtime subscription declares the permission it
  needs; a test fails if one does not.
- Check against the resource's server, never against ids supplied by the client alone.
- Re-check on each request and on WebSocket subscribe; drop subscriptions when access is lost.
- No user can raise their own role. The last owner of a server cannot be removed.
- Return the same response for "not found" and "not allowed" where existence is sensitive.

## Input and output
- Validate every input with the contract schema at the edge; reject unknown fields.
- Parameterised queries only. Size limits on bodies, messages, names and lists.
- Message content is rendered as text. If formatting is added later it goes through an
  allow-list sanitiser.
- Security headers on every response, including a strict content security policy.

## WebSocket
- Authenticate at upgrade with the session cookie and check the Origin header.
- Limits: connections per user, message size, send rate, subscription count. Heartbeat and
  idle close.

## Files
- Presign only after a permission check; lifetime of minutes; key chosen by the server.
- Enforce size and content type before upload and verify after. Serve downloads with
  `Content-Disposition: attachment` unless the type is on the inline allow list.
- Buckets are private.

## Audit and logs
- Audit: who, what, target, before and after, when, from where, for sign-in events and
  every admin action. Append-only.
- Logs carry request ids and never contain message bodies, tokens, cookies or personal data.

## Clients
- Web keeps nothing in browser storage (ADR-006). No secrets in the bundle.

## Dependencies and config
- Secrets only from environment or mounted files. Fail closed on missing config.
- Rate limit sign-in, invite acceptance and other guessable endpoints.
