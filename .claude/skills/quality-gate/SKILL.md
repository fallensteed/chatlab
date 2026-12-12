---
name: quality-gate
description: Contract for scripts/gate.sh and the rules for fixing scan findings (lint, tests, SonarQube, gitleaks, audit, Trivy, chart checks). Use when building the gate, running it, or fixing a GATE FAIL.
---

# The quality gate

## Contract for `scripts/gate.sh`
The overnight driver and every agent rely on this behaviour. Phase 0 builds it.

```
./scripts/gate.sh          # fast gate
./scripts/gate.sh --full   # fast gate plus SonarQube and Trivy (and image, chart from Phase 7)
```

- Each step writes its complete output to `logs/gate/<step>.log`.
- Standard output is one line per step, then one final line:

```
PASS format
PASS lint
PASS typecheck
PASS test        server 97.1/95.4/98.0  web 96.2/95.1/97.3  contracts 100/100/100
PASS secrets
PASS audit
PASS licences
FAIL sonar       gate=ERROR  coverage 94.2 < 95; 3 issues (2 major, 1 minor)
GATE FAIL (sonar)
```

- The test line shows lines/branches/functions per package.
- For a failing step, print at most 30 lines that locate the problem (file, line, rule,
  message), then continue with the remaining steps.
- Exit code 0 only when the last line is `GATE PASS`.
- A step that cannot run (tool missing, service down) is a FAIL, never a skip.
- Whole fast gate under 5 minutes. Coverage summary is also written to
  `logs/gate/coverage-summary.txt`.

`gate.sh` starts by sourcing `scripts/env.sh` and, before any podman step, stops with
GATE FAIL unless `chatlab_store_active` (ADR-012). Scanner caches (Trivy DB, gitleaks
image) stay under `/srv/local/chatlab-data`.

Steps: format, lint, typecheck, test (with coverage thresholds), secrets (gitleaks, full
history), audit (`pnpm audit`, high and above), licences (ADR-010). Full adds: sonar
(scan, wait for the quality gate, short issue list), trivy-fs, and from Phase 7
image-build, trivy-image, helm-lint, manifests.

## SonarQube
- `scripts/sonar.sh up|down|scan|report`. Token and password come from `.env.local`.
- The scan imports the LCOV files from the test step. `report` prints the gate status,
  each failed condition, and open issues as `severity rule file:line message`, 30 lines at most.
- Gate conditions apply to overall code (ADR-008), since the whole code base is new.

## Fixing findings
1. Read the summary line, then the 30-line report. Open the full log only with `grep` or `tail`.
2. Group by rule and fix the cause once.
3. Re-run the failing step alone, then the fast gate.

Never: disable or downgrade a rule, add suppression comments, exclude files, resolve an
issue as false positive or accepted, lower a threshold, pin around a vulnerability
without upgrading. A finding that is wrong or unfixable goes to the architect and into
`plan/DECISIONS.md` for the owner to review.

## Vulnerabilities
- Upgrade the dependency or base image first. If no fixed version exists, record the
  identifier, why it does not apply or how it is mitigated, and a review date in
  `docs/security-exceptions.md`, and flag it in `plan/STATE.md`.
