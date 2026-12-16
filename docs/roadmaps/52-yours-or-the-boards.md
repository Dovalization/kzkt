# Phase 52 — yours or the board's

**Status:** closed 2026-09-10. ADR-039.

**Goal:** every function that writes `EdgeRoute` obeys one sentence. The ten behaviours in
`docs/evidence/scope-edge-model.md` become unreachable.

> Every end of a line is either on a port you chose, or wherever the board thinks best. You
> choose by dropping on a dot. The board chooses when you drop on a card, and chooses again
> only when you move that card. A bend you dragged stays until you straighten it.

## Why now

Phase 51 made fixed the default for an edge, and a hand-built board then held its shape. It
also left seven writers and five clearers of one sidecar with three fields. A different phase
wrote each one, against a different default. No document said what an end is.

The audit found ten defects. In seven of them, the board removed a choice that the user
made. The product owner set the bar for the repair: a mental model that nobody has to explain, with
no surprises.

## Decisions taken on the way in

1. **Two states.** A `slot` in the route means yours. A `side` alone means the board's. The
   schema does not change.
2. **A bend survives a move.** The rule is draw.io's rule. It reverses Phase 45 and
   `FORMAT.md` §6.1.
3. **P8 stays hidden.** After a side change, a waypoint can sit behind a stub. The drawing
   hides it. The document keeps it. `keptWaypoints` stays.
4. **Arrange continues to clear routes.** Arrange is the one gesture that does, because
   the user asked for a new layout.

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
| 8    | The browser check, and the fixes it asked for                                          | done   |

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
  chooses when you drop on a card", and a card's face is the one place a user can say
  "you choose" for one end without the menu. A drop back on the pin's own dot writes
  nothing, which is how an abandoned drag stays an abandoned drag.

## The browser check

The check ran on `placement-testbed?targets=4` on 2026-09-10. Scripted pointer events drove
each gesture on four new cards, and the design store gave the route after each release.
Screenshots gave the drawing. Undo returned the testbed to its first state after each pass.

| #   | Gesture                                      | Result                                                                                         |
| --- | -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | Pull from a top dot onto a card to the right | The release wrote the board's sides. Over the face, the preview drew to the pointer. F6.       |
| 2   | Pick up an end and watch the far end         | A held `to` end drew a short line near the pointer, with no connection to the far end. F7.     |
| 3   | Re-point onto a face                         | The end took the board's side for the new card. Nothing from the old card stayed.              |
| 4   | Drop on a pinned dot                         | The card did not offer that dot. The drop took the next dot.                                   |
| 5   | Drag a card away from a chosen port          | Both pins stayed, and the lines went round.                                                    |
| 6   | Drag one card of a bent edge                 | The bend stayed where it was.                                                                  |
| 7   | Carry both cards of a bent edge              | The bend moved with the cards.                                                                 |
| 8   | Reverse an edge from the panel               | No control dispatched `reverseEdge`. F3.                                                       |
| 9   | Splice a card onto a bent edge               | The bend went, and the pin on the far card stayed.                                             |
| 10  | Arrange                                      | The cards got a new layout, and the routes cleared. Two cards landed on a card outside it. F5. |

## What the browser check found

- **F1. A deleted edge left its route.** `removeEdge` and the cascade in `removeNode` did
  not remove `routes[edgeId]`, and the format writes each entry. The testbed holds seven such
  entries.

  Fixed in the commands, `d586ea2`. Undo puts the route back with the edge. A file that
  already holds such an entry keeps it when the app opens and saves the file. Then a save
  changes nothing that nobody changed. `kzkt fmt` removes it, `ee650bf`.

- **F2. A move deleted the board's side, so the end floated.** The next move of the other
  card then chose that end again, which E2 rules out. The product owner chose to write the side.
  Fixed, `e03b966`.

  `stale-sides.ts` measured twelve edits on six boards. A foreign flip is an end that
  changes side when its own card does not move. Today's rule gave 2 to 5 foreign flips on
  each board. A written side gave none, at 7% to 31% more line on five boards.

- **F3. No control reversed an edge.** Step 2 fixed `reverseEdge`, but nothing in the app
  dispatched it. The menu of a selected edge offers Reverse direction. Fixed, `740018b`.
- **F4. The lists of bend clearers left out the splice.** N3 says that a splice drops the
  bend. E9 and ADR-039 name the splice now. Fixed in this record.
- **F5. Arrange put a card on a card outside the selection.** `arrangeByFlow` moved the
  result to the old centre of the selection. Nothing checked the other cards against N4.

  Fixed, `d5c4b7b`. The arrange moves the laid-out block to the nearest clear place, and moves
  no card outside the selection. If no place within thirty grid steps is clear, it refuses and
  says why. `scope-arrange-overlap.md` priced the three repairs.

