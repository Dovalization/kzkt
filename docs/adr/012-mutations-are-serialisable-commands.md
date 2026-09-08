---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
  - Phase 15
  - Phase 16
tags:
  - architecture
  - undo
---

# ADR-012: All mutations are serialisable commands

## Context

Undo, the design diff and run history look like three features. Each needs to know what
changed.

An editor can give each of them its own machinery:

- an inverse-operation stack for undo
- a structural comparison for the diff
- a log for history

## Decision

Every mutation is a serialisable `Command`. Undo, diff and run history read the same
mechanism.

## Consequences

- **An ad-hoc inverse stack buys undo and then two rewrites.** That is the whole argument,
  and it was stated before any of the three existed.
- **Undo became an inverse command at Phase 15**, which is a `Command` like any other, so
  an undo is itself in the history.
- **The history is authored and revertible at Phase 16.** An owner revert is an ordinary
  command, so reverting a revert needs no special case.
- **Commands are small.** They measure 81 to 314 bytes, so ten thousand edits is about five
  megabytes. Storage was never the constraint. The history's planned length bound was
  dropped.
- **A batch is one undo.** Half an insertion is not a state anybody can reach.

## Alternatives considered

| Option                                | Why it lost                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| An inverse-operation stack for undo   | Buys undo, then a rewrite for the diff and another for history               |
| A structural diff of before and after | Cannot say what somebody meant, only what moved. An undo built on it guesses |
| Event sourcing with snapshots only    | The same mechanism, with the intent thrown away                              |

## References

- Invariant 8 in `CLAUDE.md`.
