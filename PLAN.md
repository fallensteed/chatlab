# Chatlab overnight build plan

Prepared 2026-12-12. Internal testing only.

## 1. What this is

A plan and a working setup for Claude Code to build a first version of the chat system on
the homelab in one night: a central server, a web client, the quality pipeline and the
deployment files, with mobile groundwork as a stretch. The point is to see how far it
gets and what it decides, while spending a bounded share of the weekly allotment.

**Calls made in planning** (all recorded in `plan/DECISIONS.md`; change them before launch
if you disagree):

- TypeScript for everything, so server, web and later mobile share one set of types and
  one test and scan toolchain. Python stays available but is not used.
- One deployable server (a modular monolith) on PostgreSQL. No message broker: realtime
  fan-out uses PostgreSQL notifications behind an interface that can be swapped later.
- OIDC sign-in only, sessions held on the server, and a web client that stores nothing
  in the browser.
- Vertical slices: each phase from 2 to 6 ends with something you can click, so an early
  stop still leaves a usable result.
- Quality bar from the first commit: 95% coverage per package, SonarQube gate green,
  secret scan, dependency audit and Trivy with no high or critical findings.

## 2. How the night runs

```
scripts/run-overnight.sh   (plain shell, uses no tokens)
  for each phase:
    start a fresh Claude Code session (Sonnet) with a /goal for that phase only
      architect (Opus) writes up to 8 task cards
      for each card: worker (Sonnet) builds it test-first, returns a 10-line summary
      every 3 cards: simplifier, then test-engineer if coverage dipped, then commit
      quality gate, with scan-fixer on failures
      gatekeeper (Opus, fresh context) checks the evidence
      update plan/STATE.md, write the phase marker, stop
    the driver re-runs the gate itself; a failed re-check sends the phase back once
  after Phase 7: one built-in /security-review, saved to docs/reviews/
  last: a short session writes MORNING-REPORT.md
```

The driver stops when the spend cap or the deadline is reached, when a phase reports a
blocker, or when you `touch STOP`. Running it again resumes at the first unfinished phase.

## 3. Pieces, examples to study, who builds them, which skills apply

| Piece | Examples to learn from | Designed by | Built by | Skills |
| --- | --- | --- | --- | --- |
| Architecture and module boundaries | Zulip architecture overview | architect | n/a | task-cards, reference-study |
| Data model, migrations | Zulip schema ideas; Stoat entities (ideas only) | data-workflow-designer | implementer | data-workflow-design, tdd-slice |
| Workflows and state machines | Our own lifecycles: session, invite, membership, message, upload | data-workflow-designer | implementer | data-workflow-design |
| Permissions and roles | Discord permission docs; Matrix power levels as the thing to avoid | data-workflow-designer, security-advisor | implementer | secure-defaults, tdd-slice |
| Sign-in and sessions | Keycloak and Authentik docs, OWASP guidance | security-advisor | implementer | secure-defaults |
| Messaging and realtime sync | Zulip events system; Matrix sync section | architect | implementer, test-engineer | data-workflow-design, tdd-slice |
| File sharing through S3 | Zulip upload backend docs, S3 presigned URL docs | architect | implementer | secure-defaults |
| Administration and audit log | Mattermost and Zulip admin docs | architect | implementer, frontend-designer | secure-defaults |
| Web client | Element Web (ideas only), Zulip web, WAI-ARIA patterns | frontend-designer | frontend-designer | ui-system, clean-code, frontend-design plugin |
| Mobile groundwork | Mattermost mobile (Apache-2.0), OWASP MASVS, RFC 8252 | architect, security-advisor | implementer | secure-defaults |
| Container and Kubernetes | DoD Container Hardening Guide, Pod Security Standards | architect | implementer, scan-fixer | quality-gate |
| Quality pipeline | SonarQube Community Build docs | n/a | implementer, scan-fixer | quality-gate |
| Verification | n/a | n/a | gatekeeper, test-engineer | double-check |

Details, licences and the reading budget are in `plan/REFERENCES.md`. The rule that
matters: Apache, MIT and BSD code may be adapted with attribution; AGPL and GPL projects
are read for ideas only.

## 4. Agents and model routing

