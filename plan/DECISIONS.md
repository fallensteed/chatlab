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
Rootless podman under a dedicated Linux user. Containers are named `chatlab-*` on the
`chatlab` network. Ports bind to 127.0.0.1 only:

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

## ADR-011 Mobile (deferred to Phase 8)
React Native with Expo, sharing `packages/client-core` with the web client. Sign-in uses
the system browser with PKCE (RFC 8252). Storage is a bounded, encrypted, remotely
wipeable cache; the exact limits are decided in `docs/mobile-design.md`.

---

## Amendments and advisor outcomes
(Add dated entries below: what changed, why, who decided.)
