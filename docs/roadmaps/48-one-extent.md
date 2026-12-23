# Phase 48 — one extent, and the repairs that follow

**Status:** closed 2026-09-07. Five commits.

The first phase of the board-UX arc, and the one everything after it waited on. It has no
feature in it. What it does is make the board agree with itself about how much room a node
takes, so that the three phases after it can enforce rules about that room without the
board's own output breaking them.

## Why now

Two audits — `docs/evidence/scope-edge-placement.md` and `scope-node-placement.md` — found the
same shape twice from different ends. A node's drawn size was computed in three places under
three names, and they disagreed. `labelledBounds` added the label above the card;
`drawnNodeHeight` added the label and the badge row; `landingSpot` spelled the sum out
again by hand. So the picker, the layout and the grow gesture each had their own idea of
what a node occupies, and every question about keeping things apart — how far the router
routes around, how far apart an arrange puts two rows, where a grow lands — resolved
against a different number.

**The rule Phase 49 wanted could not be turned on while that was true.** "A card cannot be
dropped on another" is a claim about clearance, and a clearance rule the board's own arrange
and grow gesture violate is a rule that refuses the product's own output.

## 1. What shipped

| Commit    | Subject                                                                |
| --------- | ---------------------------------------------------------------------- |
| `2ef2490` | one name for what a node occupies, and a frame that reserves it        |
| `c7ecc1a` | a card whose half lands on the grid, and room held for the crest       |
| `bcb9c19` | a grown node lands where an arrange would have put it                  |
| `a88f44d` | the layout lands on the ladder, so an arrange applies what it computed |
| `6d1de2f` | the inside end gives up its fixed side, the outside keeps it           |

`drawnNodeBounds(position)` and `drawnNodeExtent()` are the two names, both in
`node-frame.ts`, and `nodeBounds` stays in `node-geometry.ts` as "the face". The naming
follows the codebase's own `<subject>Bounds` convention, and the pair is renamed from
`nodeHitBounds` and `drawnNodeHeight` rather than wrapped — a wrapper would have left the
old names callable and the disagreement reachable.

## 2. The extent is asymmetric, and that is the thing to know before using it

The label adds to `maxY` and the badge row to `minY`, and they are not the same size. So a
caller that rebuilds the extent as centre ± height / 2 is wrong by their difference, **at the
top edge** — which is exactly where anything cresting the card would go. `node-frame.ts`
states it at the function.

The one thing the collapse must NOT do is take the edge anchors with it. Anchoring at the
extent rather than the card was tried and reversed on the record
(`edge-anchors.ts:196-212`): it keeps a top-side edge off the node's own label, and it leaves
both endpoints floating in empty space, so the line stops short of the card at both ends and
reads as disconnected. An edge touches the card and passes BEHIND whatever decorates it.

## 3. Item 3 was deleted rather than built, and the correction is on the record

The scope said grow should test the card rather than the reach. `landingSpot` already tested
`nodeBounds` against `nodeBounds` — the card on both sides. Re-implemented four ways and
measured, card versus extent at reach 199 is identical on every starter, and item 2 does not
reduce the refusals either: `ingest.write-path` goes 11 → 13. The sentence in
`scope-node-placement.md` §4 claiming otherwise is corrected there rather than quietly dropped.

## 4. The card went 120 → 144 for its HALF, not its height

A card is centred on its coordinate, so what has to land on a grid line is the half. At 120
that was 60, which only the finest rung of the ladder divides, so a card's top and bottom
edges sat off every line the board draws. At 144 the half is 72, which two rungs divide.
`grid.ts` had recorded the old asymmetry as the reason 24 was chosen on feel rather than on
alignment.

The 24 that bought was held as `BODY.crestClearance` rather than spent on a row, because
nothing wanted a row: `HELD` and `P99` are alternatives rather than additions, so no
archetype declares more than three effective figures and a fifth row would be empty on every
card.

_(Both numbers moved again at Phase 50, which took the card to 192 and spent the 24 on the
name. The reasoning above is why 144 was not simply kept.)_

## 5. Item 4 left the phase

"A selection keeps its shape when it moves" wanted the same field Phase 49's carried card
wanted — a cumulative snapped delta on the gesture — so writing it twice was the alternative
to moving it once. It became 49.1.

Its premise then did not survive being measured, which is recorded at 49: the per-frame
snapped delta that `scope-node-placement.md` §2 blamed for a selection changing shape gives
the same answer as the replacement at every snap step. What measuring from the grab actually
buys is a landing that can be asked about before it is committed to, which is a different
reason from the one given.

## What this phase found

**Two starters were authored overlapping**, and nothing had said so. `feed.read-path` and
`ingest.write-path` put 168 between rows against a node that drew 199 tall — their names and
marks overlapped before an edge was drawn, measured at −31. Both went to 240.

**Nothing pinned that.** The corpus was re-laid by hand, twice more after this phase, and
each time the check was a person measuring. `tests/board/clearance.test.ts` gained a test asserting
it at Phase 50, after the same failure recurred and 2,336 tests passed through it.