This follows your standing split: Opus drafts the execution plans, Sonnet and Haiku carry
them out and escalate hard questions, and the strongest model is kept for major decisions.

| Agent | Kind | Model | Job |
| --- | --- | --- | --- |
| main session | orchestrator | Sonnet | Runs one phase; delegates; holds only summaries |
| architect | advisor | Opus, high effort | Task cards for each phase; design rulings |
| security-advisor | advisor | Opus, high effort | Threat model; review of sensitive code |
| gatekeeper | advisor | Opus | Independent evidence check before a phase closes |
| advisor tool | advisor | Fable (or Opus) | Major or hard-to-reverse decisions; capped at 2 per phase |
| data-workflow-designer | designer | Opus | Schema, state machines, event contract, permission matrix |
| frontend-designer | designer and worker | Sonnet | UI system, screen specs, screens |
| implementer | worker | Sonnet | One task card, test first |
| test-engineer | worker | Sonnet | Coverage gaps, integration and browser tests |
| simplifier | worker | Sonnet | Simplify recent changes without changing behaviour |
| scan-fixer | worker | Sonnet, low effort | Fix gate and scan findings at the cause |
| scout | worker | Haiku, low effort | Reference study, package checks, finding things |

Why this shape: an Opus or Fable call happens a handful of times per phase on short
inputs, while the bulk of the tokens (writing code and tests) run on Sonnet. Sonnet as
main model with a Fable or Opus advisor is a pairing the advisor documentation lists.

## 5. Skills and plugins

**Project skills in this kit** (short, loaded only when used):
phase-runner, task-cards, tdd-slice, clean-code, quality-gate, double-check,
reference-study, secure-defaults, ui-system, data-workflow-design.

**Installed plugins** (official marketplace):
- `frontend-design`: sets a deliberate visual direction instead of a generic look.
- `typescript-lsp`: go-to-definition and type errors after edits, which the cost guide
  recommends because it replaces repeated file reads.

**Built-in commands used**: `/goal` (keeps a session working until a checkable condition
holds), `/advisor`, and `/security-review` once at the end.

**Looked at and left out, with reasons**:

| Option | Why not tonight |
| --- | --- |
| Agent teams | Documented at about 7 times the tokens of a normal session when teammates plan |
| `/batch`, dynamic workflows | Parallel fan-out multiplies spend; the work here is sequential |
| `superpowers` plugin | A large skill set whose workflow starts by clarifying with the user, which an unattended run cannot do. Its test-first and verify-before-done ideas are covered by tdd-slice and double-check |
| `feature-dev`, `code-review` plugins | `feature-dev` is a guided multi-agent workflow and `code-review` works on pull requests, which this run does not create. The kit's own agents cover the roles |
| `code-simplifier` plugin | Same job as the kit's simplifier agent, which is pinned to Sonnet and the project's rules |
| `security-guidance` plugin | A hook on every file edit. Left out to keep the run lean; the security-advisor and one `/security-review` cover it. Easy to add later |
| SonarQube MCP server, other MCP servers | Scripts calling the SonarQube API print a 30-line report; MCP adds context for no gain here |
| Bundled `/simplify` | Reported to run several reviewers in parallel; the simplifier agent does the job per batch on one model |

## 6. Phases and budget

| Phase | Result | Session cap |
| --- | --- | --- |
| 0 Bootstrap | Toolchain, monorepo, dev database, the gate, SonarQube with a 95% quality gate | $7 |
| 1 Design pass | Reference notes, architecture, data model, workflows, events, permissions, threat model, UI system, typed contracts | $6 |
| 2 Identity | OIDC sign-in end to end, sessions, audit log, web shell | $8 |
| 3 Servers, rooms, roles | Servers, invites, channels, roles, deny-by-default authorisation, web screens | $8 |
| 4 Messaging and realtime | Messages, WebSocket gateway, resume, read state, timeline and composer | $9 |
| 5 Files | S3 uploads and downloads with permission checks | $5 |
| 6 Administration | Per-server and app-wide admin, audit views, privilege tests | $6 |
| 7 Delivery hardening | Container image, Helm chart, scans green, browser smoke test, security review, docs | $7 |
| 8 Mobile groundwork (stretch) | Mobile design, shared client core, Expo skeleton | $4 |
| Report | `MORNING-REPORT.md` | $2 reserved |

