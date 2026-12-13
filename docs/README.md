# Chatlab developer quick start

Run every command from the repository root, `/srv/local/chatlab`. The scripts source
`scripts/env.sh` themselves. If you run a tool by hand, run `source scripts/env.sh` first.

## Start and stop services

    ./scripts/dev.sh up       # start the dev containers (rootless podman)
    ./scripts/dev.sh status   # show what is running
    ./scripts/dev.sh down     # stop them
    ./scripts/dev.sh up seaweedfs   # S3 dev store on 127.0.0.1:19333, bucket chatlab-dev, keys in .env.local

Containers are named `chatlab-*` on the `chatlab` network and bind to 127.0.0.1 only.

| Service | Port |
| --- | --- |
| API server | 13000 |
| Web dev server | 15173 |
| PostgreSQL | 15432 |
| SonarQube | 19000 |
| Keycloak (dev identity provider) | 19080 |
| S3-compatible store (dev) | 19333 |

See [sso.md](sso.md) for identity provider setup and `./scripts/dev.sh up keycloak`.

## Run the quality gate

    ./scripts/gate.sh          # fast gate
    ./scripts/gate.sh --full   # fast gate plus SonarQube and Trivy file system scan

The gate prints one line per step and ends with `GATE PASS` or `GATE FAIL`. Full logs are in
`logs/gate/<step>.log`. Read the log of the failing step, not the whole output.

## SonarQube

    ./scripts/sonar.sh up       # start the server (first start sets up admin, token, project, gate)
    ./scripts/sonar.sh scan     # scan the repository and wait for the quality gate
    ./scripts/sonar.sh report   # gate status, failed conditions, open issues (30 lines at most)
    ./scripts/sonar.sh down     # stop the server, data is kept

Open http://127.0.0.1:19000 in a browser on the host (or through an SSH tunnel to that port).
Secrets created on first start are written to `.env.local` (gitignored, mode 0600). Never print
them. SonarQube needs memory: stop it with `sonar.sh down` after a full gate if the machine
has under 4 GB available.

## Where things live (ADR-012)

The system drive is nearly full, so nothing is written there.

| What | Where |
| --- | --- |
| Source, `node_modules`, `logs/`, build output | `/srv/local/chatlab` |
| Podman images, containers, volumes | `/srv/local/chatlab-data/podman/storage` |
| Node, pnpm and other tools (linked into `tools/bin`) | `/srv/local/chatlab-data/tools` |
| pnpm store, npm, Playwright browsers, Trivy DB | `/srv/local/chatlab-data/cache/...` |
| Temporary files | `/srv/local/chatlab-data/tmp` |

Decisions are in `plan/DECISIONS.md`; the handover note is `plan/STATE.md`.

## More

- [operations.md](operations.md): environment variables, roles, migrations, backup, scaling, install.
- [testing.md](testing.md): test layers, how to run them, coverage policy, logs.
- [overnight-kit.md](overnight-kit.md): launching the unattended build run.
