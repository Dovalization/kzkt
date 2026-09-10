---
status: accepted
date: 2026-09-10
deciders:
  - Guilherme Doval
related:
  - Phase 52
tags:
  - board
  - edges
---

# ADR-039: An end is yours or the board's, and a bend stays until you straighten it

## Context

ADR-037 made every edge start FIXED at both ends, at the sides the router would have given
it, so that a board somebody arranged by hand survived the next node added to it. It worked
for that. It also made "fixed" mean every end, so the mark for a fixed end marked everything,
and it left the sidecar with three states an end could be in — floating, fixed to a side, and
fixed to a port — with no one place saying what any of them meant under the next edit.

`docs/evidence/scope-edge-model.md` audited the result on 2026-09-10. Seven writers and five
clearers of `EdgeRoute`, each written in a different phase against a different default. Ten
behaviours that contradict `PLACEMENT.md`, every one reproduced by
`docs/evidence/testbeds/edge-model-probes.ts`: a pinned port lost to a free neighbour, a
preview that leaves by one side and a release that writes another, a re-point that keeps the
old card's port, a reverse that keeps the route the wrong way round, a carried pair that
loses its bend, a splice that drops the far card's pin. A reader had to hold twelve rules to
predict a line.

The bar set for the repair: _the mental model has to be simple enough that its details never
need explaining, with no surprising behaviour._ The user's own diagnosis was that the edges
"do too much automatically", and the audit sharpened it: the board does two automatic things.
It CHOOSES where an end nobody aimed should go, and it UN-CHOOSES things the reader did — a
port, a bend — when a later edit makes it think they are stale. draw.io, read from source,
does the first and never the second. Seven of the ten defects were in the un-choosing.

## Decision

> **Every end of a line is either on a port you chose, or wherever the board thinks best.**
> You choose by dropping on a dot. The board chooses when you drop on a card, and chooses
> again only when you move that card. A bend you dragged stays until you straighten it.

In the sidecar: `{ side, slot }` is **yours** and `{ side }` alone is **the board's**. The
file already said this — a dot has always written a slot and a face never has — so nothing
migrates. A board's end is re-picked only when the card it sits on moves; a chosen port is
never re-picked. `via` survives a move of one card and is translated when both cards move
together; it is cleared only by the reader straightening the edge, by an arrange that
includes it, or by a segment settle that flattens it. A waypoint left behind an end's stub by
a side change is hidden by the existing trim, not deleted.

## Consequences

- **A port you chose survives moving the card.** draw.io is the precedent, and the price is
  the one `scope-slot-control.md` §10 named: a reader who drops on a dot meaning "this side"
  rather than "this exact port" gets a port stranded on a side the card has turned away
  from, and the line goes round to reach it. The square handle is what tells them why.
- **A bend survives a move.** Reverses Phase 45's drop-on-move and `FORMAT.md` §6.1's SHOULD.
  The price is visible on any draw.io diagram: a line detouring through a point in empty
  space that meant something last week. The reader straightens it; the board does not.
- **The end-handle mark becomes rare and meaningful.** It keys on a chosen port rather than a
  held side: one end in seven on the hand-built board, the number `f3ccdf7` measured.
- **The Automatic / Manual routing preference goes.** It existed because the model could not
  decide what a move did to a route. "Yours stay, the board's follow the card" is the only mode.
- **One function decides what a release writes, and the preview calls it.** E1 and E8 hold by
  construction rather than by two implementations agreeing.
- **`keptWaypoints` stays**, because a bend that is never dropped can sit behind a stub after
  a side change, and hiding it is the honest answer while the cards are where they are.
- **Arrange is unchanged**, and is the one gesture that clears: it is the reader asking for a
  new layout.
- **P7 is accepted and stated.** A neighbour joining a side moves an untouched edge's first
  corner by one lane. That is the stub nesting's price and a routing question, not a rule.

## Alternatives considered

| Option                                            | Why it lost                                                                                                                                           |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep the three states and fix the ten defects     | Leaves twelve rules for a reader to hold, and the next writer added against them adds a thirteenth                                                    |
| Everything is a port, never re-picked             | The all-fixed column in `testbeds/stale-sides.ts`: 5664 units of line after twelve edits against 3492, half of every end pointing at where a card was |
| draw.io's model whole: floating ends, no lattice  | All-floating flips a side 16 times over one sweep of the hand-built board; the lattice is what holds ports still when a neighbour arrives             |
| Keep dropping bends on a move                     | The one un-choosing the sentence would have kept, and the one a reader cannot predict from the edit they made                                         |
| A provenance field, `{ side, by: "reader" }`      | ADR-037 measured it as floating by another name; and `slot` already IS the provenance, at no schema cost                                              |
| Release a chosen port when its card moves (today) | Undoes the one thing on the board the reader did on purpose, on the gesture least about it                                                            |

## Implementation notes

`src/board/interaction/release-route.ts` is the one function; `connect-edge.ts`,
`viewport-controls.ts` (`finishEdgeEnd`), `edge-preview.ts` and `place-node.ts` (the splice)
call it. `drag-nodes.ts` `movedRoutes` is the move rule. `side-geometry.ts` `alignedSlots`
places pins as fixed points; `edge-slots.ts` `candidateSlots` withholds a dot another edge has
chosen. `reverseEdge` in the package swaps the route's ends. `render/edge-layer.ts` keys the
square handle on `slot`.

## References

- `docs/evidence/scope-edge-model.md` — the audit, the probes, and the draw.io read.
- `docs/roadmaps/52-yours-or-the-boards.md` — the phase record.
- `docs/reference/PLACEMENT.md` — E2, E3, E7, E9, E10, E13, N3, N8 restated under this.
- ADR-037, which this supersedes: the inversion that made fixed the default, and the
  own-ends-release this keeps as "the board chooses again only when you move that card".
