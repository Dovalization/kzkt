# Phase 52 — yours or the board's

**Status:** built 2026-09-10, short of the browser check. ADR-039.

**Goal:** every function that writes `EdgeRoute` obeys one sentence. The ten behaviours in
`docs/evidence/scope-edge-model.md` become unreachable.

> Every end of a line is either on a port you chose, or wherever the board thinks best. You
> choose by dropping on a dot. The board chooses when you drop on a card, and chooses again
> only when you move that card. A bend you dragged stays until you straighten it.

## Why now

Phase 51 made fixed the default for an edge, and a hand-built board then held its shape. It
also left seven writers and five clearers of one sidecar with three fields. A different phase
wrote each one, against a different default. No document said what an end is.

The audit found ten defects. In seven of them, the board removed a choice that the reader
made. The user set the bar for the repair: a mental model that nobody has to explain, with
no surprises.

## Decisions taken on the way in

1. **Two states.** A `slot` in the route means yours. A `side` alone means the board's. The
   schema does not change.
2. **A bend survives a move.** The rule is draw.io's rule. It reverses Phase 45 and
   `FORMAT.md` §6.1.
3. **P8 stays hidden.** After a side change, a waypoint can sit behind a stub. The drawing
   hides it. The document keeps it. `keptWaypoints` stays.
4. **Arrange continues to clear routes.** Arrange is the one gesture that does, because
   the reader asked for a new layout.

Three things are out of scope. P7 is the 12-unit corner move that the stub nesting causes,
and E5 now states it. A pull does not name its start port. If it did, every pull would pin
the source at the centre port, and rule 51.2 measured that out. `facing`, the lattice,
`clearTurns` and the lanes do not change.

## The steps

| Step | Subject                                                                                | Status |
| ---- | -------------------------------------------------------------------------------------- | ------ |
| 0    | The picker repair and the audit, committed                                             | done   |
| 1    | ADR-039, and the docs that state the model                                             | done   |
| 2    | `reverseEdge` swaps the route (P4)                                                     | done   |
| 3    | Pins are fixed points, and a pinned dot is not offered (P1, P9)                        | done   |
| 4    | One function decides what a release writes, and the preview calls it (P2, P3, P6, P10) | done   |
| 5    | The move rule: the board's ends move, pins and bends stay (P5). The preference goes.   | done   |
| 6    | The mark and the panel say which end is which                                          | done   |
| 7    | Leftovers: one bend predicate, dead fields, stale docstrings                           | done   |

## What the build found

- **The one release function lives on the pure side.** The plan put `release-route.ts` in
  `interaction/`. The ESLint fence does not let `edge-preview.ts` import from there, so
  the file is `src/board/release-route.ts`. The preview and the releases import it from
  one place.
- **Over open board the preview writes no route.** There is no card to choose a side
  against, so both ends of a new edge are the router's until the end finds a card. The
  release then writes the board's picks for both. Before, the preview fixed the source
  end at the side of the dot the drag started from, and the release did not (P2).
- **The board settings popover went whole.** It held one setting, the routing
  preference. With no setting left, an empty popover is worse than none.
- **A face drop on the same card hands a pin to the board.** The sentence says "the board
  chooses when you drop on a card", and a card's face is the one place a reader can say
  "you choose" for one end without the menu. A drop back on the pin's own dot writes
  nothing, which is how an abandoned drag stays an abandoned drag.
