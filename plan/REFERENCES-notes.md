# Reference notes

Topic tags: permissions, realtime, resume, uploads, oidc, ui. Anchors are the `#source-slug` headings.

## zulip-events-system
### Realtime and resume: Zulip events system
URL: https://zulip.readthedocs.io/en/latest/subsystems/events-system.html | Licence: Apache-2.0 per plan/REFERENCES.md (not stated on page) | Read on: 2026-12-12
Tags: realtime, resume
What they do: The client keeps a queue_id and last_event_id and polls the events endpoint with them. The server deletes only events at or below last_event_id, so unacknowledged events are redelivered.
Why: Clients must recover from disconnects without losing or duplicating events.
We adopt: Queue id plus last acknowledged event id as the resume token; redelivery until acknowledged.
We reject: Queue garbage collection after about 10 minutes idle, which forces a full state reload. Our resume window needs its own decision.

## zulip-architecture-overview
### Server architecture: Zulip architecture overview
URL: https://zulip.readthedocs.io/en/latest/overview/architecture-overview.html | Licence: Apache-2.0 per plan/REFERENCES.md (not stated on page) | Read on: 2026-12-12
Tags: realtime
What they do: Django handles ordinary requests. Tornado holds long-lived connections and delivers events. nginx routes event traffic to Tornado. Expensive work goes to RabbitMQ-backed workers.
Why: One slow call would stall delivery to thousands of open connections.
We adopt: Keep connection holding separate from request handling, and move slow work to a background worker.
We reject: The Django plus Tornado plus RabbitMQ stack. We run one modular monolith (ADR-003).

## discord-permissions
### Permissions: Discord developer documentation, Permissions topic
URL: https://docs.discord.com/developers/topics/permissions (redirected from discord.com/developers/docs/topics/permissions) | Licence: public docs, ideas only | Read on: 2026-12-12
Tags: permissions
What they do: Base permissions come from the @everyone role plus the member's roles. Channel overwrites apply in order: @everyone, then roles, then the member. Administrator grants everything and skips overwrites.
Why: Per-channel overrides need a fixed, predictable resolution order.
We adopt: The fixed resolution order idea for later per-channel overrides. Start with fixed roles, as the planning list says.
We reject: Per-channel overwrites in Phase 1. Also rejected: the admin bypass, which we would only consider with an audit trail.
Note: the page says allows override denies within each step. Check this before relying on it.

## matrix-power-levels
### Permissions (contrast): Matrix client-server spec, power levels
URL: https://spec.matrix.org/latest/client-server-api/ | Licence: Apache-2.0 spec (ideas only here) | Read on: 2026-12-12
Tags: permissions
What they do: Not confirmed. The fetched page was truncated before the Rooms section, and the second fetch budget was used.
Why: Numeric per-room levels are the contrast case for our fixed roles.
We adopt: Nothing yet.
We reject: Numeric levels per room, as planned in ADR-001 and the planning list. Not verified against the spec text here.

## rfc-8252
### OIDC for native apps: RFC 8252
URL: https://www.rfc-editor.org/rfc/rfc8252 | Licence: IETF | Read on: 2026-12-12
Tags: oidc
What they do: Native apps must use an external user agent (section 5). The browser is recommended (section 6). Redirects may use loopback IP (section 7.3), a private-use scheme (section 7.1), or a claimed https URI (section 7.2). PKCE is required for public clients (sections 6 and 8.1).
Why: Native clients cannot keep secrets and must not use embedded web views.
We adopt: System browser sign-in, PKCE, and loopback or claimed https redirects (for Phase 8).
We reject: Embedded web views for sign-in.

## aws-s3-presigned-urls
### Uploads: AWS S3 presigned URL docs
URL: https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html | Licence: vendor docs | Read on: 2026-12-12
Tags: uploads
What they do: A presigned URL is a bearer token for one operation (GET or PUT) and expires at a set time. Its validity is capped by the signing credential's lifetime. The docs say the issuing server should record who requested it before returning it.
Why: Lets clients upload or download without server credentials, while the server keeps authorisation.
We adopt: Check permission before presigning, use a short expiry, and record each issuance with the application user and object key. Use a single-operation, object-scoped URL.
We reject: Long-lived presigned URLs and reusing one signing session for many issuances, which makes the audit trail ambiguous.

