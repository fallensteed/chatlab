# Decisions (ADRs)

Status of ADR-001 to ADR-011: **proposed defaults from the planning chat**. The owner may
change any of them before launch. During the run the architect may amend one only with a
written reason below it and, for a hard-to-reverse change, one advisor consultation.

Package names below are starting choices. Before adopting any package, confirm it is
maintained and permissively licensed. If not, pick the closest maintained equivalent and
note it here.

## ADR-001 Custom central server
One central server. No federation. No end-to-end encryption, because clients must not
hold keys or history. Protection in transit is TLS; protection at rest is the platform's
storage plus server-side access control.

## ADR-002 TypeScript everywhere
Strict TypeScript for server, web, shared contracts and (later) mobile. Node on the
current LTS line (22 or newer). pnpm workspaces monorepo:
`apps/server`, `apps/web`, `packages/contracts`, `packages/tooling`, later
`packages/client-core` and `apps/mobile`.

## ADR-003 Modular monolith, pure core
One deployable server. Modules: identity, servers (tenancy), channels, messaging,
realtime, files, admin, audit. Inside each module: `domain/` holds pure functions and
types, `adapters/` holds database, network and storage code, `http/` holds routes.
Domain code never imports adapters. HTTP framework: Fastify. Validation and shared types:
zod schemas in `packages/contracts`.

## ADR-004 PostgreSQL is the only stateful service we run
PostgreSQL holds all data including sessions and the audit log. Schema in TypeScript with
Drizzle ORM; generated SQL migrations are checked in and reviewed, forward-only.
Realtime fan-out uses PostgreSQL LISTEN/NOTIFY behind a `RealtimeBus` interface, so
several replicas work without another service and the bus can be swapped later.

## ADR-005 OIDC only, sessions on the server
Authorization Code flow with PKCE against any standards-compliant issuer found by
discovery. Keycloak and Authentik are the two supported and documented providers. The
browser holds only an opaque session cookie (HttpOnly, Secure, SameSite=Lax). No tokens
reach browser JavaScript. Sessions have idle and absolute timeouts and can be revoked.

## ADR-006 Web client keeps nothing
React with Vite. State lives in memory only. No localStorage, sessionStorage, IndexedDB,
Cache API or service worker. A lint rule enforces this. The server serves the built web
assets, so there is one image to deploy.

## ADR-007 Development environment
Rootless podman, in a chatlab-only store (ADR-012). Containers are named `chatlab-*` on the
`chatlab` network, created with the fixed subnet `10.89.250.0/24` (the live services use
10.88.0.0/16 and 10.89.2-13.0/24). Ports bind to 127.0.0.1 only:

| Service | Port |
| --- | --- |
| API server | 13000 |
| Web dev server | 15173 |
| PostgreSQL | 15432 |
| SonarQube | 19000 |
| Keycloak (dev identity provider) | 19080 |
| S3-compatible store (dev) | 19333 |

Nothing is exposed through a reverse proxy. Scanners run as pinned containers where that
avoids installing tools.

## ADR-008 Quality bar
- Coverage at or above 95% lines, branches and functions per package, enforced by the
  test runner config and again by the SonarQube quality gate on overall code.
- ESLint with type-aware strict rules plus the sonarjs plugin, so most Sonar findings are
  caught before a scan. Cognitive complexity 10 or less. Functions 40 lines or less.
- SonarQube Community Build: quality gate green, no open issue above low severity,
  all security hotspots reviewed.
- gitleaks clean on the full history. Trivy: no HIGH or CRITICAL in the file system scan
  or the image. `pnpm audit` clean at high and above.

## ADR-009 Delivery
OCI image built from a Containerfile: multi-stage, non-root user, works with a read-only
root file system, health and readiness endpoints. Helm chart targets the Kubernetes
"restricted" pod security standard. External PostgreSQL, S3 and OIDC are configured by
values and secrets.

## ADR-010 Licensing
Runtime and build dependencies must be MIT, Apache-2.0, BSD or ISC. The gate checks
licences. Dev-only containers (identity provider, object store, scanners) may carry other
licences because they are not shipped. Sources consulted are logged in
`plan/REFERENCES-notes.md` with their licence.

Named exceptions (package and licence both fixed; anything else still fails the gate):

| Package | Licence | Pulled in by | Why accepted |
| --- | --- | --- | --- |
| `argparse` | Python-2.0 | eslint -> js-yaml (dev only) | PSF-style permissive licence, OSI-approved; no copyleft; never shipped |
| `@csstools/color-helpers` | MIT-0 | web dev tooling | MIT without attribution clause; more permissive than MIT |
| `minimatch`, `@isaacs/nonrecursive-glob-match` | BlueOak-1.0.0 | glob matching in tooling | permissive, OSI-approved, no copyleft |
| `eslint-plugin-sonarjs`, `@sonarsource/analyzer-commons-configurations` | LGPL-3.0-only | ESLint plugin required by ADR-008 | **owner to confirm**: dev-only lint plugin, not linked into or shipped with any product bundle, so LGPL obligations are not triggered; replacing it means dropping ADR-008's Sonar-aligned rules |

