---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
tags:
  - schema
  - solver
---

# ADR-011: Design params are sparse, and the workload is not part of the design

## Context

Two questions about what a saved design holds.

The first: when a node uses a registry default, does the document store that default? The
second: is the traffic a design runs under part of the design, or an input to the run?

## Decision

**Params are sparse.** A design stores only what somebody touched. Never write a resolved
default into a design.

**The workload is not part of the design.** It is a pinned input to `solve()`.

## Consequences

- **A registry change reaches every design that never overrode the value.** That is the
  point. A design holding a copy of last year's default is a design that silently stopped
  tracking the registry.
- **The diff stays meaningful.** A document that writes defaults produces a diff full of
  changes nobody made.
- **One design can be run under many workloads**, and the traffic slider is not an edit.
  Run history compares answers rather than documents.
- **The workload is persisted but not undoable**, which is the visible consequence: it
  belongs to the run rather than to the document.

## Alternatives considered

| Option                                     | Why it lost                                                            |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| Resolve defaults into the document on save | The design stops tracking the registry, silently                       |
| The workload as a field on the design      | Moving the traffic slider becomes an edit, and undo has to model it    |
| The workload as a separate saved document  | Correct and premature. A pinned input needs no identity of its own yet |

## References

- Invariants 3 and 4 in `CLAUDE.md`.
