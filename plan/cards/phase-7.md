# Phase 7 cards: Delivery hardening

Gate: full, plus image and chart checks (the four new full-gate steps come from P7-C2 and P7-C3).
Order: server production runtime, image and image scan, chart core with chart gate steps, chart
policy objects, browser smoke, security-review fixes, SonarQube clean-up, docs.
Choices are fixed in plan/DECISIONS.md#adr-022-phase-7-scope-and-implementation-choices (with
ADR-006, ADR-007, ADR-009, ADR-012, ADR-021 item 2); follow them, do not re-decide.
Tools: none of helm, kubeconform, trivy or Playwright is installed on the host, and none may be.
Each runs as a pinned image from the chatlab store (`source scripts/env.sh`, then
`chatlab_store_active` before any podman call). Pin every image by tag and digest in the script
that uses it. Caches go under `$CHATLAB_DATA/cache/<tool>`, temp files under `$TMPDIR`. Never
`sudo`, never `--root`, never `--network host`, never publish a port outside ADR-007.
Never print `.env.local`; pass secrets to containers through a 0600 env file under `$TMPDIR`
that the script deletes on exit.
Agent steps (not cards, run by the orchestrator): after P7-C5 the security-advisor reviews
sign-in, sessions, authorisation, WebSocket and upload code against docs/threat-model.md (P7-6);
P7-C6 fixes what it finds. After P7-C6 the simplifier makes a whole-branch pass (P7-7), then
`./scripts/gate.sh --full`. P7-C7 and P7-C8 follow.
Accept (backlog): a newcomer can follow the README from clone to a running app on this machine.

