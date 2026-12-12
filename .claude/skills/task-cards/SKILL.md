---
name: task-cards
description: Format and sizing rules for the execution plan of a phase. Use when writing or reviewing plan/cards/phase-N.md.
---

# Task cards

A card is an order a worker can carry out without asking questions and without reading
the rest of the plan.

## Format

```markdown
### P3-C2 Invite acceptance
Worker: implementer
Files: apps/server/src/servers/domain/invite.ts, .../adapters/invite-repo.ts, .../http/invites.ts
Depends on: P3-C1
Behaviour:
- Accepting a valid invite adds the user as member and increments uses.
- An expired, revoked or exhausted invite is refused with error code INVITE_UNUSABLE.
- Accepting twice does not create a second membership.
Tests first:
- invite.accept adds membership for a valid invite
- invite.accept refuses expired / revoked / exhausted invites (table test)
- invite.accept is idempotent for an existing member
Reference: docs/workflows.md#invite, plan/REFERENCES-notes.md#permissions
Out of scope: invite management screens (P3-C6)
- [ ] done
```

## Rules
- At most 8 cards per phase. If the phase needs more, merge small ones.
- One card is one worker run: roughly 300 changed lines or fewer, including tests.
- Order: contracts, then pure domain logic, then adapters, then routes, then screens,
  then cross-module tests.
- "Behaviour" lines are statements a test can prove. No vague words such as "robust".
- "Tests first" names tests by behaviour, not by function name.
- Point to documents and notes by path and anchor. Never paste their content.
- Every card that adds a route names the permission it requires.
- Every card that changes the schema goes to the data-workflow-designer first.
- State what is out of scope so the worker does not wander.
