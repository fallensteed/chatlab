# Operating Chatlab

For the people who install and run the server. Decisions behind this page: ADR-022 (deployment),
ADR-021 (database roles), ADR-007 (ports).

## Environment variables
Read once at start-up by `apps/server/src/config.ts`. A missing or invalid value stops the start
with a message that names the variable, never its value.

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | required | PostgreSQL URL of the least-privilege `chatlab_app` role; serves requests and jobs |
| `DATABASE_MIGRATION_URL` | none | URL of the owner role; used only to migrate. Required when `MIGRATE_ON_START` is true |
| `MIGRATE_ON_START` | `true` | Apply pending migrations at start. Set `false` when a separate Job migrates |
| `OIDC_ISSUER` | required | Issuer URL of Keycloak or Authentik |
| `OIDC_CLIENT_ID` | required | OIDC client id |
| `OIDC_CLIENT_SECRET` | none | OIDC client secret, for a confidential client |
| `PUBLIC_ORIGIN` | required | Origin browsers use, for example `https://chat.example.org`; also the cookie and redirect base |
| `HOST` | `127.0.0.1` | Address to listen on; use `0.0.0.0` in a container |
| `PORT` | `13000` | Port to listen on |
| `WEB_ROOT` | none | Directory of built web assets; unset serves the API only |
| `TRUST_PROXY` | `false` | Trust `X-Forwarded-*` headers; set `true` only behind your own proxy |
| `AUTH_RATE_LIMIT_PER_MINUTE` | `20` | Sign-in requests per client per minute |
| `INVITE_ACCEPT_RATE_LIMIT_PER_MINUTE` | `10` | Invite accepts per minute |
| `CHANNEL_WRITE_RATE_LIMIT_PER_MINUTE` | `20` | Channel create, rename and reorder per minute |
| `MESSAGE_SEND_RATE_LIMIT_PER_MINUTE` | `60` | Messages sent per user per minute |
| `REALTIME_MAX_REPLAY` | `1000` | Most events replayed to a reconnecting socket |
| `REALTIME_OPEN_SOCKETS_PER_USER` | `10` | Open WebSockets per user |
| `REALTIME_UPGRADES_PER_MINUTE` | `30` | WebSocket upgrades per client per minute |
| `REALTIME_FRAMES_PER_MINUTE` | `120` | Frames a socket may send per minute |
| `REALTIME_MAX_SUBSCRIPTIONS` | `1000` | Channel subscriptions per socket |
| `UPLOAD_MAX_BYTES` | `26214400` | Largest upload in bytes (25 MiB) |
| `UPLOAD_ALLOWED_TYPES` | images, `application/pdf`, `text/plain`, `application/zip` | Comma list of accepted media types |
| `UPLOAD_INLINE_TYPES` | `image/png,image/jpeg,image/gif,image/webp` | Types shown inline; must be allowed, never HTML, SVG, XML or script |
| `UPLOAD_MAX_PENDING_PER_USER` | `20` | Uploads a user may have waiting to be completed |
| `UPLOAD_CREATE_RATE_LIMIT_PER_MINUTE` | `30` | Upload starts per user per minute |
| `EVENT_RETENTION_HOURS` | `72` | How long channel events stay replayable |
| `S3_ENDPOINT` | none | S3 API URL; setting it turns file features on and makes the three keys below required |
| `S3_PUBLIC_ENDPOINT` | `S3_ENDPOINT` | S3 origin the browser reaches, when it differs from the server's |
| `S3_REGION` | `us-east-1` | S3 region |
| `S3_BUCKET` | none | Bucket name |
| `S3_ACCESS_KEY_ID` | none | S3 access key |
| `S3_SECRET_ACCESS_KEY` | none | S3 secret key |
| `APP_ADMIN_SUBJECTS` | empty | Comma list of OIDC subjects who are app-wide admins |
| `APP_ADMIN_CLAIM` | none | Token claim that marks an app admin |
| `APP_ADMIN_CLAIM_VALUE` | none | Value the claim must hold |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |

