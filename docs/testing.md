# Testing Chatlab

Write the test first (`.claude/skills/tdd-slice`). Run every command from the repository root
after `source scripts/env.sh`. Needs `./scripts/dev.sh up` for anything that uses PostgreSQL.

## Layers
| Layer | What it covers | Run it |
| --- | --- | --- |
| Unit | Pure domain functions and contracts, no I/O | `pnpm --filter @chatlab/contracts test`, or a single file with `pnpm --filter @chatlab/server exec vitest run <file>` |
| Real PostgreSQL | Repositories, routes, jobs and the WebSocket gateway against `chatlab-postgres`, one database per worker, run as `chatlab_app` | `pnpm --filter @chatlab/server test` |
| Web | Components and the client state with a fake API | `pnpm --filter @chatlab/web test` |
| Shell acceptance | Scripts and the image: `scripts/tests/*.test.sh` (dev, gate, sonar, image, docs) | `scripts/tests/docs.test.sh`, `scripts/tests/dev.test.sh`, and so on |
| Chart | Rendered Helm manifests: `scripts/tests/chart.test.sh` | `./scripts/gate-steps/manifests.sh` (renders in the pinned helm image) |
| End to end | Two browsers against the built app, Keycloak and S3 | `./scripts/e2e.sh` (not part of the gate) |

## Coverage policy
Lines, branches and functions stay at or above 95% in every package, enforced in each package's
Vitest config. Only generated code, type-only files, config files and the process entry point may
be excluded, each with a one-line reason. Never lower a threshold to get a pass.

## The gate
    ./scripts/gate.sh          # fast: format, lint, typecheck, tests with coverage, audit, licences, secrets, image, chart
    ./scripts/gate.sh --full   # adds SonarQube and the Trivy scans

It prints one line per step and ends with `GATE PASS` or `GATE FAIL`.

## Where logs go
| What | Where |
| --- | --- |
| Gate steps | `logs/gate/<step>.log`; coverage summary in `logs/gate/coverage-summary.txt` |
| Coverage reports | `apps/*/coverage`, `packages/*/coverage` |
| End to end | `logs/e2e/` (server log, Playwright report) |
| SonarQube | `logs/sonar/` |
| Newcomer check of the README | `logs/readme-check.txt` |

Read the log of the failing step, not the whole output.
