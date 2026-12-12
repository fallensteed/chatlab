---
name: clean-code
description: Readability rules and the simplify checklist for Chatlab code. Use when writing, reviewing or simplifying any TypeScript in this repository.
---

# Code a person can read

The reader is a maintainer who has never seen this code and has no AI at hand.

## Shape
- A module does one thing; its file name says what.
- `domain/` is pure: data in, data out, no I/O, no clock, no framework types.
  `adapters/` does I/O. `http/` translates requests to domain calls. Domain never imports
  the other two.
- Functions are 40 lines or fewer with cognitive complexity 10 or less. Split by naming
  the steps.
- Return early for the unusual cases; keep the main path unindented.
- No nested ternaries, no boolean parameters that switch behaviour, no hidden globals.

## Names
- Say what a thing is or does in the domain's words: `acceptInvite`, `unreadCount`.
- No abbreviations except the universal ones (id, url, http).
- Booleans read as statements: `isExpired`, `canPost`.
- One word per concept across the code base; use the names in `packages/contracts`.

## Types and errors
- No `any`, no non-null `!`, no type assertions except at a validated boundary.
- Explicit types on exported functions. Named exports only.
- Expected failures are typed results or typed error classes with a stable code. Never
  throw strings. Never swallow an error; handle it or let it rise.
- Validate at the edge with the zod schema; trust types inside.

## Comments and constants
- A comment says why, or warns. If it says what, rename instead.
- Each exported function has a one-line doc comment.
- No magic numbers or strings: name them once.

## Restraint
- No abstraction until the third use. No options nobody asked for.
- Prefer the platform and the standard library over a new dependency.
- Delete dead code, unused exports and commented-out code.

## Simplify checklist
1. Can any function, file or parameter be deleted?
2. Is anything written twice that should be written once?
3. Does any function do two jobs?
4. Would a newcomer need a comment here? Rename until not.
5. Is there a clever line that a plain one would replace?
6. Is any layer just passing calls through?
7. Do error paths read as clearly as the main path?
