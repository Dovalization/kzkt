# Phase 52 — yours or the board's

**Status:** open, 2026-09-10. ADR-039.

**Goal:** every writer of `EdgeRoute` says one sentence, and the ten behaviours
`docs/evidence/scope-edge-model.md` reproduced stop being reachable.

> Every end of a line is either on a port you chose, or wherever the board thinks best. You
> choose by dropping on a dot. The board chooses when you drop on a card, and chooses again
> only when you move that card. A bend you dragged stays until you straighten it.

## Why now

Phase 51 inverted the edge default to fixed and it held a hand-built board together. It also
left seven writers and five clearers of one three-field sidecar, each written against a
different default, and no one statement of what an end is. The audit found ten defects, seven
of them in the board un-choosing something the reader did. The bar set for the repair: a
mental model that never needs its details explained, with no surprising behaviour.

## Decisions taken on the way in

1. **Two states.** `slot` present is yours; `side` alone is the board's. No schema change.
2. **A bend outlives a move.** draw.io's rule; reverses Phase 45 and `FORMAT.md` §6.1.
3. **P8 stays hidden.** A waypoint behind a stub after a side change is trimmed from the
   drawing, not from the document. `keptWaypoints` stays.
4. **Arrange keeps clearing.** The one gesture that does, because it is asked for.

Out of scope, on purpose: P7 (the nesting's 12-unit corner, stated in E5), a pull naming
its start port (every pull would pin the source at the centre port — the fixed-pull rule
51.2 measured out), and any change to `facing`, the lattice, `clearTurns` or the lanes.

## The steps

| Step | Subject                                                                                 | Status |
| ---- | --------------------------------------------------------------------------------------- | ------ |
| 0    | The picker repair and the audit, committed                                              | done   |
| 1    | ADR-039, and the docs that state the model                                              |        |
| 2    | `reverseEdge` swaps the route (P4)                                                      |        |
| 3    | Pins are fixed points; a chosen dot is not offered (P1, P9)                             |        |
| 4    | One function decides what a release writes; the preview calls it (P2, P3, P6, P10)      |        |
| 5    | The move rule: the board's ends re-pick, yours and bends stay (P5); the preference goes |        |
| 6    | The mark and the panel say which is which                                               |        |
| 7    | Leftovers: one bend predicate, dead fields, stale docstrings                            |        |

## What the build found

_(filled in as the steps land)_
