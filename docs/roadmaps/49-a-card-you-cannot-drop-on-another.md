# Phase 49 — a card you cannot drop on another

**Status:** closed 2026-09-08. Eight commits.

Every position on the board was legal, including on top of something else. This phase makes
overlap impossible to CREATE, refuses at the gesture rather than tidying up after it, and
does it without ever taking a card out of the reader's hand.

## Why now

**Depends on Phase 48.** A clearance rule the board's own arrange and grow gesture violate
cannot be turned on, and 48's items 2, 5 and 7 are what made the board's own output pass.
Measured against every starter — authored, laid and arranged — the worst clearance anywhere
was 41 units against a 24 margin, and none of the 71 grow landings the corpus offers is
refused.

## 1. What shipped

| Commit    | Subject                                                                       |
| --------- | ----------------------------------------------------------------------------- |
| `bcee98e` | the clearance rule N4 refuses a landing with                                  |
| `98ed8b3` | a carry measures its travel from the grab                                     |
| `55039a2` | the palette drop and the grow click obey N4                                   |
| `2976f70` | the ghost reads red where the card cannot go                                  |
| `61aa185` | a splice makes room, which is P1's only exception                             |
| `ac6991f` | Escape ends a carry and writes nothing                                        |
| `e5768d7` | a carried card writes nothing until it lands, and a refused one stays in hand |

## 2. The rule is a pure predicate, and it judges the DRAG

`clearance.ts` is the whole of it. `clearanceBetween` is a gap between two drawn extents;
`MARGIN` is one GRID step; `crowdedBy` answers which carried cards are too close to which
non-carried ones.

Two things about it were under-specified in the scope and would have bitten.

**Against which nodes.** "Every other node" traps the two starters authored overlapping and
any internally-tight selection — pick one up and it can never be put down, because it is
already too close at its own origin. So the rule judges carried against non-carried, and
refuses only what is WORSE than where the card came from.

**`>=` rather than `>`.** The layout produces exactly 24 and 48.2 makes grow produce exactly
24, so a strict test fails the board's own output.

**The margin is one GRID step, not the selected snap step.** Reading it as the selected step
makes the rule refuse the board's own grow gesture at steps 48 and 96 — and the first
verification had the same blind spot, measuring only at step 24.

**A card with NO origin is judged absolutely.** The palette drop and the grow click have
nowhere to come from, and handing such a card an origin equal to its own landing — the
obvious way to reuse the function — makes the test `gap < gap`, which is false for every
card. The rule silently accepted every new card until that was found.

## 3. Nothing is written until it lands

A move used to dispatch a coalesced batch every frame. A document that already holds the
overlap cannot refuse it, so N4 asked the GESTURE instead: the board draws the arrangement
the drop WOULD leave, and commits once.

**The mechanism named in the scope's first draft was wrong, and the correction is the
interesting part.** `designWithPendingEnd` carries an edge set and routes, never positions —
so it could not carry a carried card's provisional change, which IS a position. Under it,
every edge on the carried card would stay attached to the old position while the ghost
floated away.

What the carry pushes is a whole provisional `Design`. Eight readers take positions from one,
so the edges, their bends and discs, the group panels, the labels and the highlights all
follow for nothing. Drawing the carry above everything came free with it, because
`LayoutHint.layer` is a sidecar field `placedNodes` already sorts by for the painter and the
picker at once.

**Composed on the way OUT to the renderer**, not at either end, and that is the part that has
to be right: anything pushing the raw design mid-gesture — an autosave settling, an undo, a
solve arriving — would snap the cards back to their origins for a frame.

## 4. A refusal keeps the card in hand

Three alternatives were on the table and all three either end the gesture or move the card
after it was let go: a card that stops against its neighbour like a wall, a card that slides
to the nearest free cell after release, and a drop that returns the card to where the drag
began.

Carrying is the only one where the card is always exactly where it was put AND a long drag
never ends in nothing — and it makes moving a card and placing one from the palette the same
act, which is one behaviour to learn rather than two.

`settleCarry` turned out to be ONE branch rather than the four the estimate priced: the
release, the click that follows a refusal, the right-click abandon and Escape all ask the
same function.

## 5. The splice is P1's only exception

Fitting a third drawn extent between two arranged cards needs 223 units vertically where an
arranged board has 24, so a splice can never obey N4 by finding a gap: there is never one.
Its two neighbours move apart instead and stay moved.

Defensible because dropping a component on the line joining two cards is acting on exactly
those two cards. The alternatives were landing beside the line, which gives a shape nobody
asked for, and exempting the splice, which lets the gesture most likely to crowd a board be
the one that may.

## 6. Red before the click

The ghost tints red over an occupied spot, using the same `crowdedBy` the click will ask — so
the mark and the refusal cannot disagree. Without it the only way to learn a spot is refused
is to click and read a toast, which is the finding-out-after the rule exists to remove.

The alpha went from 0.5 to 0.7 with it: a tint MULTIPLIES, so at half alpha over a dark board
the red reached the label and the rows and left the card itself reading much as it always
had. That is E13's bar again, failed in a third place.

## What this phase found

**A refused card was taken out of the reader's hand by the release of the click that refused
it.** `onPointerUp` set the gesture idle for anything it did not handle, and that branch was
unreachable until N4 made it reachable.

**Three of the first tests were wrong**, each by being kinder to the code than a board is:
neighbours 480 apart already have room; a card dropped outside the pair is not a splice; an
origin at `x: 7` snaps to 0 but `7 + 8 = 15` snaps to 24.

**Vitest does not typecheck.** A test passed under it and failed the pre-commit hook, which
is where `createDesignStore`'s second argument was caught.
