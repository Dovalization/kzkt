---
status: accepted
date: 2026-12-13
deciders:
  - Guilherme Doval
related:
  - ADR-009
  - Phase 15
tags:
  - undo
  - workload
---

# ADR-050: A change of request classes is one undo step, with its edges

## Context

ADR-009 kept the workload out of the design. The store persists the workload, but undo does
not reverse it. A70 then made a change of the request classes write to the edges. Each new class
takes the values of the first old class on each edge, and each removed class leaves each edge.
That edge change is an undoable batch.

So Cmd-Z after a class change reversed the edges and kept the classes. The edges then named
classes that the workload did not have. The store showed this:

- A split of one class into reads and writes, then Cmd-Z: the classes stayed reads and writes,
  and the fan-out went back to `{ default: 200 }`.
- An edit of the fan-out, a split, then Cmd-Z two times: the same result, through the edit
  before the split. Each entry before a class change names the old classes.

A key for a class that is not in the workload changes the solve with no finding:

- A fan-out of 3 for absent classes only is not read, so the solve uses a fan-out of 1.
- A `carries` list that names absent classes only carries no traffic. In the probe, the
  database got 0 requests per second.

Each change of the classes goes through `setWorkload`. Three controls call it: the split from an
edge, the add and the remove in the workload panel, and the read and write mix.

## Decision

A change of the class set is one undo step. The step holds the re-key of the edges, which is a
`Command` in the log. It also holds the classes before and after the change. Undo puts the classes
back beside the inverse of the re-key, and redo puts the new classes back.

A class that is in both lists keeps its current values. Undo does not change the rate, the mix of
the classes or the traffic factor. A change with no edge to re-key gets an empty batch, so that undo
can still take the class back. The workload stays out of the design and out of its log, and only the
undo step holds the classes. The product owner chose this on 2026-12-13.

The re-key also changes the rate limit that a node states for each class (Phase 66). Each new class
gets a part of the limit of the first old class. When the old class stays, it shares that limit too.
Each part is in proportion to the entry rate of its class, so the node admits the same total. For
example, a limit of 100 that is split into reads at 65% and writes at 35% becomes 65 and 35.

Each part is rounded down to 0.01 requests a second. The last class gets the remainder, so the parts
add up to the limit exactly. A limit of 100 in three equal parts becomes 33.33, 33.33 and 33.34. A
removed class leaves the limit, and the limits of the other classes stay as they are. The same undo
step holds this change. The product owner chose this on 2026-12-13, after Phase 66.

## Consequences

- **Cmd-Z can go back across a class change, and the store keeps no key for an absent class.**
- **The undo stack holds data that is not a `Command`.** Each class step holds two lists of
  classes. Invariant 8 warns against an inverse stack. This one is for the workload only, which
  has no `Command` because it is not part of the design. The stack is in memory, as before, so
  a reload empties it.
- **The log gets an entry for each class change**, also when no edge changes. Its label names
  the change, for example "added Batch to the request classes".
- **Two other paths can still show a key for an absent class.** The commit log solves an old
  commit with the current workload, and a design file can name a class that its workload does
  not have. FORMAT §5.8 lets the file parse, and `kzkt check` reports it. The board shows no
  finding for such a key. This record does not change those paths.
- **This record does not change a branch switch, a reset to the remote or a conflict.** Each loads the
  design and its workload together from one file.

## Alternatives considered

| Option                                              | Why it lost                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------------- |
| End the undo stack at a class change                | Cmd-Z cannot go back across a class change. The product owner chose this record |
| The class set as a `Command` in the log of a design | The workload becomes part of the design, which invariant 4 and ADR-009 forbid   |
| Undo the whole workload, the rate and the mix too   | Each move of the rate or the mix becomes an edit, which ADR-009 rejected        |

## Implementation notes

- `src/design/store.ts`: `setWorkload` records the step with `DispatchOptions.requestClasses`.
  `reverseTop` puts the classes back through `buildRestoredClassSet`, and swaps the two lists on the
  step that it adds to the other stack.

## References

- ADR-009, the decision that this record supersedes in part.
- `docs/evidence/scope-product-audit.md`, A70 and A71.
