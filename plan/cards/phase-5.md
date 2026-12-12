# Phase 5 cards: Files

Gate: full. Order: dev store, schema, pure files rules and ports, S3 adapter, upload routes,
attachments on messages with the accept tests, job runner, web. Choices are fixed in
plan/DECISIONS.md#adr-020-phase-5-scope-and-implementation-choices; follow them, do not
re-decide. Server code goes under `apps/server/src/modules/files/`
(docs/architecture.md#3-inside-a-module-and-the-dependency-rule). Pure rules take `now` and
ids as arguments. One request runs in one transaction; a use case loads its facts, calls
`authorize`, writes and records audit in that transaction; object-store deletes run only in
the upload-expiry job. Contracts already exist in packages/contracts/src/files.ts and
messaging.ts; change them only if a card says so. Server tests use real PostgreSQL and, for
the S3 adapter and accept tests, the real dev store (`./scripts/dev.sh up`), reached the way
`apps/server/test/support/db.ts` reaches PostgreSQL. Never print `.env.local` values.
Accept (backlog): a user who loses channel access can no longer obtain a download link
(P5-C6); oversized and disallowed uploads are refused before any bytes are stored (P5-C6).

### [x] P5-C1 Dev object store: SeaweedFS in scripts/dev.sh, private bucket, CORS (P5-1)
Worker: implementer
Files: scripts/dev.sh, scripts/env.sh (only if a variable is needed), .env.local (generated keys, never committed or printed),
apps/server/test/support/s3.ts, plan/REFERENCES-notes.md (new `seaweedfs-s3` entry), docs/README.md (one line on `dev.sh up seaweedfs`)
Depends on: none
Behaviour:
- `./scripts/dev.sh up seaweedfs` starts `chatlab-seaweedfs` from a pinned image on network
  `chatlab`, S3 API on 127.0.0.1:19333 only, data in `$CHATLAB_DATA/volumes/seaweedfs` (`:z`);
  `up` without a service starts it with the others; `down` and `status` include it.
- On first start it generates `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` into `.env.local`
  (mode 0600, via `env_secret`) and configures SeaweedFS to accept only that key.
- It creates bucket `chatlab-dev` if missing, with no public access, and a CORS rule allowing
  PUT, GET and HEAD from the dev web origin only; running `up` twice changes nothing.
- An anonymous GET of an object in the bucket is refused (403).
- The REFERENCES-notes entry records the image tag, licence (Apache-2.0), and whether
  presigned PUT with signed content-length, HEAD and bucket CORS work as ADR-020 item 2 needs.
Tests first:
- support helper: a signed PUT then HEAD against 127.0.0.1:19333 returns the stored size and type
- support helper: an unsigned GET of that object is refused
- (shell) `dev.sh status` lists chatlab-seaweedfs; a second `dev.sh up` exits 0 and keeps the bucket
Reference: plan/DECISIONS.md#adr-007-development-environment, #adr-012-storage-application-and-data-on-the-1tb-drive, #adr-020-phase-5-scope-and-implementation-choices (item 1),
plan/REFERENCES.md (MinIO note), CLAUDE.md hard rules 1-2
Out of scope: the server adapter (P5-C4), production S3 settings (Phase 7 chart).
- [ ] done

### [x] P5-C2 Upload schema (P5-3 table)
Worker: data-workflow-designer
Files: apps/server/src/modules/files/adapters/schema.ts, apps/server/src/modules/files/index.ts (schema export only),
apps/server/drizzle/ (one generated migration), apps/server/test/db/schema-shape.test.ts,
apps/server/test/db/files-constraints.test.ts, apps/server/test/support/db.ts (truncate list),
packages/tooling/src/eslint-config.mjs (add `files` to the module list)
Depends on: none
Behaviour:
- Drizzle table `upload` matches docs/data-model-servers.md#upload-upload-module-files
  (columns, FKs with ON DELETE CASCADE for server and channel, unique object_key, three indexes).
- `(state = 'attached') = (message_id IS NOT NULL)` holds; state outside the four values,
  `size_bytes <= 0` and a filename of 0 or 256 characters are refused.
- Deleting a channel removes its upload rows; deleting a message row is refused while an
  upload still points at it (no cascade from message).
Tests first:
- schema shape lists `upload` with the documented columns and indexes
- an attached row without message_id and an uploaded row with one are refused
- unknown state, zero size, empty and 256-character filename, duplicate object_key are refused
- channel delete cascades to upload rows
Reference: docs/data-model-servers.md#upload-upload-module-files, docs/workflows.md#upload-module-files,
docs/data-model.md#migrations, .claude/skills/data-workflow-design
Out of scope: use cases, the job, any change to `message`.
- [ ] done

### [x] P5-C3 Files domain: upload rules, ObjectStore port, configuration (P5-3, P5-6 rules)
Worker: implementer
Files: apps/server/src/modules/files/domain/{upload,disposition,ports}.ts, apps/server/src/config.ts,
apps/server/test/modules/files/{upload,disposition}.test.ts, apps/server/test/config.test.ts
Depends on: P5-C2
Behaviour:
- `checkUploadRequest(request, limits, pendingCount)` answers ok, `PAYLOAD_TOO_LARGE` (size
  over max), `UNSUPPORTED_MEDIA_TYPE` (type not in the allow list, or with parameters) or
  `RATE_LIMITED` (20 or more 'requested'); types compare lowercase.
- `objectKeyFor(serverId, channelId, uploadId)` returns `servers/{s}/channels/{c}/{u}`; the
  filename never appears in a key.
- `verifyStoredObject(upload, head)` answers uploaded or rejected when the object is missing
  or its size or type differs from the declared ones.
- `expiryActions(now, rows)` selects: requested older than 1 h, uploaded older than 24 h
  (to expire), expired with `object_deleted_at` NULL (delete object), and
  `object_deleted_at` older than 7 days (delete row).
- `contentDisposition(filename, contentType, inlineTypes)` returns `inline` only for inline
  types, else `attachment`, with an ASCII `filename=` (quotes, backslash, control characters
  and CR/LF removed) and an RFC 5987 `filename*=UTF-8''...`.
- `ObjectStore` port: `presignPut(key, type, size, ttl)`, `presignGet(key, type, disposition, ttl)`,
  `head(key)`, `delete(key)`. Config adds the S3 and UPLOAD_* variables of ADR-020 items 2, 4, 5;
  an inline type outside the allow list or on the forbidden list fails config load.
Tests first:
- request checks table: at max, max+1, disallowed type, `text/plain; charset=utf-8`, upper-case type, 20 pending
- verification table: missing object, size off by one, other type, exact match
- expiry selection table at the 1 h, 24 h and 7 day boundaries
- disposition: inline image, attachment PDF, filename with quote, CR/LF and non-ASCII
- config refuses `image/svg+xml` or `text/html` as inline and an inline type not allowed
Reference: docs/workflows.md#upload-module-files, docs/threat-model.md (STRIDE rows for S3, P5-6),
plan/DECISIONS.md#adr-020-phase-5-scope-and-implementation-choices (items 2-6), .claude/skills/secure-defaults
Out of scope: S3 calls (P5-C4), routes (P5-C5).
- [ ] done

### [x] P5-C4 S3 ObjectStore adapter and in-memory fake (P5-2)
Worker: implementer
Files: apps/server/src/modules/files/adapters/{s3-object-store,memory-object-store}.ts, apps/server/package.json
(@aws-sdk/client-s3, @aws-sdk/s3-request-presigner), apps/server/test/modules/files/{s3-object-store,memory-object-store}.test.ts
Depends on: P5-C1, P5-C3
Behaviour:
- Licence and maintenance of both packages are checked before adding (CLAUDE.md rule 6).
- `presignPut` returns a URL for `S3_PUBLIC_ENDPOINT` (default `S3_ENDPOINT`) that signs
  content-type and content-length, valid 15 min, plus the `putHeaders` the browser must send.
- A PUT with the signed headers stores the object; a PUT with a larger body or another type
  is refused by the store and leaves no object.
- `presignGet` URL lives 5 min and makes the store answer with the given content type and
  disposition; `head` returns size and type or `null` when missing; `delete` of a missing
  key succeeds.
- The in-memory fake passes the same contract suite (except signature checks) for use-case tests.
- No URL, key or credential is logged.
Tests first:
- presigned PUT with the declared size stores; one byte more is refused and HEAD finds nothing
- presigned PUT with another Content-Type is refused
- presigned GET returns the body with Content-Disposition attachment and the stored type
- head of a missing key is null; delete of a missing key resolves
- shared contract suite runs against the fake and the real store
Reference: plan/REFERENCES-notes.md#aws-s3-presigned-urls, #seaweedfs-s3 (from P5-C1),
plan/DECISIONS.md#adr-020-phase-5-scope-and-implementation-choices (item 2)
Out of scope: rows and permissions (P5-C5).
- [ ] done

### [x] P5-C5 Upload routes: create, complete, download link, CSP (P5-2, P5-3, P5-4 link, P5-6)
Worker: implementer
Files: apps/server/src/modules/files/domain/use-cases/{create,complete,download}.ts, .../adapters/upload-repo.ts,
.../http/uploads.ts, apps/server/src/modules/files/index.ts, apps/server/src/main.ts, apps/server/src/http/security-headers.ts,
apps/server/test/modules/files/{create,complete,download}.test.ts, apps/server/test/http/route-actions.test.ts
Depends on: P5-C3, P5-C4
Behaviour:
- Routes and permissions as docs/api.md#files: POST `/api/channels/:channelId/uploads`
  `upload.create`, POST `/api/uploads/:uploadId/complete` `upload.complete` (uploader only,
  else `FORBIDDEN`), GET `/api/uploads/:uploadId/download` `upload.read`.
- create refuses before any presign (`PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`,
  `RATE_LIMITED`); otherwise inserts a 'requested' row with the server-chosen key, answers
  201 with `putUrl`, `putHeaders`, `expiresAt`, and audits `upload.create` (id, key).
- complete HEADs the object: match moves to 'uploaded' and returns attachmentView; mismatch
  or missing moves to 'expired' and answers `UPLOAD_REJECTED`; repeat on 'uploaded' returns
  the view; on 'attached' or 'expired' `UPLOAD_REJECTED`.
- download needs state 'attached' (else `UPLOAD_NOT_READY`) and step 8 at the moment of
  asking; a hidden private channel answers `NOT_FOUND` exactly like a random id; each link
  is audited `upload.read` (id, key). No response carries an object key.
- CSP adds `img-src 'self' blob:` and `connect-src 'self'` plus the S3 public origin.
Tests first:
- create over the size limit or with a disallowed type answers 413 / 415 and no row, no presign
- the 21st pending create answers RATE_LIMITED; a non-member gets NOT_FOUND
- complete with matching object moves to uploaded; with a size mismatch to expired and UPLOAD_REJECTED
- complete by another member is FORBIDDEN
- download of an uploaded (unattached) upload is UPLOAD_NOT_READY; a hidden private channel answers like a random id
- every route carries its action id (route registry test); CSP header names the S3 origin
Reference: docs/api.md#files, docs/workflows.md#upload-module-files, docs/permissions.md (upload.* rows, `uploader`),
docs/threat-model.md (S3 rows), .claude/skills/secure-defaults
Out of scope: attaching to messages (P5-C6), the expiry job (P5-C7).
- [ ] done

### [x] P5-C6 Attachments on messages and the phase accept tests (P5-4, accept)
Worker: implementer
Files: apps/server/src/modules/messaging/domain/{ports,message}.ts, .../use-cases/{send,delete,history,timeline-event}.ts,
.../adapters/{message-repo,timeline-reader}.ts, apps/server/src/modules/files/adapters/attachment-store.ts,
apps/server/src/modules/files/index.ts, apps/server/src/main.ts, apps/server/test/modules/messaging/attachments.test.ts,
apps/server/test/phase5/{download-access-loss,refused-before-bytes}.test.ts
Depends on: P5-C5
Behaviour:
- messaging declares an `AttachmentStore` port (attach, expireForMessage, viewsForMessages);
  files implements it; wiring in `main.ts`. ADR-019 item 6 (`UPLOAD_NOT_READY` stub) is replaced.
- send with 1..10 `attachmentIds` locks the rows and moves each to 'attached' with the new
  message id in the send transaction; any id missing, not 'uploaded', of another channel or
  another uploader answers `UPLOAD_NOT_READY` and changes nothing; a message with
  attachments and no body is accepted.
- Two concurrent sends naming the same upload: exactly one succeeds.
- A repeated `clientKey` with the same body and attachment set returns the stored message
  (200); a different set answers `IDEMPOTENCY_CONFLICT`.
- History, timeline replay and messageCreated carry `attachments` (attachmentView, upload
  order per ADR-020 item 3); tombstones carry none. Delete moves the uploads to 'expired'
  and clears message_id in the delete transaction.
- Accept: after member removal, ban, leave, or ChannelMember removal of a private channel,
  the user's download request answers `NOT_FOUND`, including for their own upload.
- Accept: an oversized or disallowed create stores no object (store listing unchanged), and
  a presigned PUT with more bytes than declared leaves no object.
Tests first:
- send with two uploaded ids attaches both and the view lists them in order
- foreign-channel, foreign-uploader, requested and already-attached ids each answer UPLOAD_NOT_READY with no change
- two concurrent sends with one upload: one 201, one UPLOAD_NOT_READY
- repeat clientKey with another attachment set is IDEMPOTENCY_CONFLICT
- delete expires the message's uploads; history shows the tombstone without attachments
- (accept) download link refused after each kind of access loss (table test)
- (accept) refused uploads leave the bucket unchanged
Reference: docs/workflows.md#message-module-messaging, #upload-module-files, docs/events.md#idempotency,
docs/permissions.md (step 8), plan/DECISIONS.md#adr-020-phase-5-scope-and-implementation-choices (items 3, 6)
Out of scope: object deletion (P5-C7), web (P5-C8).
- [ ] done

### [x] P5-C7 Job runner with upload-expiry, event-prune and session-cleanup (P5-3 cleanup)
Worker: implementer
Files: apps/server/src/jobs/{runner,index}.ts, apps/server/src/modules/files/domain/use-cases/expire-uploads.ts,
apps/server/src/modules/messaging/domain/use-cases/prune-events.ts, apps/server/src/modules/identity/domain/use-cases/ (session cleanup),
matching adapters, apps/server/src/main.ts, apps/server/src/config.ts, apps/server/test/jobs/*.test.ts, matching module tests
Depends on: P5-C6
Behaviour:
- The runner starts each registered job on its interval (docs/workflows.md#periodic-jobs),
  runs it inside `pg_try_advisory_xact_lock` keyed by job name, skips the run when another
  replica holds the lock, logs a failure without stopping later runs, and stops on app close.
- upload-expiry applies `expiryActions`: expires stale rows, deletes objects of expired rows
  (at most 500 per run) after the row update commits and sets `object_deleted_at` only when
  the delete succeeds, and hard-deletes rows 7 days after that. A failed delete is retried
  on the next run.
- event-prune deletes channel_event rows older than 72 h (config); resume past them answers
  `resyncRequired` as before.
- session-cleanup follows its row in docs/workflows.md#periodic-jobs.
Tests first:
- two runners on one database: a job runs once per interval, not twice (real PostgreSQL)
- a throwing job is logged and runs again on the next tick (fake timers); close stops all timers
- requested 61 min old and uploaded 25 h old are expired and their objects deleted; younger rows stay
- a store delete failure leaves object_deleted_at NULL and the next run deletes it
- rows with object_deleted_at 8 days old are removed, 6 days old stay
- events older than 72 h are pruned; a later resume from before them gets resyncRequired
- timed-out sessions become expired and ended rows over 1 h old are deleted
Reference: docs/architecture.md#6-background-work, docs/workflows.md#periodic-jobs,
plan/DECISIONS.md#adr-019-phase-4-scope-and-implementation-choices (item 8), #adr-020-phase-5-scope-and-implementation-choices (item 7)
Out of scope: invite-expiry, purge, audit-prune jobs.
- [ ] done

### [x] P5-C8 Web: attach from composer, progress, attachment row, in-memory image preview (P5-5)
Worker: frontend-designer
Files: apps/web/src/screens/timeline/{use-uploads.ts,AttachmentChips.tsx,AttachmentRow.tsx,ImagePreview.tsx},
apps/web/src/screens/timeline/{TimelineScreen.tsx,strings.ts}, apps/web/src/api.ts, matching tests
Depends on: P5-C6
Behaviour:
- "Attach files" opens the native picker; each file runs create, PUT to `putUrl` with
  `putHeaders` (XMLHttpRequest for progress), then complete; an empty `File.type` is sent as
  `application/octet-stream`.
- Chips show filename, size and a `role="progressbar"` with aria-valuenow; errors show the
  strings of docs/screens.md#4-composer-with-attach for `PAYLOAD_TOO_LARGE`,
  `UNSUPPORTED_MEDIA_TYPE` and `UPLOAD_REJECTED` with Retry and Remove.
- Send is disabled while any chip uploads, enabled with only ready attachments and no body;
  send passes the ready upload ids and clears the chips on success.
- Attachment rows render filename and size as a button that asks for a download link at
  click time and opens it; a refused link shows the cannot-see state text.
- Images of the four inline types get a preview fetched with `cache: 'no-store'` into a
  Blob URL, revoked on unmount; nothing goes to any browser storage (storage lint stays clean).
Tests first:
- picking a file calls create, PUT and complete in order and the chip reaches 100%
- a 413 from create shows the too-large message and offers Remove
- Send is disabled while uploading and enabled with one ready attachment and empty body
- attachment row asks for the link on click, not on render
- image preview creates an object URL and revokes it on unmount; a PDF gets no preview
Reference: docs/screens.md#3-timeline-sschannelid, docs/screens.md#4-composer-with-attach, .claude/skills/ui-system,
plan/DECISIONS.md#adr-006-web-client-keeps-nothing, #adr-020-phase-5-scope-and-implementation-choices (item 8)
Out of scope: drag-and-drop and paste upload, server changes, any browser storage.
- [ ] done