A phase may use two sessions, so the whole-run cap (default $60) is what really binds.
Dollar figures are Claude Code's list-price estimates. I could not convert them into a
percentage of a Max weekly allotment, which is why the README has you run Phase 0 first
and compare the ledger with the `/usage` bar before choosing the cap for the night.

Expect the cap to run out somewhere in Phases 4 to 7 on the first night. That is by
design: everything finished before that point has passed the gate and is committed.

## 7. How tokens are kept down

- A fresh session per phase. Long sessions resend their whole history on every request.
- `CLAUDE.md` is short (about 60 lines); procedures live in skills that load on demand.
- Workers return 10-line summaries; the main session never holds file contents.
- The gate writes full logs to disk and prints one line per step.
- Decisions that would otherwise be debated are made in advance in `plan/DECISIONS.md`.
- Reference study is capped (8 sources, 2 fetches each) and written down once.
- ESLint includes the sonarjs rules, so most SonarQube findings are fixed before a scan.
- Loop limits everywhere: 3 fix rounds, 2 gatekeeper rounds, 2 advisor calls per phase.
- Nested subagents are switched off. No MCP servers. Haiku for lookups.
- Hard stops: per-session budget and turn caps, a total cap, a deadline.

## 8. Safety on the homelab

- The run uses your existing homelab user, by your choice. It therefore shares podman with
  your live services. Protection is by rule, not by separation: `CLAUDE.md` forbids touching
  anything not named `chatlab-*`, and deny rules block prune, reset, remove-all, stop-all
  and `systemctl`. A dedicated user would be stronger and is the first thing to change if
  this becomes a regular job.
- Permission mode `auto`, plus deny rules for push, publish and sudo. Only the driver
  script pushes, and only the `overnight` branch, when `PUSH_BRANCH=1`.
- Everything binds to 127.0.0.1 on high ports (ADR-007). If one is already taken, Phase 0 reports it and picks the next free one.
- 16 GB of RAM is shared: test workers are limited and SonarQube is stopped when memory is tight.
- Storage (ADR-012, changed 2026-12-12): the application and all its data live on the 1TB
  drive, because the system drive had 11 GB free. The repository is `/srv/local/chatlab`
  (`~/chatlab` links to it); images, containers, volumes, toolchain, caches and temp files
  go to `/srv/local/chatlab-data`. Podman runs in a chatlab-only store there
  (`config/podman/`, selected by `scripts/env.sh`), so build sessions do not even see the
  live services' containers, and the live store keeps its images and volumes. The `chatlab`
  network has a fixed subnet that avoids the live ones. `/srv/local` is an older disk meant
  for data that can be rebuilt; the code's safe copy is the `overnight` branch on GitHub,
  which is why `PUSH_BRANCH=1` needs a working push credential.

## 9. What was checked and what was not

Checked against current documentation while writing this plan: subagent file format and
fields, model aliases, the advisor tool and its pairings, `/goal` in headless mode,
permission modes, the CLI flags the driver uses, plugin names and install commands,
SonarQube's image tag and host requirements, MinIO's status.

Tested here: the driver script, against a stand-in for the `claude` command, through
success, retry after a crash, failed gate re-check, blocker, stretch-phase failure,
budget exhaustion, unreadable output, resume and STOP.

Not tested: anything on your server. Phase 0 exists to find those problems cheaply.
Library choices (Fastify, Drizzle, zod and the rest) are starting points; the scout
confirms each is maintained and permissively licensed before it is adopted.

## 10. Sources checked

- Claude Code docs (code.claude.com/docs): sub-agents, skills, headless, cli-reference,
  advisor, goal, model-config, permission-modes, costs, plugins/anthropic-marketplaces
- Claude plugin marketplace listings (claude.com/marketplace/plugins)
- SonarQube Community Build docs and Docker Hub page
- Zulip docs (architecture overview, events system), Mattermost mobile repository,
  RFC 8252, OWASP MASVS
- Reporting on MinIO's maintenance mode and archival (InfoQ, LWN, It's FOSS)
