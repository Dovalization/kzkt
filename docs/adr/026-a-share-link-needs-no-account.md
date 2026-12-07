---
status: superseded
superseded_by: "ADR-042"
date: 2026-08-07
deciders:
  - Guilherme Doval
related:
  - Phase 9
tags:
  - auth
  - product
---

# ADR-026: A share link opens without an account, and forking needs one

## Context

ADR-003 removed the signed-out canvas on the same day. That raises an obvious question
about the one thing designed to reach a stranger: does a share link still work for somebody
with no account?

## Decision

Viewing works. Forking a shared design into your own account is the action that requires
signing in.

## Consequences

- **Decoding a `ShareBundle` is a pure client-side operation with no database read**, which
  is what it was designed to be. The gate has nothing to gate.
- **It is the one hole in ADR-003 that costs nothing**, because a viewer with no account
  gets a document and no storage.
- **It anticipates ADR-017 by two weeks.** Discovery is public, use is not, and a link
  somebody can open is the same argument as a video somebody can watch.
- **Not built.** The decision is recorded for whenever it is.

## Alternatives considered

| Option                                   | Why it lost                                                                  |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| A share link requires an account         | Makes the one artefact designed to reach a stranger useless for reaching one |
| Viewing and forking both work signed out | A fork needs somewhere to put the design, and that is an account             |