## ADR-011 Mobile (deferred to Phase 8)
React Native with Expo, sharing `packages/client-core` with the web client. Sign-in uses
the system browser with PKCE (RFC 8252). Storage is a bounded, encrypted, remotely
wipeable cache; the exact limits are decided in `docs/mobile-design.md`.

## ADR-012 Storage: application and data on the 1TB drive
The system drive is nearly full, so nothing chatlab writes may land on it.

| What | Where |
| --- | --- |
| This repository (source, `node_modules`, `logs/`, build output) | `/srv/local/chatlab` |
| Podman images, containers, volumes, networks | `/srv/local/chatlab-data/podman/storage` (chatlab-only store) |
| Bind-mounted service data, if a named volume will not do | `/srv/local/chatlab-data/volumes/<service>` with `:z` |
| Node, pnpm, language server and other user-space tools | `/srv/local/chatlab-data/tools` (binaries linked into `tools/bin`) |
| pnpm store, npm, corepack, Playwright browsers, Trivy DB | `/srv/local/chatlab-data/cache/...` |
| Temporary files | `/srv/local/chatlab-data/tmp` |

`scripts/env.sh` sets all of this (`CONTAINERS_STORAGE_CONF`, `CONTAINERS_CONF_OVERRIDE`,
`PNPM_HOME`, `npm_config_store_dir`, `PLAYWRIGHT_BROWSERS_PATH`, `TRIVY_CACHE_DIR`, `TMPDIR`,
`PATH`). The driver sources it, so sessions inherit it. Every script under `scripts/` that
runs podman, pnpm or a scanner sources it first, and every script that runs podman calls
`chatlab_store_active` and stops with an error if it returns false. Never install into
`~/.local`, `~/.cache`, `~/.npm` or `~/.nvm`, never pass `--root`/`--storage-opt` to podman,
and never edit `~/.config/containers/`.

The chatlab store is separate from the owner's live services: with `env.sh` sourced,
`podman ps` shows only chatlab objects. The `chatlab-` naming rules in `CLAUDE.md` still apply.

`/srv/local` is an older disk (high load-cycle count) meant for data that can be rebuilt.
Images and caches can be pulled again; the source code is kept safe by commits on the
`overnight` branch, which the driver pushes to GitHub after each phase.

---

## Amendments and advisor outcomes
(Add dated entries below: what changed, why, who decided.)

- 2026-12-12, owner: application and data moved to the 1TB drive (`/srv/local`) because
  the system drive had 11 GB free. ADR-012 added; ADR-007 now names the chatlab-only podman
  store and a fixed network subnet. Store smoke-tested before launch (container, named
  volume, `:z` bind mount, network, port on 127.0.0.1; live store untouched).
- 2026-12-12, architect (for human review): ADR-010 gains a named-exception table with one
  entry, `argparse` (Python-2.0), a transitive dev-only dependency of eslint via js-yaml.
  Reason: Python-2.0 is a permissive PSF-style licence (attribution only, no copyleft), and
  replacing it means replacing eslint, which ADR-008 requires. Scoped to this package, not
  to the licence, so a new Python-2.0 package still fails the gate and needs its own entry.

## ADR-013 Gitleaks: two historic false positives ignored
- 2026-12-12, for human review: gitleaks rule `curl-auth-user` flagged `curl -u "$(...)"` in
  commit 2fa49f4 (`scripts/sonar.sh:55`, `scripts/tests/sonar.test.sh:8`). Both lines build the
  credential from a command substitution; no secret value is in git. History is not rewritten,
  so exactly those two fingerprints are listed in `.gitleaksignore`. The current code passes
  credentials through a curl config on stdin and no longer matches the rule. No rule is disabled.

## ADR-014 Gate hardening after the Phase 0 gatekeeper review
- 2026-12-12, for human review: the licence step now runs `pnpm licenses list -r` (whole
  workspace; before, 87 of 254 packages). Five packages found; listed as named exceptions in
  ADR-010 (the LGPL pair marked for owner confirmation).
- Lint relaxations in `packages/tooling/src/eslint-config.mjs`, all narrow: type-aware rules
  are off for `**/*.mjs`, including the tooling package's own `src/*.mjs` (plain JS sits outside any tsconfig, so type information
  does not exist); `max-lines-per-function` is off in `*.test.*` (describe blocks are long by
  nature); `no-restricted-exports` is off in `*.config.*` (Vite, Vitest and ESLint require a
  default export).
- Coverage excludes `src/**/*.d.mts` in `packages/tooling`: a declaration file with no runtime code.
- `scripts/podman.sh` now refuses to run unless `chatlab_store_active` (ADR-012).