Keep secrets (database URLs, `OIDC_CLIENT_SECRET`, S3 keys) in a secret store or `.env.local`
(mode 0600); never in the chart values or the image.

## Database roles: create `chatlab_app` first
The owner role migrates; `chatlab_app` serves traffic (`data-model.md#database-roles`). The grant
migration fails if `chatlab_app` does not exist, so create it once, before the first install, as a
PostgreSQL superuser:

    CREATE ROLE chatlab_app LOGIN PASSWORD '<password>';

Use that password in `DATABASE_URL`. `./scripts/dev.sh up` does this for the dev database.

## Migrations
- Default: the server applies pending migrations at start (`MIGRATE_ON_START=true`) using
  `DATABASE_MIGRATION_URL`, then closes that connection.
- Several replicas: set `MIGRATE_ON_START=false` on the Deployment and run migrations as a Job. The
  chart's migration Job does this before each install or upgrade; only it holds the owner URL.
- By hand: `pnpm --filter @chatlab/server migrate` (the built `dist/migrate.mjs`). It exits 0 when
  done and non-zero with one line on stderr when the database refuses.
- Runs are serialised by a PostgreSQL advisory lock, so two concurrent runs never clash.

## Backup and restore
State lives in two places: PostgreSQL and the S3 bucket. Back up both at about the same time.
- PostgreSQL: `pg_dump --format=custom --file chatlab.dump "$DATABASE_MIGRATION_URL"` (the owner
  sees every object). Restore into an empty database with `pg_restore --dbname <url> chatlab.dump`,
  then create `chatlab_app` if it is missing and start the server so migrations bring the grants up.
- Bucket: copy it with your S3 tool, for example `aws s3 sync s3://<bucket> <backup-location>` with
  `--endpoint-url` for a non-AWS store. Restore with the same command reversed.
- Restore both from the same point in time; a message whose file is missing shows a broken chip,
  an object without a row is removed by the upload-expiry job.
- Test a restore before you need it.

## Scaling
- Replicas share only PostgreSQL and S3. No sticky sessions, no shared disk, no other broker.
- Background jobs (`workflows.md#periodic-jobs`) run on every replica; each takes an advisory lock,
  so one wins and the result is the same as a single run.
- WebSockets (`/api/realtime`) are long-lived: the ingress must allow idle timeouts of an hour or
  more. The chart sets the nginx `proxy-read-timeout` and `proxy-send-timeout` to 3600.
- `REALTIME_OPEN_SOCKETS_PER_USER` and the rate limits are per replica.
- Rolling updates keep clients connected to the others; clients reconnect and resume from replay.

## Image and chart install
Build the image (a distroless, non-root, read-only-friendly image):

    ./scripts/gate-steps/image-build.sh      # builds localhost/chatlab-server:dev

Tag and push it to a registry your cluster can pull from (you do this; the build sessions never
publish), then install the chart in `deploy/helm/chatlab`.

Required values (`values.schema.json` rejects an install without them):
- `image.repository` and `image.tag`
- `publicOrigin`
- `oidc.issuer` (and `oidc.existingSecret` when the client is confidential)
- `database.existingSecret` holding `DATABASE_URL` and `database.migrationSecret` holding
  `DATABASE_MIGRATION_URL`
- `s3.bucket` and `s3.endpoint`, with `s3.existingSecret` holding `access-key-id` and
  `secret-access-key`

Create the Secrets first, then install:

    kubectl create secret generic chatlab-db --from-literal=DATABASE_URL='...'
    kubectl create secret generic chatlab-db-owner --from-literal=DATABASE_MIGRATION_URL='...'
    helm install chatlab deploy/helm/chatlab -f my-values.yaml

Turn on `ingress.enabled` with `ingress.host` and `ingress.tlsSecretName`, `autoscaling.enabled`
for the autoscaler, and fill `networkPolicy.egress` with the CIDRs of PostgreSQL, S3 and the
identity provider. Set `appAdmin.subjects` (or the claim values) to name the first app admin.
