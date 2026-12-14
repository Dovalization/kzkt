---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
  - Phase 15
tags:
  - schema
  - solver
  - undo
---

# ADR-009: What a design is, and how it changes

## Context

Four questions about the document, all answered in one Phase 0 session, because each one
constrains the others.

1. Does an edge carry one load figure, or one per kind of traffic?
2. When a node uses a registry default, does the document store that default?
3. Is the traffic a design runs under part of the design?
4. How does an edit reach the document?

## Decision

**Load propagates as a per-segment vector**, from the first commit.

**Params are sparse.** A design stores only what somebody touched. Never write a resolved
default into a design.

**The workload is not part of the design.** It is a pinned input to `solve()`.

**Every mutation is a serialisable `Command`.** Undo, the design diff and run history read
one mechanism.

**Zod parses everything that enters the process**, and stops at the solver's output. Below
`simulation/output.ts` nothing is ever parsed, so those stay plain interfaces.

## Consequences

- **Scalar to vector is the one retrofit that touches every line of the solver**, which is
  why it was decided before there was a solver. Three collapses that were only correct with
  one segment had to go when the second arrived:

  - a cache absorbing writes
  - `mergeBySegment` dropping a uniform scalar
  - Little's Law pairing the total served rate with the worst segment's wait

- **A rule keys on `TrafficSegment.kind`, never on a segment's name.** `id` is an open set,
  so a rule spelling `carries: "write"` misses `writes` and `mutations`. `Edge.carries`
  becomes expressible at the same time, so an edge can decline a segment.
- **A registry change reaches every design that never overrode the value.** A design holding
  a copy of last year's default is one that silently stopped tracking the registry. It also
  keeps the diff meaningful: a document that writes defaults produces a diff full of changes
  nobody made.
- **One design runs under many workloads**, and the traffic slider is not an edit. The
  workload is persisted but not undoable, which is that decision made visible.
- **An ad-hoc inverse stack buys undo and then two rewrites.** That was written before undo,
  the diff or history existed, and all three arrived. Undo became an inverse command at
  Phase 15, so an undo is itself in the history.
- **Commands are small** — 81 to 314 bytes — so ten thousand edits is about five megabytes.
  Storage was never the constraint, and the history's planned length bound was dropped.
- **A plain interface erases at build time**, which keeps the solver free of a runtime
  import on its hottest path. A rule the shape cannot express belongs on the schema as a
  check, so it fails at load rather than in CI.

## Alternatives considered

| Option                                     | Why it lost                                                                                         |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| One scalar per edge, vectorise later       | The retrofit touches every line of the solver, and there is no cheaper moment than the first commit |
| Resolve defaults into the document on save | The design stops tracking the registry, silently                                                    |
| The workload as a field on the design      | Moving the traffic slider becomes an edit, and undo has to model it                                 |
| An inverse-operation stack for undo        | Buys undo, then a rewrite for the diff and another for history                                      |
| Zod everywhere, output included            | A runtime parse per node per solve, on the hot path, for data nothing outside the process produced  |

## References

- Superseded in part by ADR-050. A change of the request classes is one undo step with its
  edges. The rate and the traffic slider stay out of undo.
- Invariants 2, 3, 4 and 8 in `CLAUDE.md` state these as rules.
