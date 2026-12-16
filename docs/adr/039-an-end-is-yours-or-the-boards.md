---
status: accepted
supersedes: "ADR-037"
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

ADR-037 made every new edge fixed at both ends. The router chose the two sides and the board
wrote them down. A board that a person arranged by hand then survived the next card. That
part worked.

It also made "fixed" apply to every end. The mark for a fixed end marked every end, so it
marked nothing. An end could then be in one of three states: floating, fixed to a side, or
fixed to a port. No document said what each state does under the next edit.

`docs/evidence/scope-edge-model.md` audited the result on 2026-09-10. Seven functions write
`EdgeRoute` and five clear it. A different phase wrote each one, against a different default.
Ten behaviours contradict `PLACEMENT.md`, and `docs/evidence/testbeds/edge-model-probes.ts`
reproduces each one. A user had to know twelve rules to predict one line.

Six of the ten, as examples:

- A free neighbour takes a pinned port.
- The preview leaves by one side and the release writes another.
- A re-point keeps the port of the old card.
- A reverse keeps the route the wrong way round.
- A carried pair loses its bend.
- A splice drops the pin on the far card.

The product owner set the bar for the repair. The mental model must be simple enough that
nobody has to explain its details, and it must not surprise the user. The product owner's own
diagnosis was that the edges "do too much automatically".

The audit made that diagnosis precise. The board does two automatic things. It chooses where
an end goes when nobody aimed it. It also removes choices the user made, such as a port or a
bend, when a later edit makes it think they are stale. draw.io does the first and never the
second. Seven of the ten defects were in the second.

## Decision

> **Every end of a line is either on a port you chose, or wherever the board thinks best.**
> You choose by dropping on a dot. The board chooses when you drop on a card, and chooses
> again only when you move that card. A bend you dragged stays until you straighten it.

In the sidecar, `{ side, slot }` is **yours** and `{ side }` alone is **the board's**. The file
already made this distinction. A dot always wrote a slot and a face never wrote one. No
migration is necessary.

The board chooses a board's end again when the card under that end moves, and writes the new
side down. The side then holds when the other card moves. The board never chooses a pin again.
_(The first build deleted the side, so the end floated. The browser check found this. See F2
in the Phase 52 record.)_

A bend survives a move of one card. When both cards move together by the same amount, the bend
moves with them. When they move by different amounts, the bend stays where it is.

Four actions clear a bend. The user straightens the edge, arranges a selection that
includes it, or splices a card onto it. A segment settle that finds no turn there also
clears the bend. _(The splice was missing from this list until the browser check. N3 said it from the start.)_

If a side change puts a waypoint behind the
stub, the drawing hides that waypoint, and the document keeps it.

## Consequences

- **A pin survives a move of its card.** draw.io does the same. The price is the one that
  `scope-slot-control.md` §10 named. A user can drop on a dot and mean "this side". The
  pin then stays on a side that the card turned away from, and the line goes round to reach
  it. The square handle tells them why.
- **A bend survives a move.** The new rule reverses the drop-on-move rule from Phase 45 and
  the SHOULD in `FORMAT.md` §6.1. draw.io diagrams show the price. A line can go through a point in
  empty space that meant something last week. The user straightens it. The board does not.
- **The end-handle mark becomes rare and useful.** It marks a pin, not a fixed side. On the
  hand-built board, one end in seven has a pin. `848a749` measured that number.
- **The Automatic / Manual routing preference goes.** It existed because the model could not
  say what a move does to a route. The model now says it. "Yours stay, the board's follow the
  card" is the one mode.
- **One function decides what a release writes, and the preview calls it.** E1 and E8 hold
  by construction. Two implementations no longer have to agree.
- **`keptWaypoints` stays.** The board never drops a bend, so a side change can put a
  waypoint behind a stub. The drawing hides that waypoint until the cards move.
- **Arrange clears pins and bends, and writes the board's sides.** It clears them because the
  user asked for a new layout. It writes the sides that the board chooses for that layout.
  _(It removed the route until 2026-09-10, and the edge then floated. F8 in the Phase 52
  record.)_
- **P7 stays, and the docs say so.** When a new edge joins a side, the first corner of an
  edge already on that side can move by one lane. The stub nesting causes the move. The
  nesting is a routing question, not a rule.

## Alternatives considered

| Option                                           | Why it lost                                                                                                                                     |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep the three states and fix the ten defects    | The user keeps twelve rules. The next writer adds a thirteenth.                                                                                 |
| Every end is a port, never chosen again          | The all-fixed column in `testbeds/stale-sides.ts`: 5664 units of line after twelve edits, against 3492. Half the ends point at an old position. |
| draw.io's model whole: floating ends, no lattice | All-floating flips a side 16 times in one sweep of the hand-built board. The lattice is what holds ports still when a neighbour arrives.        |
| Keep the drop-on-move rule for bends             | It is the one automatic removal the sentence would keep. The user cannot predict it from the edit they made.                                    |
| A provenance field, `{ side, by: "user" }`       | ADR-037 measured it as floating with a different name. `slot` already records who chose, at no schema cost.                                     |
| Release a pin when its card moves (today)        | It removes the one thing the user did on purpose, on a gesture that is not about it.                                                            |

## Implementation notes

`src/board/release-route.ts` is the one function. `connect-edge.ts`,
`viewport-controls.ts` (`finishEdgeEnd`), `edge-preview.ts` and `place-node.ts` (the splice)
call it. `drag-nodes.ts` `movedRoutes` is the move rule. A drag, a nudge, an align, a distribute and the
room a splice makes all call it.

`side-geometry.ts` `alignedSlots` places pins as fixed points. `edge-slots.ts`
`candidateSlots` does not offer a dot that another edge pinned. `reverseEdge` in the package
swaps the two ends of the route, and the menu of a selected edge dispatches it. `render/edge-layer.ts` draws the square handle for a `slot`.

## References

- `docs/evidence/scope-edge-model.md` — the audit, the probes, and the read of draw.io.
- `docs/roadmaps/52-yours-or-the-boards.md` — the phase record.
- `docs/reference/PLACEMENT.md` — E2, E3, E7, E9, E10, E13, N3 and N8, restated under this record.
- ADR-037, which this record supersedes. It made fixed the default. It also released the
  moved card's own ends, and this record keeps that rule as "the board chooses again when
  you move that card". The board also writes the new side down.
