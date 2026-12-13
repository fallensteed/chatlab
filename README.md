# Chatlab

A self-hosted team chat. One central server holds "servers" (groups of chat rooms), each with
its own admins and an app-wide admin above them. Messages are live over WebSocket, files go to
S3, and sign-in is OIDC only (Keycloak or Authentik). Internal testing only for now.

The design is in `PLAN.md`; decisions are in `plan/DECISIONS.md`; the docs index is
[docs/README.md](docs/README.md).

## Prerequisites on this machine
- Fedora with rootless `podman`, `git`, `jq`, `curl` and `bash`. No `sudo` is needed.
- Everything chatlab writes lives under `/srv/local/chatlab` (this repository) and
  `/srv/local/chatlab-data` (ADR-012). `scripts/env.sh` points podman, Node, pnpm and caches there.
  Every script sources it; for a command typed by hand run `source scripts/env.sh` first.
- Ports on 127.0.0.1 only: 13000 server, 15173 web, 15432 PostgreSQL, 19080 Keycloak, 19333 S3.

## From clone to a running app
1. Clone and enter the repository, then load the environment:

       git clone https://github.com/fallensteed/chatlab.git /srv/local/chatlab
       cd /srv/local/chatlab && source scripts/env.sh

2. Start PostgreSQL, Keycloak and the S3 store. The first run creates `.env.local` (mode 0600)
   with every password, including those of `alice` and `bob`:

       ./scripts/dev.sh up
       ./scripts/dev.sh up keycloak
       ./scripts/dev.sh up seaweedfs

3. Install dependencies:

       pnpm install --frozen-lockfile

4. Start the server (it applies migrations) in one terminal:

       set -a; source .env.local; set +a
       export DATABASE_URL="postgres://chatlab_app:$CHATLAB_APP_DB_PASSWORD@127.0.0.1:15432/chatlab"
       export DATABASE_MIGRATION_URL="postgres://chatlab:$CHATLAB_POSTGRES_PASSWORD@127.0.0.1:15432/chatlab"
       export OIDC_ISSUER=http://127.0.0.1:19080/realms/chatlab OIDC_CLIENT_ID=chatlab
       export PUBLIC_ORIGIN=http://127.0.0.1:15173
       export S3_ENDPOINT=http://127.0.0.1:19333 S3_BUCKET=chatlab-dev
       pnpm --filter @chatlab/server dev

5. Start the web app in a second terminal, then open http://127.0.0.1:15173:

       pnpm --filter @chatlab/web exec vite

6. Sign in as `alice` (an app admin). Her password is `CHATLAB_ALICE_PASSWORD` in `.env.local`;
   do not paste it into logs. `bob` works the same way with `CHATLAB_BOB_PASSWORD`.

Stop the services with `./scripts/dev.sh down`. All variables the server reads are in
[docs/operations.md](docs/operations.md).

## Check your work
- Full quality gate (format, lint, types, tests with 95% coverage, audit, licences, secrets,
  image, chart); it ends with `GATE PASS` or `GATE FAIL`:

      ./scripts/gate.sh            # add --full for SonarQube and Trivy

- Browser smoke test (two users, a server, a message, a file), against the built app:

      ./scripts/e2e.sh

Test layers and log locations: [docs/testing.md](docs/testing.md).

## More
- Install on Kubernetes, backups and scaling: [docs/operations.md](docs/operations.md).
- The unattended overnight build run that created this repository:
  [docs/overnight-kit.md](docs/overnight-kit.md).
