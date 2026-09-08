---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
  - Phase 47
tags:
  - registry
  - product
---

# ADR-013: `accepts` ranks, and never forbids

## Context

The registry knows which components usually connect to which. `accepts` holds that opinion.

An editor can use such an opinion two ways. It can sort the menu, or it can refuse the
connection.

## Decision

`accepts` sorts the insertion menu. It must not block a connection. A questionable topology
gets a rule finding, not a hard stop.

## Consequences

- **A gate contradicts "every design is always simulable".** A board you cannot finish
  drawing is a board you cannot run. Incompleteness lowers confidence, never availability.
- **The registry's opinion is a default, and a fixed one.** It cannot know what somebody is
  modelling. A rule finding says the same thing and leaves the choice with the reader.
- **It survived the palette.** Phase 47's armed palette lists everything in two groups,
  `Suggested` and `Everything else`, and both are selectable.
- **Ranking beat it on its own ground.** A count of what somebody has inserted from this
  archetype ranks above `accepts` from the second insertion. A habit transfers, and a
  registry opinion is fixed.

## Alternatives considered

| Option                               | Why it lost                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| Forbid an unlisted connection        | Contradicts always-simulable, and the registry cannot know what somebody models |
| Warn on drop, then allow             | A dialog for something the findings list already says, once, quietly            |
| Hide unlisted components in the menu | A filter is a gate that also hides the evidence                                 |

## References

- Invariant 7 in `CLAUDE.md`.