- **F6. The preview treated the face of a card as open board.** It drew the line to the
  pointer, and the release attached the end at the port that the board chose. The line
  jumped on release. `landingUnder` returns the card for a face now. Fixed, `c170f88`.
- **F7. A held `to` end drew from the wrong end.** `aimingState` used the `to` point for
  each held end. For a held `to` end, that point is the loose end. Fixed, `275223c`. The
  defect came from `bfe9436`, before this phase.
- **F8. An edge with no route entry floated.** Arrange and Reset route removed the entry, and a
  starter has none. Such an edge followed the moves of the other card until a drop wrote an
  end. E12 says that a reset edge behaves like an untouched one, but the board writes the sides
  of an untouched edge.

  Fixed for Reset route and arrange, `7ee500a`, and for a move, `c3d55fd`. A move writes the
  board's side for an end with no entry. Opening a design writes nothing, so the edges of a starter settle when the user moves their cards.

- **F9. Align, distribute and the room a splice makes skipped the move rule.** They moved
  cards with `movesTo` and `moveTo`, so a card kept the sides that the board chose for its old
  position. The line then went the long way round.

  Fixed, `565d882`. All three call `nodeDragCommands` now. When two cards move by different
  amounts, the board chooses its ends on both cards again, and the bend stays where it is.

The grid step moved to a Board settings popover in the top bar, at the request of the product owner
(`0a74ace`). The popover that step 5 removed came back with one setting. That setting is
not about routes.

## The second browser check

The second check ran on 2026-09-10, after the fixes for F1, F8 and F9. It used the same
testbed, four new cards and the same tools. Undo returned the testbed to its first state
after the pass.

| Check                                         | Result                                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Align left edges, with D right of A and below | The board chose the end on D again (top). The end on A kept its side (right).              |
| Reset route on an edge with a pin and a bend  | The board wrote its own sides (bottom and top). The pin and the bend went.                 |
| Even gaps, left to right                      | D moved, and the board chose its ends on D again. The sides stayed the same.               |
| Arrange by flow on four cards                 | The board wrote the sides of each edge for the new layout.                                 |
| Drag one card after the arrange               | The board chose the end on the moved card again. The end on the other card held (E2).      |
| Splice a card between two arranged cards      | The splice moved the two cards away from each other. The end on a moved card changed (F9). |
| Delete an edge, then undo                     | The route went with the edge, and undo returned both (F1).                                 |
| Delete a card, then undo                      | The routes of its edges went with it, and undo returned them (F1).                         |

The check found no new defect. The arrange put Card B against the Cache card, which is F5. F5 is still open.

## Commits

| Commit    | Subject                                                             |
| --------- | ------------------------------------------------------------------- |
| `41a947a` | Step 0: the picker is told which card offers its ports              |
| `631e53a` | Step 0: the audit, with ten probes                                  |
| `35b1d7b` | Step 1: ADR-039                                                     |
| `6f8225c` | Step 2: reversing an edge swaps the ends of its route               |
| `f116252` | Step 1: the record and the stories in Simplified Technical English  |
| `c8cd38f` | Step 3: a pin is a fixed point                                      |
| `a64f9a9` | Step 4: one function decides what a release writes                  |
| `7e59db1` | Step 5: a move chooses the board's ends again on the moved card     |
| `e1dc28b` | Step 5: the walk back onto a stub closes on the other axis          |
| `eae05af` | Step 6: the square handle marks a chosen port                       |
| `d4fbe34` | Step 7: one bend predicate, and the leftovers go                    |
| `0a74ace` | The grid step moves to Board settings                               |
| `275223c` | F7: a held `to` end draws from the end that stayed put              |
| `c170f88` | F6: a line over the face of a card previews what the release writes |
| `740018b` | F3: an edge reverses from its menu                                  |
| `eaaac8a` | F2: `stale-sides.ts` measures a written side                        |
| `e03b966` | F2: a move writes the new side of the board                         |
| `d78ff94` | The close-out: the browser check, and F1 to F8                      |
| `781de45` | One comparison says whether two routes say the same thing           |
| `7ee500a` | F8: reset and arrange write the board's sides                       |
| `cbf92b8` | F8: the docs                                                        |
| `d586ea2` | F1: deleting an edge deletes its route                              |
| `565d882` | F9: align, distribute and a splice move cards the way a drag does   |
| `2ad21af` | F1 and F9: the docs                                                 |
| `7a6b70b` | The second browser check                                            |
| `d9110ca` | F5: `arrange-overlap.ts` prices three repairs                       |
| `c3d55fd` | F8: a move writes the side for an end with no entry                 |
| `d5c4b7b` | F5: an arrange moves the block to the nearest clear place           |
| `ee650bf` | F1: `kzkt fmt` removes a route that names no edge                   |
