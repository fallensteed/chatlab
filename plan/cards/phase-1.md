# Phase 1 cards: Design pass

Gate: fast. Every document under 250 lines. Order: research, architecture, data and
contracts documents, contracts package, threat model and UI (parallel), consistency check.
Entity names used everywhere: User, Session, Server, Membership, Role, Channel, Message,
Invite, Upload, AuditEntry, ChannelEvent (ADR-016), AppSetting (P6-2). A document that needs another name proposes it in its card's
return note; it does not invent it silently.

### P1-C1 Reference study (P1-1)
Worker: scout
Files: plan/REFERENCES-notes.md
Depends on: none
Behaviour:
- One entry per source in plan/REFERENCES.md, each with licence, what we adopt, what we reject.
- At most 8 sources, at most 2 fetches each; nothing fetched twice.
- Each entry has a stable anchor (`#source-slug`) and topic tags (permissions, realtime,
  resume, uploads, oidc, ui) so later cards can point at it.
- No code copied from AGPL, GPL or source-available sources; ideas only, marked as such.
Tests first: none (document). Check: `grep -c '^## ' plan/REFERENCES-notes.md` equals the
source count; every entry has a `Licence:` line.
Reference: .claude/skills/reference-study, plan/REFERENCES.md
Out of scope: amending ADRs, writing docs/.
- [ ] done

### P1-C2 Architecture and ADR review (P1-2)
Worker: architect (advisor consultation run by the orchestrator)
Files: docs/architecture.md, plan/DECISIONS.md
Depends on: P1-C1
Behaviour:
- docs/architecture.md has: system context, module map (ADR-003 modules) with the
  dependency rule (domain imports no adapters; modules talk through exported domain
  interfaces only), RealtimeBus placement, and two Mermaid sequence diagrams: one REST
  request (cookie -> session -> permission check -> domain -> adapter) and one realtime
  message (POST -> commit -> NOTIFY -> fan-out -> WebSocket clients).
- ADR-001 to ADR-011 checked against the notes; each amendment is a dated entry with reason.
- One advisor consultation on the whole design; outcome recorded under "Amendments and
  advisor outcomes".
Tests first: none (document). Check: both diagrams render (`mermaid` fenced blocks parse).
Reference: plan/DECISIONS.md#adr-003-modular-monolith-pure-core, plan/REFERENCES-notes.md
Out of scope: table specs, event payloads, permission matrix (P1-C3, P1-C4).
- [ ] done

### P1-C3 Data model, workflows, permissions (P1-3, part 1)
Worker: data-workflow-designer
Files: docs/data-model.md, docs/workflows.md, docs/permissions.md
Depends on: P1-C2
Behaviour:
- data-model.md: Mermaid ER diagram, one spec per table (columns, types, nullability,
  constraints, indexes with the query each index serves), soft-delete and retention notes.
- workflows.md: state machines for session, invite, membership, message, upload. Every
  transition names its trigger, guard, owner module and emitted event (event name only).
- permissions.md: role-by-action matrix (app admin, server owner, server admin, moderator,
  member, non-member) with a stable action id per row (e.g. `channel.create`) and the column
  "route or event", plus the resolution rule (app-wide `app.*` actions for app admin only,
  then server role, deny by default; no channel overrides, no admin bypass, ADR-015) as
  numbered steps a test can follow.
- data-model.md also specs ChannelEvent and `channel.last_seq` (ADR-016) and AppSetting
  (P6-2), both proposed in docs/architecture.md#2-module-map.
Tests first: none (document). Check: every state in workflows.md is reachable and every
table in the ER diagram has a spec.
Reference: .claude/skills/data-workflow-design, plan/REFERENCES-notes.md (tags permissions, uploads)
Out of scope: Drizzle schema and migrations (Phase 2+), event payload shapes (P1-C4).
- [ ] done

### P1-C4 Events and REST catalogue (P1-3, part 2)
Worker: data-workflow-designer
Files: docs/events.md, docs/api.md
Depends on: P1-C3
Behaviour:
- events.md: envelope (type, server/channel scope, per-channel sequence number, id,
  timestamp), every event named in workflows.md with its payload fields, ordering
  guarantee, and the resume protocol (client sends last sequence per channel; server
  replays or answers RESYNC_REQUIRED past a stated window).
- api.md: one row per route: method, path, permission action id from permissions.md,
  request schema name, response schema name, error codes. Error envelope defined once.