## wai-aria-feed
### UI: W3C WAI-ARIA Authoring Practices, feed pattern
URL: https://www.w3.org/WAI/ARIA/apg/patterns/feed/ | Licence: W3C document licence | Read on: 2026-12-12
Tags: ui
What they do: Page Down and Page Up move focus between articles. Control+Home and Control+End move focus outside the feed. Scripts load or remove articles around the focused one. aria-busy is set during multi-step updates.
Why: Keyboard and screen reader users need predictable movement in long, lazily loaded lists.
We adopt: Keyboard paging for the timeline, and aria-busy during loading.
We reject: Nothing.

## keycloak-oidc-clients
### OIDC sign-in: Keycloak server admin docs, OIDC clients
URL: https://www.keycloak.org/docs/latest/server_admin/index.html#_oidc_clients | Licence: Apache-2.0 docs (not stated on page) | Read on: 2026-12-12
Tags: oidc
What they do: Not confirmed. The fetched page was truncated before the OIDC clients section. The table of contents lists role mappings and protocol mappers.
Why: Needed for redirect URIs, PKCE, and mapping admin roles from claims.
We adopt: Nothing confirmed yet. docs/sso.md Keycloak steps (S256 attribute, group membership mapper) are from general knowledge, unverified.
We reject: Nothing confirmed yet. Re-fetch the section by its own page before using it.

## authentik-oauth2-provider
### OIDC sign-in: Authentik OAuth2/OpenID provider
URL: https://docs.goauthentik.io/ | Licence: MIT docs | Read on: not fetched (P2-C8 had no fetch budget)
Tags: oidc
What they do: Unverified. docs/sso.md Authentik steps come from general knowledge (confidential client, strict redirect URI, groups scope mapping).
We adopt: Nothing confirmed yet. Verify the Authentik steps against its docs before relying on them.

## Not studied in Phase 1 (budget: 8 sources)
Deferred, no entry yet; licences as listed in `REFERENCES.md`. Study when the phase needs them:
- Matrix sync section (Apache-2.0 spec), Stoat (AGPL-3.0, ideas only): Phase 3/4.
- OWASP ASVS and cheat sheets (CC BY-SA, ideas only): Phase 2 and 7.
- Element Web (AGPL-3.0, ideas only), Zulip web (Apache-2.0): Phase 4.
- Mattermost mobile (Apache-2.0), OWASP MASVS (CC BY-SA): Phase 8.
- Mattermost/Zulip admin docs: Phase 6. DoD/K8s hardening: Phase 7.
- SonarQube docs: used in Phase 0. Zulip testing docs: Phase 4.
Open: Matrix power levels and Keycloak OIDC pages were truncated; their entries are marked "not confirmed".

## postgresql-notify
### NOTIFY payload cap
URL: https://www.postgresql.org/docs/current/sql-notify.html | Licence: PostgreSQL licence docs, ideas only | Read on: 2026-12-12
- Default payload must be shorter than 8000 bytes; the docs advise sending the key of a row instead of data. A bus ref stays under 500 bytes (tested in `notification.test.ts`).
- `pg_notify` inside a transaction delivers only on commit.

## seaweedfs-s3
### Dev object store
URL: https://github.com/seaweedfs/seaweedfs | Licence: Apache-2.0 | Read on: 2026-12-12 (P5-C1)
- Image `docker.io/chrislusf/seaweedfs:4.57`, run as `server -s3 -s3.config=s3.json`; S3 API on container port 8333, mapped to 127.0.0.1:19333.
- The image entrypoint drops to uid 1000, so dev.sh runs it with `--userns=keep-id:uid=1000,gid=1000 --user 1000:1000` to write the host-owned volume.
- The identity file lists only the generated dev key (`.env.local`); an unsigned GET is refused with 403.
- Verified: header-signed PUT/HEAD return the stored size and type; presigned PUT (query form) with `content-length` and `content-type` signed stores on exact match and answers 403 for one byte more or another type; bucket CORS via `PutBucketCors` allows PUT, GET, HEAD from the dev web origin and refuses other origins. All three ADR-020 item 2 needs work.
- No `weed shell` command sets CORS; dev.sh calls the S3 API with `curl --aws-sigv4`. `-s3.allowedOrigins` is global and not used.
