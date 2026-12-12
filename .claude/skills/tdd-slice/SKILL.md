---
name: tdd-slice
description: Test-first rules and the coverage policy for Chatlab. Use whenever writing tests or code that tests must cover.
---

# Test first

## The loop
1. Write one failing test for one behaviour on the card. Run it and see it fail for the
   right reason.
2. Write the least code that passes.
3. Tidy while green. Repeat.

## What a good test looks like
- The name states behaviour: `refuses an expired invite`, not `test acceptInvite 2`.
- Arrange, act, assert, in that order, with one reason to fail.
- It asserts something a caller or user would notice: a return value, a stored row, an
  emitted event, a response status and body.
- Table tests for rule matrices (permissions, state transitions, validation).
- Each test sets up its own data and leaves nothing behind.

## What to test against
- Pure domain functions: plain unit tests, no mocks.
- Adapters and routes: real PostgreSQL from `./scripts/dev.sh`, each test file in its own
  schema or transaction.
- Outside systems (identity provider, object store): a fake at the adapter boundary for
  unit tests, plus at least one integration test against the dev container.
- Do not mock code this repository owns.
- Time, randomness and ids are injected so tests are deterministic.

## Coverage policy
- 95% lines, branches and functions per package, enforced in the test config.
- Coverage is evidence that behaviour is tested, never the goal itself.

Forbidden:
- Lowering a threshold or adding a source file to the coverage exclude list. Only
  generated code, type-only files, config files and the process entry point may be
  excluded, each with a one-line reason next to the exclusion.
- Ignore comments without a reason on the same line.
- Tests with no assertion, tests that only take a snapshot of logic output, tests that
  call code just to execute it.
- Deleting or skipping a failing test to get a pass.

## Speed
- Run the smallest set of tests that proves the change, then the package suite once.
- Keep the whole suite under a few minutes; at most 3 workers.