- Schema names follow one convention (`<entity><Action>Request|Response`, `<event>Event`)
  so P1-C5 can use them verbatim.
Tests first: none (document). Check: every action id in permissions.md appears in api.md
or events.md.
Reference: docs/workflows.md, docs/permissions.md, plan/REFERENCES-notes.md (tags realtime, resume)
Out of scope: WebSocket transport implementation, rate-limit numbers (P1-C6 may add).
- [ ] done

### P1-C5 Contracts package (P1-4)
Worker: implementer
Files: packages/contracts/src/{common,errors,identity,servers,channels,messaging,files,admin,events}.ts,
packages/contracts/src/index.ts, packages/contracts/test/*.test.ts
Depends on: P1-C4
Behaviour:
- Every schema named in docs/api.md and docs/events.md exists as a zod schema with an
  inferred exported type, under the same name.
- The realtime event union is discriminated on `type`; an unknown type fails to parse.
- Request schemas reject unknown keys (strict) and enforce the length and size limits
  stated in the documents; response schemas never contain session tokens or secrets.
- Existing exports (idSchema, pageRequestSchema, healthResponseSchema) keep working.
Tests first:
- each request schema accepts a minimal valid payload and rejects a missing required field (table test)
- request schemas reject unknown keys
- text fields reject values one past the documented limit and accept the limit
- the event union parses every documented event and rejects an unknown type
- the error envelope round-trips every documented error code
Reference: docs/api.md, docs/events.md, .claude/skills/tdd-slice
Out of scope: server routes, client code, new dependencies (zod only).
- [ ] done

### P1-C6 Threat model (P1-5)
Worker: security-advisor
Files: docs/threat-model.md, plan/BACKLOG.md (new tasks only)
Depends on: P1-C4 (may run in parallel with P1-C5 and P1-C7)
Behaviour:
- STRIDE table per ADR-003 module, plus web client and OIDC providers as external actors.
- Top 15 threats ranked, each with mitigation and a backlog task id; a threat with no
  task gets a new task added to the right phase (Phase 2 to 7), marked `(from threat model)`.
- Covers at least: session fixation and theft, CSRF on cookie auth, WebSocket origin and
  auth, cross-server data leak (tenancy), upload content-type and size abuse, admin
  action audit, log injection and secret leakage.
Tests first: none (document). Check: 15 rows, every row has a task id that exists in BACKLOG.
Reference: .claude/skills/secure-defaults, docs/architecture.md, docs/api.md
Out of scope: changing ADRs (propose in return note), product code.
- [ ] done

### P1-C7 UI system, screen specs, tokens (P1-6)
Worker: frontend-designer
Files: docs/ui-system.md, docs/screens.md, apps/web/src/styles/tokens.css
Depends on: P1-C4 (may run in parallel with P1-C5 and P1-C6)
Behaviour:
- ui-system.md: tokens, type scale, spacing scale, colour palette with WCAG contrast ratio
  for every text/background pair (AA at least), focus style, component list.
- screens.md: sign-in, server rail with channel list, timeline, composer with attach,
  server settings, app admin, invite accept; each with loading, empty and error states,
  the api.md routes and events.md events it uses, and the permission action ids that
  hide or disable controls.
- tokens.css defines every token in ui-system.md as a CSS custom property, light and dark.
- No browser storage anywhere in specs (ADR-006).
Tests first: none (document + CSS). Check: every token named in ui-system.md is defined in
tokens.css (grep), and the fast gate still passes.
Reference: .claude/skills/ui-system, docs/api.md, docs/permissions.md
Out of scope: React components, routing, build changes.
- [ ] done

### P1-C8 Consistency check (P1-7)
Worker: gatekeeper
Files: plan/STATE.md (findings), fixes delegated back to the owning card's worker
Depends on: P1-C1 to P1-C7
Behaviour:
- The entity names listed at the top of this file are used identically in all docs and
  in packages/contracts.
- Every action id in permissions.md maps to a route in api.md or an event in events.md.
- Every state machine transition in workflows.md has an owner module that exists in
  architecture.md, and every emitted event exists in events.md.
- Every schema name in api.md and events.md is exported by packages/contracts.
- Every document is under 250 lines; `./scripts/gate.sh` prints GATE PASS.
Accept: findings fixed, or listed in plan/STATE.md under open questions.
Reference: .claude/skills/double-check
Out of scope: new design work.
- [ ] done