### P7-C1 Server production runtime: build, web assets, host, migrate entry (P7-1 prerequisites)
Worker: implementer
Files: apps/server/src/config.ts, apps/server/src/main.ts, apps/server/src/http/web-assets.ts (new),
apps/server/src/app.ts, apps/server/bin/migrate.ts (new), apps/server/build.mjs (new),
apps/server/package.json (scripts `build`, `start`, `migrate`; devDependency esbuild; dependency
@fastify/static), apps/web/package.json (script `build`), apps/server/src/modules/servers/domain/actions.ts,
apps/server/test/**, docs/api.md, docs/permissions.md#matrix
Depends on: none
Route and action: GET of any non-API path when `WEB_ROOT` is set, action `web.read` (public).
Behaviour:
- `HOST` (default 127.0.0.1) is where the server listens; `WEB_ROOT` (optional) is a directory
  of built web assets; `MIGRATE_ON_START` (default true) decides whether start applies migrations.
- `DATABASE_MIGRATION_URL` is required when `MIGRATE_ON_START` is true and refused-as-missing
  only then; with false, start never opens an owner connection.
- `bin/migrate.ts` applies pending migrations with `DATABASE_MIGRATION_URL` and exits 0; it
  exits non-zero with one line on stderr when the database refuses.
- With `WEB_ROOT` set: `/assets/<file>` is served with `cache-control: public, max-age=31536000,
  immutable`; a GET for an unknown non-API path that accepts `text/html` returns `index.html`
  with `cache-control: no-cache` and the existing security headers (CSP included); `/api/*`,
  `/healthz` and `/readyz` keep their answers; a path that escapes `WEB_ROOT` is 404.
- Without `WEB_ROOT` no static route is registered (dev and tests unchanged).
- `pnpm --filter @chatlab/server build` writes `apps/server/dist/serve.mjs` and `dist/migrate.mjs`
  with workspace packages inlined and npm dependencies external; `pnpm --filter @chatlab/web build`
  writes `apps/web/dist`. Both dist folders are gitignored and excluded from lint and coverage as
  build output, not source.
- Two concurrent runs of each background job (upload expiry, event prune, session cleanup) end
  in the same state as one run and neither throws (ADR-022 item 8).
Tests first:
- config reads HOST, WEB_ROOT and MIGRATE_ON_START with their defaults (table test)
- config requires DATABASE_MIGRATION_URL only when MIGRATE_ON_START is true
- start with MIGRATE_ON_START=false does not call the migrator
- migrate entry applies pending migrations and exits 0; exits non-zero on a refused connection
- web assets: hashed asset is immutable; unknown HTML path returns index.html with no-cache and CSP
- web assets: /api/unknown stays a JSON 404; /healthz unchanged; ../ traversal is 404
- no static route is registered without WEB_ROOT
- each job run twice concurrently against real PostgreSQL leaves the same rows as one run
Reference: plan/DECISIONS.md#adr-022 (items 2-4, 8), docs/architecture.md#8-deployment-shape,
.claude/skills/secure-defaults, .claude/skills/tdd-slice
Out of scope: Containerfile and image (P7-C2), chart (P7-C3, C4), any change to the web app code.
- [x] done

### P7-C2 Containerfile, image build and image scan gate steps, SBOM (P7-1, P7-3)
Worker: implementer
Files: Containerfile (new), .containerignore (new), apps/server/bin/healthcheck.ts (new, bundled by
build.mjs), scripts/gate-steps/image-build.sh (new), scripts/gate-steps/trivy-image.sh (new),
scripts/sbom.sh (new), scripts/gate.sh (FULL_STEPS), docs/sbom/chatlab-server.cdx.json (generated),
docs/security-exceptions.md (only if a finding has no fix), .claude/skills/quality-gate/SKILL.md (step list only)
Depends on: P7-C1
Behaviour:
- `podman build --format docker -f Containerfile -t localhost/chatlab-server:dev .` succeeds:
  stage 1 installs with the frozen lockfile and runs both builds; the runtime stage is the pinned
  distroless nonroot image holding only `dist/`, production `node_modules` and `web/`, with
  `USER 65532`, `HOST=0.0.0.0`, `WEB_ROOT` set, `EXPOSE 13000` and a HEALTHCHECK exec of the
  bundled healthcheck script (exit 0 only when `/healthz` answers 200).
- image-build step: builds the image, runs `chatlab-image-check` with `--read-only`,
  `--tmpfs /tmp`, `--cap-drop=ALL`, `--security-opt no-new-privileges`, no published port, on
  network `chatlab` against chatlab-postgres; passes when `podman healthcheck run` succeeds within
  60 s and `id -u` style check shows the process is not root; always removes the container by its
  full name. It fails (never skips) if chatlab-postgres is not running.
- trivy-image step: `podman save` to `$TMPDIR`, pinned trivy `image --input`, severity HIGH and
  CRITICAL, exit code 1 on any finding, no `--ignore-unfixed`; deletes the archive.
- `scripts/sbom.sh` writes a CycloneDX SBOM of the image to `docs/sbom/chatlab-server.cdx.json`.
- `./scripts/gate.sh --full` runs, after sonar and trivy-fs: image-build, trivy-image (helm-lint
  and manifests are added in P7-C3). trivy-fs keeps passing with the Containerfile in the tree.
Tests first:
- scripts/tests/image.test.sh: image exists after build; config User is 65532; Healthcheck is set;
  no `/bin/sh` in the runtime image; the container serves index.html at / and 200 at /healthz
- gate.test.sh: --full lists image-build and trivy-image after trivy-fs
- trivy-image step exits non-zero when given an image with a known HIGH finding (old pinned tag)
Reference: plan/DECISIONS.md#adr-022 (items 1, 5, 6), ADR-009, ADR-012, .claude/skills/quality-gate#vulnerabilities
Out of scope: Helm chart; pushing or tagging the image for any registry (CLAUDE.md rule 3).
- [x] done

### P7-C3 Helm chart core and chart gate steps (P7-2 part 1)
Worker: implementer
Files: deploy/helm/chatlab/{Chart.yaml,values.yaml,values.schema.json,templates/_helpers.tpl,
templates/deployment.yaml,templates/service.yaml,templates/serviceaccount.yaml,templates/configmap.yaml},
deploy/helm/ci-values.yaml (new), scripts/gate-steps/helm-lint.sh (new), scripts/gate-steps/manifests.sh (new),
scripts/tests/chart.test.sh (new), scripts/gate.sh (FULL_STEPS), .claude/skills/quality-gate/SKILL.md (step list only)
Depends on: P7-C1
Behaviour:
- values: `image`, `replicaCount` (2), `publicOrigin`, `oidc` (issuer, clientId, existingSecret),
  `database.existingSecret` (app URL key), `s3` (endpoint, publicEndpoint, region, bucket,
  existingSecret), `appAdmin`, `resources`; `values.schema.json` refuses a missing publicOrigin,
  oidc.issuer, database.existingSecret or s3.bucket. Secrets are referenced, never templated
  from values.
- Deployment: 2 replicas, `MIGRATE_ON_START=false`, no migration URL in its env, liveness on
  `/healthz`, readiness on `/readyz`, port 13000; pod and container meet the Kubernetes
  "restricted" standard (runAsNonRoot, runAsUser 65532, seccomp RuntimeDefault, no privilege
  escalation, all capabilities dropped, readOnlyRootFilesystem, `/tmp` an emptyDir);
  `automountServiceAccountToken: false`.
- helm-lint step: pinned helm image, `helm lint --strict` with ci-values.yaml.
- manifests step: `helm template` with ci-values.yaml, then pinned kubeconform `-strict
  -summary` against a pinned Kubernetes version (schema cache under `$CHATLAB_DATA/cache/kubeconform`),
  then scripts/tests/chart.test.sh on the rendered output.
- Full gate step order ends: image-build, trivy-image, helm-lint, manifests. trivy-fs keeps passing
  with the chart in the tree (its misconfig scan covers the chart).
Tests first (scripts/tests/chart.test.sh, grep on rendered YAML):
- Deployment has 2 replicas and both probes on the right paths
- every container sets readOnlyRootFilesystem true, runAsNonRoot true, drops ALL
- Deployment env contains MIGRATE_ON_START=false and no DATABASE_MIGRATION_URL
- rendering without publicOrigin fails with a schema error
Reference: plan/DECISIONS.md#adr-022 (items 1, 4, 6), ADR-009, apps/server/src/config.ts (the env names)
Out of scope: Ingress, HPA, PDB, NetworkPolicy, migration Job (P7-C4); any real cluster install.
- [ ] done

### P7-C4 Chart policy objects: Ingress, autoscaler, disruption budget, network policy, migration Job (P7-2 part 2)
Worker: implementer
Files: deploy/helm/chatlab/templates/{ingress.yaml,hpa.yaml,pdb.yaml,networkpolicy.yaml,migrate-job.yaml},
deploy/helm/chatlab/values.yaml, values.schema.json, deploy/helm/ci-values.yaml, scripts/tests/chart.test.sh
Depends on: P7-C3
Behaviour:
- Ingress (enabled by value): host and TLS secret from values, `ingressClassName` from values,
  proxy read and send timeouts of at least 3600 s for the nginx class (WebSocket at
  `/api/realtime` stays open), extra annotations from values.
- HorizontalPodAutoscaler autoscaling/v2: min 2, max from values, CPU target from values;
  when enabled the Deployment omits `replicas`.
- PodDisruptionBudget policy/v1 with `minAvailable: 1`.
- NetworkPolicy: ingress to port 13000 only from the namespace and pod labels given in values
  (the ingress controller); egress only to DNS (53 UDP/TCP) and to the CIDRs and ports given in
  values for PostgreSQL, S3 and OIDC.
- Migration Job: Helm hook pre-install,pre-upgrade with hook weight and delete policy
  before-hook-creation; runs `dist/migrate.mjs`; the only object that receives
  `database.migrationSecret`; same restricted security context; `backoffLimit` from values.
Tests first (scripts/tests/chart.test.sh):
- Ingress carries the WebSocket timeout annotations and the configured host
- with autoscaling enabled the Deployment has no replicas field and the HPA min is 2
- PDB minAvailable is 1
- NetworkPolicy ingress allows only port 13000; egress lists DNS plus the configured CIDRs
- migration Job is a pre-install,pre-upgrade hook and is the only manifest naming the migration secret
Reference: plan/DECISIONS.md#adr-022 (item 4), ADR-009, docs/architecture.md#8-deployment-shape
Out of scope: creating the `chatlab_app` database role (operator step, P7-C8 docs).
- [ ] done

### P7-C5 Browser smoke test with Playwright (P7-5)
Worker: test-engineer
Files: apps/e2e/{package.json,playwright.config.ts,tsconfig.json,tests/smoke.spec.ts} (new workspace
package; scripts `e2e` and `typecheck`, no `test` script), scripts/e2e.sh (new), pnpm-workspace.yaml if needed
Depends on: P7-C1
Behaviour:
- `scripts/e2e.sh`: runs `./scripts/dev.sh up`, builds the web app, starts the server on
  127.0.0.1:13000 with `WEB_ROOT=apps/web/dist` (log to `logs/e2e/server.log`), waits for `/readyz`,
  runs the pinned Playwright image (version equal to `@playwright/test`) as `chatlab-e2e --rm`
  with pasta forwarding only 13000, 19080 and 19333 (ADR-022 item 7), Chromium only, 1 worker,
  then stops the server it started; exits non-zero if any step fails; report under `logs/e2e/`.
- The smoke spec, with two browser contexts (alice and bob, passwords read from the environment
  that e2e.sh loads from `.env.local`, never logged): alice signs in through Keycloak, creates a
  server, creates a channel, creates an invite; bob signs in and accepts it; alice sends a message
  and bob's open timeline shows it without reload; alice uploads a small text file and bob sees
  the attachment chip.
- The run proves the session cookie (Secure, HttpOnly) is kept by Chromium on http://127.0.0.1
  (closes the Phase 2 owner item); the spec asserts the cookie flags through the context API.
Tests first:
- smoke: sign in, create server, create channel, send message, second user receives it, upload a file
- smoke: session cookie is Secure and HttpOnly and survives a page reload
Reference: plan/DECISIONS.md#adr-022 (items 1, 7), docs/workflows.md, docs/sso.md, plan/STATE.md#phase-2-identity-done
Out of scope: other browsers, visual checks, putting the smoke into gate.sh, changing app code
(if the app misbehaves, stop and return a problem statement).
- [ ] done

### P7-C6 Security review findings (P7-6 fixes)
Worker: implementer
Files: as named by each finding in the security-advisor report (orchestrator passes its path),
docs/threat-model.md, docs/security-exceptions.md, plan/DECISIONS.md (only through the architect)
Depends on: P7-C5 and the security-advisor run
Behaviour:
- Every MUST or HIGH finding is fixed, with a test that failed before the fix and passes after.
- A finding not fixed is recorded in docs/security-exceptions.md (identifier, why it does not
  apply or how it is mitigated, review date) and listed in plan/STATE.md as needing owner sign-off.
- docs/threat-model.md residual risks reflect the fixes and the recorded exceptions.
Tests first:
- one failing test per fixed finding, named after the attack it blocks
Reference: docs/threat-model.md#top-15-threats, .claude/skills/secure-defaults, the security-advisor report
Out of scope: refactors the finding does not need (the simplifier pass follows); if the report
holds more than about 300 lines of fixes, return it to the architect to split.
- [ ] done

### P7-C7 SonarQube clean-up and hotspot review (P7-4)
Worker: scan-fixer
Files: scripts/sonar.sh (report: hotspot count and open hotspots, issues by severity), code named by findings
Depends on: P7-C6 and the simplifier pass
Behaviour:
- `./scripts/sonar.sh report` prints the open hotspot count and each open hotspot as
  `probability rule file:line message`, and the open issue count per severity.
- After the scan: quality gate OK, zero open issues above LOW, zero hotspots in TO_REVIEW.
- A hotspot is closed by a code change; one that is safe as written is not marked by the worker:
  it goes to the architect with a one-line reason, is recorded in docs/security-exceptions.md and
  flagged in plan/STATE.md.
Tests first:
- scripts/tests/sonar.test.sh: report output includes the hotspot and severity lines
Reference: .claude/skills/quality-gate#sonarqube and #fixing-findings, ADR-008
Out of scope: changing gate conditions, rule profiles or exclusions (CLAUDE.md rule 5).
- [ ] done

### P7-C8 README quick start, operations and testing docs (P7-8)
Worker: implementer
Files: README.md, docs/overnight-kit.md (new: current README content moved unchanged),
docs/operations.md (new), docs/testing.md (new), docs/README.md (index), plan/STATE.md (Phase 7 entry)
Depends on: P7-C1 to P7-C7
Behaviour:
- README: what Chatlab is, prerequisites on this machine (podman, the `scripts/env.sh` store),
  clone to running app in numbered steps (`dev.sh up`, install, start server and web, sign in as
  alice), the full gate, the e2e smoke, a link to docs/overnight-kit.md. Under 120 lines.
- docs/operations.md: every environment variable from apps/server/src/config.ts with default and
  meaning; creating the `chatlab_app` role before install; migrations (Job, `MIGRATE_ON_START`,
  advisory lock); backup and restore of PostgreSQL and the bucket; scaling notes (replicas share
  only PostgreSQL and S3, jobs on every replica, WebSocket timeouts at the ingress); image and chart
  install with the required values and secrets.
- docs/testing.md: test layers (unit, real-PostgreSQL, shell acceptance tests, chart test, e2e),
  how to run each, coverage policy, where logs go.
- A newcomer check: the implementer follows the README steps in a clean shell (env.sh sourced)
  and records the commands run and their result lines in `logs/readme-check.txt`.
Tests first:
- every env var name in config.ts appears in docs/operations.md (scripts/tests/docs.test.sh grep)
- every command in the README quick start runs and exits 0 in the readme check
Reference: plan/DECISIONS.md#adr-022, ADR-007, ADR-012, docs/README.md
Out of scope: changing any script or code to make the docs simpler; return a problem statement instead.
- [ ] done
