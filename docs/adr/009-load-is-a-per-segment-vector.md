---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
tags:
  - engine
  - solver
---

# ADR-009: Load propagates as a per-segment vector, from the first commit

## Context

A workload has more than one kind of traffic. A read and a write cost different amounts,
take different paths, and saturate different things.

A solver can carry one number per edge, or one number per segment per edge.

## Decision

Carry a vector, keyed by segment, from the first commit.

## Consequences

- **This is the one retrofit that touches every line of the solver.** Scalar to vector is
  not a local change. It was decided before there was a solver to change, for that reason
  alone.
- **Three collapses were only ever correct with one segment.** All three had to go when
  the second one arrived:

  - a cache absorbing writes
  - `mergeBySegment` dropping a uniform scalar
  - Little's Law pairing the total served rate with the worst segment's wait

- **`Edge.carries` becomes expressible**, so an edge can decline a segment.
- **A rule can key on `TrafficSegment.kind` rather than a segment's name**, which is what
  makes `cache.on-write-path` correct. A rule spelling `carries: "write"` would miss
  `writes` and `mutations`.

## Alternatives considered

| Option                               | Why it lost                                                                                         |
| ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| One scalar per edge, vectorise later | The retrofit touches every line of the solver, and there is no cheaper moment than the first commit |
| One solve per segment, summed        | The segments share capacity. Solving them apart and adding cannot see the contention                |

## References

- Invariant 2 in `CLAUDE.md`.
