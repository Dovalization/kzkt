# The board's placement work, scoped — one seam, then three builds

_Scoped 2026-09-07. A proposal, not a decision. **Revised the same day** after three agents
read the plan against the code; §9 records what they changed._

Four documents say what the board does and what it should do, and none says in what order to
fix it. This is the decomposition: what the work is, what it depends on, what it costs, and
which orderings are forced rather than chosen.

| Source                        | What it contributes                                    |
| ----------------------------- | ------------------------------------------------------ |
| `scope-edge-placement.md`     | seven ranked edge findings, each measured              |
| `scope-node-placement.md`     | five ranked node findings, each measured               |
| `docs/reference/PLACEMENT.md` | thirty-five stories; §9 lists the ones the board fails |
| `docs/reference/UI.md` §2     | the node face direction, decided 2026-09-03            |

**The shape: one seam, then three builds that do not depend on each other.** Most findings
here are two modules disagreeing about what a node occupies or where an edge attaches.
Fixing that once, where everything reads it, is what turns four entangled jobs into three
that can be sequenced by appetite.

**What the review changed.** Two items were deleted as no-ops, two were re-sized upward
because their stated repair does not work, one mechanism claim was wrong, and one item is
not implementable as written. Six new decisions surfaced; §8 lists them. The phase shapes
survived; the contents did not.

## 1. The seam, and why it is first

`nodeHitBounds` (`node-frame.ts:264`) already IS the drawn extent, 192 × 175, and already
has three readers: `pickAt`, the router's band tier, and — as `drawnNodeHeight()` —
`layeredLayout`. The seam is half-built. What is missing is that the two shapes are not
NAMED as one thing, so two more modules invented their own answers:

| Reader               | Asks                               | Gets                                       | Right?                                      |
| -------------------- | ---------------------------------- | ------------------------------------------ | ------------------------------------------- |
| `pickAt`             | what did the pointer hit           | the extent                                 | yes                                         |
| `layeredLayout`      | how much room does a row need      | the extent, as a height                    | yes                                         |
| `resolveEdgeAnchors` | what must a line avoid             | the CARD, plus the extent as a scored band | **yes, deliberately**                       |
| `facing`             | which side does this edge leave by | the extent's height, the card's width      | yes, asymmetric on purpose                  |
| `landingSpot`        | where does the next card go        | the CARD                                   | **no** — its own docstring claims otherwise |
| `labelledBounds`     | how do we frame a design on open   | **the wrong side, by the wrong number**    | **no**                                      |

`labelledBounds` (`layout.ts:79-82`) pads `minY` where the label sits at `maxY`, using
`LABEL_HEIGHT` 18 where `node-frame`'s label stack is 26. Its only consumer is the initial
camera fit; nothing tests it; two independent reviews found it. That is the seam earning its
place on its first day.

**The router's two tiers are NOT a disagreement.** `Coverage` is a tuple compared card, then
lane, then band (`edge-anchors.ts:684-695`), with a measured regression behind the ordering
and a recorded reversal behind anchoring at the card rather than the extent
(`edge-anchors.ts:196-212`). Collapsing them is the one way this item breaks routing.

**Naming**, following the codebase's `<subject>Bounds` convention: `drawnNodeBounds(position)`
for the rect and `drawnNodeExtent()` for the size, both in `node-frame.ts`, renaming
`nodeHitBounds` and `drawnNodeHeight` rather than wrapping them. `nodeBounds` stays in
`node-geometry.ts` as "the face". The extent is **asymmetric about the centre** — +26 above,
−29 below — so a caller taking centre ± height/2 reintroduces the bug class at the top edge,
which is exactly where the crest goes.

## 2. Phase 48 — one extent, and the repairs that follow

| #   | Work                                                                     | Size | Decision?                 |
| --- | ------------------------------------------------------------------------ | ---- | ------------------------- |
| 1   | ~~One extent, named — and `labelledBounds` deleted into it~~             | XS   | **done 2026-09-07**       |
| 2   | ~~Grow reaches the layout's own gap~~                                    | S    | **done 2026-09-07**       |
| 3   | ~~Grow tests the card, not the reach~~                                   | —    | **dropped: already true** |
| 4   | A selection keeps its shape when it moves → **49.1**, same field         | M    | **yes**                   |
| 5   | ~~The layout snaps its own output, so corridors match where cards land~~ | S    | **done 2026-09-07**       |
| 6   | ~~Arrange clears the fixed side AND the bend on the end that moved~~     | XS   | **done 2026-09-07**       |
| 7   | ~~Re-lay the two starters authored overlapping~~                         | XS   | **done 2026-09-07**       |

**Item 3 is deleted.** `landingSpot` already tests `nodeBounds` against `nodeBounds`
(`grow-node.ts:84-88`) — the card on both sides. Re-implemented four ways and measured, card
versus extent at reach 199 is identical on every starter, and item 2 does not reduce the
refusals either: `ingest.write-path` goes 11 → 13. The sentence in `scope-node-placement.md`
§4 claiming otherwise is corrected there.

**Item 2's decision, taken: the reach rounds UP to the snap step.** The grow path never snaps —
`place-node.ts` puts `at` straight into `addNode` and the command writes it verbatim. 144
and 288 are on the ladder by luck; 199 is not, so every grown node would land 7 units off,
forever, until a drag snapped it and destroyed the clearance the change bought. The alternative was a snapping
funnel on `addNode` the way `moveTo` has one; rounding the reach is smaller and strictly
safer, because rounding to NEAREST at a coarse rung would land a grown node 7 units inside
its neighbour where rounding up never lands it closer than the layout would have put it.

**The card is 192 × 144 as of the same day**, so these numbers moved: the extent is 199, the
layout separates by 223, and the reach rounds that to 240 at the default step. The defect it
fixes was unchanged in size — 31 units of overlapping drawn extent either way, because both
formulas shifted by the same 24.

**Item 4's stated repair was a no-op.** "Snap the delta once" hands the destination to
`moveTo`, which snaps it again — cards at 0 and 12 still land at 24 and 48. The formulation
that works is **anchor-based**: snap the grabbed node's destination, derive the delta from
that, apply it verbatim to the followers. That writes off-ladder coordinates for the
followers, which is the one thing `move-command.ts:12-19` exists to prevent. Story N4a and
that docstring are in direct conflict, and item 4 is the choice between them.

**Item 5 is demoted by the margin decision.** Round-to-nearest on a 199 pitch gives 192 at
every rung and a clearance of 17, which fails a 24-unit margin and passes a 12-unit one. With
the margin at 12 _(2026-09-07)_ an arranged board already satisfies the rule, so this stops
being a prerequisite for Phase 49 and goes back to what the node audit found it to be: the
corridors were computed for positions the snap then moved. Snap the layout's OUTPUT and they
describe where the cards land — no upward quantisation, no dependence on the snap step, and
no import moves. `arrangeCommands` has a test as of `b607b49`, none of it about positions; and half the pitch comes from
Brandes–Köpf's four-pass average (`brandes-koepf.ts:330`), so the output is what must be
snapped rather than the separations.

**And promoted back by the card _(2026-09-07, after `ead0177`)_.** The 199 pitch above was
for a 120-tall card. At 144 the drawn extent is 199 and the layout's row pitch 223, and
`moveTo` snaps each node on its own — so at step 48 or 96, two arranged rows whose phase
rounds them inward land 192 apart, a clearance of −7 between drawn extents. That fails the
12-unit margin, so item 5 is among 49's prerequisites again: the arrange has to produce a
pitch the snap does not move, or the rule refuses a board the arrange button just made.

**Landed as `109a389`.** `layeredLayout` takes the step: each separation is `snapUp` to it,
Brandes–Köpf's half-step averages are rounded onto it — which cannot violate a step-multiple
separation, since a whole and a half are never exactly one apart — and `arrangeByFlow` snaps
its translation once as a delta. Re-measured on the five starters: 0 of N off the ladder, 0
card cut, clearance 41 at 24 and 48 and 89 at 96. A second arrange of an arranged board
dispatches nothing, which the on-ladder output made reachable and `arrangeCommands` now
honours for corridors as `movesTo` did for nodes.

**Item 7 touches four files, not two:** the two YAML starters, the committed
`registry/generated.ts`, and two golden files under `tests/format/golden/`. The new spacing
is entangled with item 5 — pick a value the arrange also produces, or the starters stop
matching what the button does to them.

## 3. Phase 49 — a card you cannot drop on another

**Depends on 48**, items 1, 2, 5 and 7: a rule the board's own arrange and grow gesture
violate cannot be turned on.

| #   | Work                                                               | Size                |
| --- | ------------------------------------------------------------------ | ------------------- |
| 1   | ~~A carried card — landing, ghost, gesture outliving the release~~ | **done 2026-09-08** |
| 2   | ~~The clearance test~~                                             | **done 2026-09-08** |
| 3   | ~~The ghost, above everything~~                                    | **done 2026-09-08** |
| 4   | ~~A refusal that keeps the card in hand and says why~~             | **done 2026-09-08** |
| 5   | ~~Escape returns the card and writes nothing~~                     | **done 2026-09-08** |
| 6   | ~~The same rule for the palette drop and the grow click~~          | **done 2026-09-08** |
| 7   | ~~The splice makes room: its two neighbours move apart~~           | **done 2026-09-08** |

**Phase 49 is closed** _(2026-09-08)_. What it bought, in one sentence: a card cannot be
dropped on another, and the board says so before you let go rather than after.

**The mechanism claim in the first draft was wrong.** `designWithPendingEnd` carries an edge
set and routes, never positions; `renderEdges` takes positions from `byId`, built from
`renderableNodes(loop.design)`. A carried node's provisional change IS a position, so `provisional`
cannot help — under it, every edge on the carried card would stay attached to the old
position while the ghost floated away, and the ghost would be wired to nothing.

**The correct route is to push a provisional `design`**, which eight readers consume — so
edges, group panels, edge labels and highlights all follow for free. Two consequences: the
design subscription has to compose the carry (or an autosave mid-carry snaps the card back
for a frame), and "above everything" is free, because `moveTo` already takes a `layer` and
`placedNodes` sorts by it for painter and picker at once.

**The gesture outlives the pointerup**, which is the part the M is really buying: a
button-held drag that becomes a button-free carry the moment a release is refused. Four
branches in `viewport-controls.ts`, which is at its stated line budget — so a `carry-nodes.ts`
beside `segment-drag.ts`, on that file's own precedent. `gesture.moved` is written and read
nowhere today; it is exactly the field a landing-time commit needs.

**Item 2 is under-specified in two ways that would bite.** Against which nodes: "every other
node" traps the two starters authored overlapping and any internally-tight selection — pick
one up and it can never be put down, because it is already too close at its own origin. The
rule has to judge carried against non-carried, and refuse only what is worse than where the
card came from. And `>=` rather than `>`: the layout produces exactly 24 and item 48.2 makes
grow produce exactly 24, so a strict test fails the board's own output.

**The splice makes room, and it is P1's only exception** _(decided 2026-09-07)_. Fitting a
third drawn extent between two arranged cards needs 223 units vertically against 24, so a
splice can never find a gap. Its two neighbours move apart instead and stay moved —
defensible because dropping a component on the line joining them is acting on exactly those
two cards. `PLACEMENT.md` N4d states it. The alternatives were landing beside the line, which
gives a shape nobody asked for, and exempting the splice, which lets the gesture most likely
to crowd a board be the one that may.

**48.4 and 49.1 want the same field** — a cumulative snapped delta on the gesture rather than
`lastWorld`. They should be one change, which argues for pulling 48.4 into 49.

**Items 4 and 5 came out smaller than they were sized, and one of them was already
written** _(2026-09-08)_. The refusal (4) fell out of 6: the placement gesture already
carried, so keeping the card in hand cost only NOT setting the gesture idle, and the sentence
is `onRefused` handed up to a toast. Escape (5) was already implemented for a carried
component and merely unpinned — the case that made it worth a test is new, though, because a
carry now survives a pointer-up, so Escape is the ONLY thing that ends one and an escape
hatch that silently stopped working would leave a card stuck to the cursor.

What is left of 4 is the board-card path, which has no carry to refuse yet — item 1.

**Item 1 is in three parts and one of them landed** _(2026-09-08, `4cd09e7`)_. The LANDING is
built: a carry measures its travel from the grab, so where a selection would go is a pure
function of where the pointer is now, which is what the ghost, the clearance test and the
refusal all have to ask before anything is dispatched. What is not built is the provisional
design pushed to the eight readers, and the gesture that outlives the release.

**The other two landed the same day, and they cost one change each rather than the four
branches the M was priced on.**

The provisional design is `carriedDesign` in `carry-nodes.ts` — the document with the
carried cards at their landing and lifted above the highest layer on the board — composed in
`board.tsx` on the way out to the renderer. Composing it THERE rather than at either end is
the part that has to be right: a carry writes nothing until it lands, so anything that
pushes the raw design mid-gesture (an autosave settling, an undo, a solve arriving) would
snap the cards back to their origins for a frame. Measured in the app: an edge on the
carried card, its bend, its status disc, the selection handles and the group bracket all
follow the ghost with nothing pushed but a design.

The gesture that outlives the pointer-up is `settleCarry`, and it turned out to be ONE
branch rather than four: the release, the free-carry click, the right-click abandon and
Escape are each two lines because they all ask the same function. `nodeCarrying` is its own
module on `segment-drag.ts`'s precedent — `viewport-controls` went 14 lines over its budget
holding it, which is the budget doing exactly what it is for.

**Two things fell out that were not in the estimate.** The per-frame dispatch is gone with
it, so a drag no longer writes a coalesced batch every frame — which deletes `coalesceKey`
and `moved` from the gesture, and means an autosave can no longer catch a design mid-drag.
And the mark for a refused spot is now ONE function for both carries: the palette's ghost
and a card off the board are dimmed and tinted by the same sweep, which is the phase's
stated goal — "moving a card and placing one from the palette are the same act" — arrived
at from the rendering side.

**48.4's premise did not survive being measured _(2026-09-08)_.**
`scope-node-placement.md` §2 blamed the per-frame snapped delta for a selection
changing shape by half a step. Both rules give the same answer at every snap step: the old
one normalised on its FIRST emitted frame and was exact afterwards, because once every card
shares a phase a common delta moves them all identically. The deformation the audit measured
is that first frame, and the settled decision below accepts it rather than removing it — so
48.4 was already satisfied and folding it into 49 costs nothing, which is a different reason
from the one given for folding it.

What measuring from the grab actually buys is a landing that can be ASKED ABOUT before it is
committed to. A per-frame delta exists only in the instant it is applied; a travel from the
grab is a pure function of where the pointer is now, so one call answers "where would these
cards land" for the ghost (item 3), for the clearance test (item 2) and for a refusal that
keeps the card in hand (item 4). None of those can dispatch to find out.

**Item 1's coordinate question is settled _(2026-09-08)_: normalise once at grab.** Each
selected node's destination is `snapPoint(origin, step) + snappedDelta`, where `snappedDelta`
is the grabbed node's snapped travel. The grid is uniform, so a snapped delta preserves every
relative offset; `snapPoint(origin)` puts each card on the ladder once; and `moveTo` re-snaps
idempotently rather than converging anything, which is what the "snap the delta" no-op above
actually ran into. Rigid from the first frame, on the ladder always, and
`move-command.ts:12-19` keeps its rule intact — nothing bypasses the funnel, so there is
still no way to write an unquantised coordinate.

The cost is a ONE-TIME deformation of a mixed-phase selection, worth up to half a step per
card, paid at the first move and inside the same undo as that move. That is the same
first-principle violation N4a complains about, spent once and visibly, against a version
spent silently on every drag forever.

**What it leaves to the implementer, and it is not a decision so much as a trap.** With a
zero `snappedDelta` the formula still reads `snapPoint(origin)`, so a nudge under half a step
would normalise a selection without moving it — and `nodeDragCommands` skips only the nodes
already there, so it would dispatch. Normalise on the first frame with a NON-ZERO snapped
delta, not on the grab.

**Built 2026-09-08 as `src/board/clearance.ts`, and the dependency it was waiting on is
satisfied.** The phase reads "a rule the board's own arrange and grow gesture violate cannot
be turned on", and measured against every starter — authored, laid and arranged — the worst
clearance anywhere is **41 units against a 24 margin**, and **none of the 71 grow landings
the corpus offers is refused**. 48.5 (the layout snaps inside itself) and 48.2 (grow reaches
the layout's own gap) are what earned that.

**One case the decision did not name, found by measuring: a card with NO origin.** The
grandfathering compares a landing against where the card came from, and the palette drop and
the grow click (item 6) have nowhere to come from. Handing such a card an origin equal to its
own landing — the obvious way to reuse the function — makes the test `gap < gap`, which is
false for every pair, so the rule would accept every new card silently. A card with no origin
is judged absolutely, because the grandfathering exists for a spot a card ALREADY occupied
and a new one has never occupied anything. That mistake is in this note because it was made
here first: the measurement above read zero refusals before it was spotted, for that reason
rather than because the board is clean.

**Item 6 is built _(2026-09-08)_, and it found the margin's ambiguity.** "One grid step" was
read as the SELECTED step, which turns the rule on the board's own grow gesture: 240 down at
step 48 and 288 at step 96 leave 41 and 89 of clearance against margins of 48 and 96, so
growing upward refuses at both. It is `GRID_STEP`, the base rung — the eye does not know what
snap step somebody picked. The first check missed it by measuring only at 24; it measures all
four now, and the answer is 0 refused of 71 offered at every step.

The grow click also gave up its own overlap test for this one. It compared card against card
where the rule compares drawn extents with a margin, and two tests for one question is how
they drift — this pair already had: 48.3 measured card against extent as identical at reach
199 and dropped the change, which was true of the REACH and not of the rule.

**Item 2's comparison is settled _(2026-09-08)_: per-pair minimum clearance.** For each
carried/non-carried pair, compare the clearance at the landing against the clearance at the
origin, and refuse only a pair that is BOTH under the margin and tighter than it was. That
grandfathers the two starters authored overlapping and any internally-tight selection — a
card already at 8 can be put back down at 8 — while still refusing a pair that was clear and
is not any more. Aggregate overlap was the alternative and it is the wrong shape: summing
lets a card open a brand-new overlap with B as long as an old one with A happened to ease,
which is a rule that permits exactly the thing the phase exists to prevent.

## 4. Phase 51 — an edge that stays where you put it

Independent of 49 and 50. Only item 1 needs 48.

| #   | Work                                                                       | Size                                      |
| --- | -------------------------------------------------------------------------- | ----------------------------------------- |
| 1   | ~~The bend that vanishes when a neighbour joins the side~~                 | **done 2026-09-07**, the third candidate  |
| 2   | ~~The fixed side default: a dot means "here", a face means "you choose"~~  | **done 2026-09-08**                       |
| 3   | ~~A mark for a fixed end~~                                                 | **answered 2026-09-08**, narrower — below |
| 4   | ~~A starter with authored fixes and a bend~~                               | **done 2026-09-07**                       |
| 5   | ~~A bend off a vertical port was trimmed, never drawn~~                    | **found by 4, fixed 2026-09-07**          |
| 6   | ~~A straight edge's only handle is its stub, and sliding it draws a spur~~ | **done 2026-09-08**                       |
| 7   | ~~A grown node lands on a bent edge's corridor~~                           | **done 2026-09-08**                       |

**Item 1's two candidates are not equivalent, and neither satisfies E10.** Measuring
waypoints from the ANCHOR is one line and breaks no test — both existing fixtures put their
waypoints behind the anchor rather than merely inside the stub, which is exactly why the
defect was invisible — but it reintroduces a small reversal, since the walk still starts at
the stub. Clamping changes `keptWaypoints`' index contract, which two modules depend on, and
breaks `tests/edge-bends.test.ts:128-137` outright.

**A third candidate satisfies E10 and is one line**: an edge carrying `via` does not take a
growing standoff. The module already partitions on that predicate — `isFixed` at
`edge-anchors.ts:550`, "what cannot move is placed first". Cost: two edges on a side could
share a stub distance and their approaches could cross, which is what the nesting exists to
prevent. That is a decision, so it sits beside the other two rather than being smuggled in.

**Decided by measurement, 2026-09-07, and landed as `f4aa8ab`.** `testbeds/bend-survival.ts` draws
the audit's case — a bend 36 units out, then one and two neighbours joining the side — and every
starter, under each candidate. Trimming from the anchor keeps the bend and doubles back 24 per
neighbour, 60 for two. Clamping moves the bend, which is E10 failed a different way, and still
doubles back. The third keeps the bend where it was left, adds **no** crossing on any board — the
cost it was named for did not materialise, because a bent edge is placed first and the free ones
route around it — and leaves a 12-unit jog per neighbour that all three share: the slot moves the
port and the corner stays where it was written. That residual is E10's remaining gap and is
recorded in `PLACEMENT.md` §9 rather than argued away. The same testbed found the checkout route
crossing the read's drop into the cache, so it runs under the cache row now (`452cdc1`), and that
the layout's own corridors on `checkout.fan-out` double back 24 and cross twice regardless of
candidate — a layout matter, not a trim one, and open.

**Item 2 has three unnamed consequences.** It deletes `agreesWithPull` (correctly — that
guard exists only to soften an over-eager fixed side). It puts **N2 at risk**: with no fixed side, a node
grown by DRAGGING into empty space has its side chosen by `facing`, which may disagree with
the side pulled from. And **the splice must stay exempt**, because N3 requires a fixed side and the
drop is on a line rather than a dot. Also: `connect` is an inline closure and
`viewport-controls.ts` has no test file, so the most-cited defect in the whole audit sits on
the one write site nothing can regress-test. Budget the pure-function extraction.

**Item 4 landed first, and found item 5** _(2026-09-07, `38203e9` and `78ff3c0`)_. The
starter schema had no `routes` — the same gap `groups` was — so it gained one, the seed carries
it, and `checkout.fan-out` aims its one column-crossing edge the way a hand draws it. Drawing
that route exposed `keptWaypoints` with its two vertical comparisons inverted: a bend off a top
or bottom port was dropped whole. That is a fourth thing beside item 1's three candidates, not
one of them — item 1 is about a stub that GROWS, this was a predicate that was wrong at every
stub length — and it is fixed. `scope-edge-placement.md` §2.4.

**Seen on a real board, 2026-09-08.** A fresh local design, "Placement testbed", built from clicks
in the app and kept in the browser workspace as the fixture for what follows. What held: a node
grown from a right or bottom port lands one column pitch (288) or one row pitch (240) out, an edge
bent out of a bottom port draws where it was left, it keeps its bend when a second edge joins the
side, the whole-board arrange lands on the ladder at 24 and at 96 (row pitch 240 and 288), and
arranging an arranged board moves nothing. What did not, in order of surprise:

- **Item 6** _(fixed — see the strike above)_. A straight edge — one column apart, or a fresh grow — offers exactly one handle,
  and it is on the STUB. `clearTurns` returns a degenerate Z for a straight line, so every drawn
  segment is 24 or 0 long, the tie for longest goes to the first, and that is `from → leaving`.
  Sliding it writes a corner at the card's own edge, which the trim drops, and the drawn line is a
  spur out and back. Reproduced off the board: the slide writes `[(-80,-72),(-80,-96)]` and the
  path goes `(0,-96) → (-80,-96) → (0,-96)`. E9 and E11 both fail on the simplest edge there is.
  The fix is in `segmentHandles`: a stub is never a candidate, and collinear zero-length turns
  should not split the run they sit on.
- **Item 7.** Growing a second node from the App Server's bottom port put the card exactly where
  the bent edge's corridor ran, so the line runs under the new card. Both rules did what they say
  — E10 kept the bend, N2 landed the card one pitch out — and the result is a line through a card
  nobody drew through. `landingSpot` tests cards, not routes. Whether a route should count as an
  occupant is 49's question, beside the margin.
- **Arranging a SUBSET lands its row on the cards outside it.** Selecting three of five and
  arranging put the re-laid row over the Client and the SQL Store. N4's known gap, already in
  `PLACEMENT.md` §9; worth restating because a partial arrange is the button people press.

**Item 2 landed 2026-09-08 (`32aee26`), and its three unnamed consequences came out two to
one.** `connect` no longer fixes the side it was pulled from; a release on a dot fixes that end
and a release on a face fixes neither, which is E2 and E3 said in one rule. The extraction was
the real cost and it earned its budget: `connectCommands` is a pure function in
`interaction/connect-edge.ts` with a test file, where the rule had been an inline closure in
`viewport-controls.ts`, which has none — and the tell is that the change passed all 2294
existing tests without touching one. Nothing regression-tested the most-cited finding in the
audit. `viewport-controls.ts` came down 800 → 772 lines with it.

**The splice stayed exempt**, as predicted — `spliceNodeCommands` writes both sides from the
direction the line was travelling, and N3 requires it.

**`agreesWithPull` did NOT go, and the prediction that it would was wrong.** It was made
before the numbers: `facing` answers left or right whenever two cards are a card's width
apart horizontally, whatever the vertical gap, so a node grown by pulling from a top or
bottom port and dropped anywhere a hand would reach leaves by a different side 80% of the
time. Decision 1 in §8 offered "N2 weakens to usually" or "the grow paths keep a fixed side as a
stated exception", and 80% is not usually. **The grow paths keep the fixed side**, and
`agreesWithPull` is what keeps it narrow — pull right, drop left, and the drop wins.

The measurement is `testbeds/pull-versus-facing.ts`, over 926 drop points at 48 units:

| pulled | fixed today | of those, `facing` disagrees | where it goes instead |
| ------ | ----------- | ---------------------------- | --------------------- |
| right  | 450         | 76 (17%)                     | top 38, bottom 38     |
| left   | 450         | 76 (17%)                     | top 38, bottom 38     |
| top    | 451         | 362 (**80%**)                | left 181, right 181   |
| bottom | 451         | 362 (**80%**)                | left 181, right 181   |

The 17% is the honest half of the case for dropping it — those are drops directly above or
below the source, where the card really is stacked and the fixed side is the doubtful one. The 80%
is the reason it stays. The CLICK path needs no exception either way: `landingSpot` places on
the side clicked and `facing` reads all four back unchanged, which is part one of the same
testbed.

**Looked at on the board, not only in the tests.** A face drop from the Client onto the Cache
put both edges leaving the Client on its RIGHT, in two slots, with the context menu offering
no fixed side row — which is E2 drawn rather than asserted. The dot half would not drive through a
synthetic drag and is unchanged code; it is covered in `tests/connect-edge.test.ts`.

**Item 6 landed 2026-09-08 (`f435744`), and it was two changes rather than one.** A stub is
never a candidate — not a heuristic but a fact about what `via` can say, since a stub's near
corner IS the anchor and there is no waypoint that moves an anchor. And a straight run
between the two stub ends is ONE segment however many turns lie along it: `clearTurns`
returns a degenerate Z for a straight line, which cut a 48-unit run into 24, 0 and 24 and
sent the tie for longest to whichever came first. A run stops at a DECLARED waypoint, which
is the one joint a slide cannot write past — moving the ends would leave it behind.

Measured on the four straight shapes, before and after. Every one of them drew a spur
before: one column apart, one row apart, and two columns apart all wrote a corner the trim
then dropped, so the line went out to the new coordinate and came straight back. After,
each offers one handle at the true middle of the run and each slide draws a detour. Two
things came with it that were not asked for. The handle count on a straight two-column edge
goes 2 → 1, because the two handles were halves of one straight line either side of a turn
the router had put at an arbitrary x — sliding one of them bent the line into a Z at a place
nobody chose. And a slide that starts ON a declared waypoint now REPLACES it rather than
inserting beside it: the router emits the waypoint twice (turn, then waypoint), the old
index arithmetic landed on the copy, and the original was left in `via` for `settledVia` to
collect. `tests/edge-bends.test.ts` moved from 3 entries to 2 on that case.

**What it narrowed, on purpose.** E11 promised "a line too short to offer anything still
offers one thing". Push two cards to within twice the stub — 48 units, edge to edge — and
the two stubs land on the same point: the whole drawn line is the two stubs and there is
nothing between them. That offers nothing now, where it used to offer a stub. Recorded in
`PLACEMENT.md` §6 against E11 rather than argued away, because the promise did change; what
it used to offer was a control that drew a spur, which is a dead end that also lies.

**One spur survives, and it belongs to 49.** At a 24-unit gap the two stubs CROSS — the
arriving stub ends behind the departing one — and the edge is drawn as a spur before any
handle is touched. Sliding the one run it offers draws another. Both cards are 192 wide and
24 apart at that point, which is the overlap Phase 49 exists to prevent; fixing the handle
would leave the line just as wrong. Measured, not fixed.

**Item 7 is decided _(2026-09-08)_: a DECLARED route is an occupant, a generated one is
not.** `landingSpot` tests cards today; it gains a second test against the edges that carry
declared waypoints.

**Built 2026-09-08, and the specification as written did not work.** "A second test against
`design.routes[id].via` and nothing else" reads as testing the declared POINTS, and that
refuses nothing on this corpus — a waypoint sits in the gap between two rows by construction,
so no card can land on one. Worse, it does not fix the case item 7 exists for: the defect was
a card grown off a bottom port landing on the VERTICAL RUN descending to the first waypoint,
not on the waypoint. What an fixed edge occupies is its whole drawn path — the waypoints are
the promise and the runs that reach them are forced by it. `isFixed` still selects which
edges count, which is the half of the specification that was right, and `tests/grow-node.test.ts`
fixes the distinction. The line is the one the codebase already draws everywhere: a bend somebody
placed is a statement the board promised to keep (E10), where a corridor the router chose is
a thing the router will choose again the moment the board changes — constraining a card with
it would be letting an automatic answer veto a human one. `isFixed` in `edge-anchors.ts:577`
is the predicate, and it is already the partition the router itself claims lanes in.

A hard refusal rather than a soft cost, and the reason is that `landingSpot` already has
somewhere to fall back to: nothing means the palette opens and you place the answer yourself,
which its own docstring calls "deliberately the same outcome as before rather than a
refusal". A soft cost has the failure mode the router's placement search already hit — on a
dense board nothing is clear, so the tie-break stops meaning anything.

**Priced 2026-09-08, and it is cheap — but the first price was wrong twice, and the build is
what found it.** Across the corpus authored and laid — **264** grow directions, four sides on
every node of **five** starters — **113** are refused today because a card is already there,
and the rule refuses **2 more**, both on `checkout.fan-out` as authored. That is **0.8%**.

The earlier figure said 272 directions, 108 refused and 3 more, over six starters. Three
corrections. `collab.live-room` ships no starter, so there are five, which is also why
`scope-competitor-hands-on.md` could not fail it at any load. The laid board's third refusal
does not exist: `layeredLayout` moves a card onto that spot, so the CARD test already refuses
it and the rule adds nothing. And the baseline was 113 rather than 108, because every testbed
that builds a starter `Design` was dropping `starter.routes` — see below.

The reasoning the number was there to confirm survives all three: the rule is affordable
precisely BECAUSE fixed edges are rare, and 51.2 made them rarer by construction. The number
to re-check is still whether the rate climbs once people fixed side edges deliberately on real
boards.

That is the measurement confirming the reasoning rather than merely permitting it: the rule is
affordable precisely BECAUSE declared bends are rare, and 51.2 has just made them rarer by
construction — a drag no longer fixes, so a `routes` entry is now written on purpose or not at
all. The number to re-check is not this one; it is whether the rate climbs once people start
aiming edges deliberately on real boards.

**Every testbed that builds a starter `Design` was dropping `starter.routes`** — five of
them, found while pricing this. `38203e9` let a starter carry routes and `checkout.fan-out`
aims an edge, so from that commit until 2026-09-08 every board those testbeds measured had
no fixed edge on it. It is the same gap `scope-edge-placement.md` named from the other side:
"not one shipped starter declares a `routes` entry, so every test and screenshot in the
repository is of a board with no fixes." A starter declares one now; the instruments did not
read it. The measurements that ran on those boards are not wrong — a board with no fixes is a
real board — but they answer a narrower question than their headings claim, and only the
route-facing rows were ever going to notice.

**"Witness" is retired as of 2026-09-08; the thing is a FIXED SIDE.** It was borrowed from
formal logic — the object that proves an existential claim — and it only ever lived in these
working notes; neither `PLACEMENT.md` nor `UI.md` used it, and it stopped a reader to ask what
it meant, which is the whole case against it. `fixed side` is what the code already says
(`isFixed`, `fixEdgeSide`), so the mark is named after the state it attests to. The known
cost, accepted when it was chosen: the PRODUCT said "aimed" — E13, and the command label
"aimed the edge's start" — so code and copy stayed two vocabularies.

**That cost was not worth paying, and the split is closed the same day: everything says
FIXED.** Two vocabularies for one concept is a thing to learn for no benefit, and the
deciding evidence is that "aim" was carrying three meanings in this codebase at once — the
fixed side concept, ordinary "aim at a target" (a right-click aimed at three nodes, the card being
aimed at), and `LoopState.aimed`, which is the PROVISIONAL DESIGN mid-drag and not a fixed side at
all. A word with three meanings is the ambiguity `GitProvider` exists to prevent, one feature
over.

`fixed` won on collisions measured rather than taste: 65 existing uses and every one already
this concept, against `locked` (taken by the edit lock), `fixed` (taken by `resolveFix` and
`design/fix.ts`), `anchored` (taken by `resolveEdgeAnchors`, which is a DIFFERENT part of this
same feature) and `held` (taken by the end being dragged). The user-facing labels are
"fixed the edge" and "fixed the edge's start"; `LoopState.aimed` is `provisional` now, which
is what it always meant. Ordinary English "aim at a target" is untouched — it is not this
concept and never was. Records written before today keep the old word.

**The fixed-side mark is re-opened, at M** _(2026-09-08, reversing the 2026-09-07 deferral, whose own
trigger was "re-ask once a drag stops fixing by default" — 51.2 fired it)_. The XS was
filling the end discs a selected edge already draws; it answers the audit's complaint and not
E13, which asks to see the board's state WITHOUT selecting anything. The M is the story as
written, and P3 is why it is worth the size rather than a nicety: `PLACEMENT.md` §1 sets P1
against P2 deliberately and reconciles them in exactly one move — "they are reconciled by
making the fixed side VISIBLE (P3) — a fixed end that stays put is only a surprise while I cannot
tell it is fixed." With no fixed-side mark that reconciliation does not happen, and a board holds two
kinds of edge that look identical and behave oppositely under every edit.

**The tension it has to resolve, which the decision does not settle.** E13 also asks for a
QUIET mark — "a thing I look for when I want it, not something that decorates every board I
open" — and always-on pulls against that, with 50's crest and badges already competing for
the card's budget. What makes it tractable is the same thing that re-opened it: fixes are rare
now, so a mark on three edges in forty is quiet by arithmetic rather than by styling. Sequence
it against 50 deliberately for that reason.

**Looked at, 2026-09-08, and the mark has something to draw.** The two documents disagreed —
this note re-opened the mark because rarity makes an always-on mark AFFORDABLE, and
`PLACEMENT.md`'s open decision 4 says rarity might make it UNNECESSARY. The corpus cannot
settle that: it aims one edge in thirty, and `scope-edge-placement.md` already established
that authored starters are the wrong instrument, because "every board a person draws has one
on nearly every edge."

So a candidate mark was built — board-wide, independent of selection — and pointed at
`placement-testbed`, the one hand-built board in the repository. Seven edges, two visibly
bent.

**One edge is fixed, both ends: App Server to Cache.** The bend above it, App Server to SQL
Store, is the router's own and carries nothing. So a drawn board runs at **1 fixed edge in 7**
against the corpus's 1 in 30 — four times the density, which is `scope-edge-placement.md`'s
prediction confirmed in direction if not in magnitude. Two marks on this board is quiet by
arithmetic, which is exactly the argument the M was re-opened on.

**This was got wrong once, and the way it was got wrong is the point.** The first candidate
drew a two-pixel tick in `PALETTE.nodeStroke`, which is the card's own outline colour, a few
units from a port disc. Two screenshots — predicate forced true, predicate real — were read
as differing when they did not, and the conclusion recorded was that the board was bare and
the mark empty. What settled it was a deliberately unmissable probe: a 14-pixel magenta disc,
every end first to prove the draw path runs, then aimed ends only. The dots are unmissable and
the answer inverted. **A mark quiet enough to pass E13's "quiet" is also quiet enough to be
misread as absent**, which is a real finding about this feature rather than only about the
method: whatever ships has to be legible to somebody looking FOR it, and the first candidate
was not.

**What the deferral got right, and it is the reason the M is now the answer rather than the
XS:** it predicted that once a drag stopped fixing by default, fixes would become rare and
deliberate. They have. That prediction was filed as a reason to wait; it turns out to be the
reason the expensive option is affordable, because rarity is what lets an always-on mark stay
quiet.

## 4b. What the inversion created — a fixed side that nobody aged out ~~(open)~~ **(built 2026-09-08)**

**Not a defect the audit found; a defect the repair for E2 made.** It was already written
down as a footnote: `scope-edge-placement.md` §3, _"Nothing ages a fixed side out. A side
chosen when the target was to the left is still honoured after the target is dragged to the
right, and the only repairs are a context-menu row and an arrange."_ That cost one edge in
thirty when only a hand-placed side existed. Every edge carries one now.

**Measured 2026-09-08, and it is not a footnote at that rate.** `scratch/stale-sides.ts`
fixes every end at the side it currently takes — the state a board is now born in — then
moves cards and counts the ends whose fixed side is no longer the one a free board would
choose.

| board             | ends | one card moved: worst / mean | after 4 / 8 / 12 edits |
| ----------------- | ---- | ---------------------------- | ---------------------- |
| checkout.fan-out  | 16   | 6 of 16, 4% mean             | 25% / 38% / **50%**    |
| feed.read-path    | 14   | 6 of 14, 5% mean             | 14% / 43% / **57%**    |
| ingest.write-path | 12   | 4 of 12, 5% mean             | 33% / 50% / **50%**    |
| region.split      | 8    | 4 of 8, 7% mean              | 50% / 75% / **75%**    |
| timeline.fan-out  | 10   | 6 of 10, 6% mean             | 20% / 40% / **60%**    |
| placement-testbed | 8    | 4 of 8, 7% mean              | 50% / 25% / **25%**    |

One move is cheap — 4 to 7% of ends, though a single drag can strand a third of one edge's
board. A dozen moves is not: on five of six boards **half or more of every end** is held to
a side that disagrees with where the cards ended up.

**The obvious repair is not one.** Releasing a side the moment it stops being the natural
one is, exactly and by definition, the floating behaviour the inversion removed — it flips
in precisely the cases floating flipped. Anything that ages sides out on geometry alone
lands back at 16 flips.

**What the lever actually is: this is N6's hysteresis, and the inversion set it to
infinity.** `PLACEMENT.md` N6 asks that a side change "once and stay changed" rather than
flicker, and its open decision names the price — two boards with cards in identical
positions could draw an edge differently, depending on how each got there. That price is
already being paid: it is what a fixed side IS. So the question is not whether to have
hysteresis but where to set it, and today it is set at never.

Three places it could go, none built:

1. **Never — today.** Maximum stability, and the staleness above.
2. **On a threshold.** Release when the target has moved far enough that the fixed side is
   not merely sub-optimal but pointing away — the card has crossed to the other side. Keeps
   the flips that are genuinely earned and drops the rest. Needs a number, and the number
   wants measuring on the same boards.
3. **By provenance.** Record WHO chose a side and age out only the board's own picks. This
   is the distinction the inversion destroyed: absence used to mean "the board chose", and
   writing the board's answer down is what lost it. It needs a schema field —
   `{ side, by: "reader" | "board" }` — and `FORMAT.md` §6.1 would carry it.

**None of the three was the answer, and measuring is what found the fourth.** Provenance was
the recommendation here and it is wrong: ageing out the board's own picks is the floating
behaviour by another name, because the board's picks are exactly the ones that would flip.
The threshold option was measured too — releasing every side that has REVERSED recovers the
line length by giving back three quarters of the flips, which is floating with extra steps
and a constant to tune.

**What works is a fourth shape nobody proposed, and it is P1 stated as a mechanism: a card
that moves gives up the sides of its OWN edges, and nobody else's.** Total line drawn after
the same twelve edits, `checkout.fan-out`: all-fixed 5664, reversed-released 4752,
own-ends-released **3492**, fully floating 3190. It matches or beats a floating board on five
of six starters — better on `feed.read-path`, 3072 against 3576 — and it cannot flip an edge
on a card nobody touched, because it never looks at one. It needs no schema field, no
constant and no hidden state.

It landed as a reversal of N8, which read "a side I fixed survives the move". That was right
while a fixed side meant somebody chose it, and stopped being right the day every edge was
born with one.

## 5. Phase 50 — the face

**Depends on 48** for the extent seam. **Size L**, and the review moved two sub-items up and
found that one is not a face change at all.

| #   | Work                                                                   | Size                             |
| --- | ---------------------------------------------------------------------- | -------------------------------- |
| 1   | ~~The crest: knockout, hit area, framing, and the top-port collision~~ | **done 2026-09-09**              |
| 2   | ~~Three figure slots, and the count onto the label line~~              | **dead — see below**             |
| 3   | ~~Status shares a row where it has one; the other four to the badges~~ | **done 2026-09-09**              |
| 4   | ~~Four category hues~~                                                 | **done 2026-09-09**              |
| —   | The per-kind figure table                                              | **L, and split out — see below** |

**Item 2 was already dead when the phase started.** It reads "three figure slots, and the
count onto the label line — ONE edit", and `UI.md` reversed the count's move on 2026-09-07:
row zero stays, `ROWS` stays 4, and the card's growth gave the crest its own clearance
without touching the rows. The height throw passed untouched. What survived of "items 2 and
3 are one edit" was item 3 alone, and it was genuinely not built — `bodyRows` carried no
status at all.

**The blocker this section records for item 1 costs nothing, and the one it does not is the
one that bit** _(measured 2026-09-08)_. `facing` moving with the extent flips **0 of 30
edges** across the corpus; its recorded figures (175 → ~184) predated the 144-tall card.
What actually broke is that every authored starter fell from 41 units of clearance to 9,
under N4's margin, the moment the card grew — the auto-layout re-spaced itself because it
reserves `drawnNodeExtent()`, the hand-written YAML did not. All five are re-laid, and
`tests/clearance.test.ts` now pins the shipped corpus against the rule. Its absence is why a
41 → 9 drop passed 2,336 tests.

**`archetype → category` being "not a function" is true and was not the obstacle.** The
section proposes either an enum "touching all nineteen files" or a default. Neither was
needed: the nineteen components already declare exactly the four categories `UI.md` names,
so the enum was a one-line schema change with no registry edit at all.

**The card is 192, and the height question was settled by the crest rather than against
it.** 168 fits the name exactly and gives a half of 84, which only the finest rung divides —
the state 120 was in. 192 gives 96, which is a rung. What made the taller card affordable is
that the extent gains the crest's RISE and not its diameter, so sinking the disc (42 in, 16
out) instead of hanging it (24 in, 34 out) bought back all but six units of the difference.
`UI.md` Section 2 is canonical for it.

**The margin pill is not where the count goes** _(decided 2026-09-07)_. It was built and
removed, and `node-geometry.ts:205-215` records six placements with the reason each failed.
The count goes on the LABEL LINE, in the slot the type icon vacates when the crest takes
identity — a swap rather than an addition, and the seventh placement. The crest is what makes
it viable: leading the label line failed as "three things long", and with the icon on the
card's edge the line is two. `docs/reference/UI.md` §2 has the reasoning.

**The freed row buys the crest, not a fourth figure.** The body budget is fixed by a runtime
throw, three rows leave about 30 units, and that is very nearly what the crest needs to dip
into the card. The two compete for the same space; the crest wins.

**Items 2 and 3 in the old table are one edit.** `ROWS` is declared twice — `node-figures.ts`
and `node-geometry.ts`'s `BODY.rows` — kept in step by a comment, with a runtime throw
guarding the total height and nothing guarding the pair. Three rows without the divider comes
to 70 against a 100-unit budget, and the throw fires until the other 30 are re-spent. That is
very nearly the room the crest needs to dip into the card, which is a happy accident and also
proof the two are one change.

**The crest's costs, corrected.** It does NOT force a union hit area — one rectangle grown to
+35 is enough, since `hovered.ts` says a crest needs no `Hovered` kind of its own. What it
does do:

- **It lands on the top port dot.** `candidateAnchors` puts the top anchor at the middle of
  the top edge; a 58-unit crest covers it, and with two top edges the slots at ±12 are still
  under it. `hitWithin` checks ports first, so the crest would be painted over a target it
  cannot take. Move the crest off centre, move the top anchors, or accept it is decorative
  there.
- **It perturbs `facing`.** The threshold is `drawnNodeHeight()`; the crest takes it
  175 → ~184, so every edge whose vertical delta falls in that band flips sides on existing
  designs with no edit. That is the discontinuity §7 closed by measurement, reopened by a
  different route.
- **The selection bracket cuts through it.** `SELECTION_PADDING` is 24 against 35 of
  overhang, and the same rectangle is the right-click target.
- **At the `shape` tier a 58-unit crest is a third of the card's height**, drawn outside it.
  Cards stop reading as rectangles. That may be the direction working; nobody has said so.
- **`graph-layer.ts` is 983 lines against a 1000-line budget**, so the crest includes a file
  split.

**The per-kind figure table is not a lookup change.** `drain` and `lag` are not on
`NodeState` — `drainMs` is computed in the solver and discarded. The datastore row reverses a
decision with recorded reasoning and a test asserting skew leads at index 0. The service row
silently deletes the `held` figure added last cycle. **Split it out**: its dependency is the
engine, not Phase 48.

**A word CAN already be a figure's value** — `Figure.read` returns `string | undefined`. The
obstacles are that the value column is right-anchored by design, and that `NodeState` has no
word-shaped field. UI.md's own examples are both wrong: `breakerOpen` was deleted with the
argument that the honest version is a Rule, and the autoscale ceiling is on the design rather
than on `NodeState`.

**`archetype → category` is not a function.** `cache.redis` is Storage and `cache.cdn` is
Traffic & Edge. A hue keyed on archetype gives the CDN the storage mauve. Keying on
`component.category` means keying on a free `z.string()`, so either the schema tightens it to
an enum — a registry change touching all nineteen files — or the table carries a default.

## 6. What is out of scope

- ~~**`facing` hysteresis**~~ **Closed by measurement**, not deferred. Zero of 112 flips
  reverse; every flip on a one-way drag is the board correctly noticing two cards changed
  places. Two pure candidates were measured and the deadband removes the same twelve at every
  width, which is the tell that it is still a step function. What is left is a hand wobbling
  on a threshold, which no sweep can size and nobody has reported. **Note that 50.1 reopens
  it by moving the threshold**, which is a reason to sequence 50 deliberately rather than a
  reason to reopen this.
- **Slot re-spacing's blast radius**, and it is one mechanism rather than a class
  _(measured 2026-09-09, `testbeds/slot-respacing.ts`)_. The headline number — drawing one
  edge redraws 1.6 to 2.0 others — counts any difference in the drawn polyline, and E5 does
  not forbid movement. It says a side "MAY make room", then forbids two narrower things.
  Split into what it forbids and what it permits, with collinear points removed so that a
  corner is a corner:

  - **No edge ever changes SIDE.** Zero, on every board measured. The fixed default holds.
  - **0.5 to 0.8 edges per new edge change SHAPE**, and **2,466 of the 2,467 are the same
    transition, `2 -> 4`.** A straight line gains a jog. Exactly one goes the other way.
  - The remaining 1.2 or so per new edge only SLIDE along a side they already had, which is
    the "may make room" the story permits.

  So the defect is precise: **re-spacing slides an anchor 12 units off the alignment that
  made a line straight.**

  **Repaired 2026-09-09, and it beats the rule it replaces on every axis measured.** A side
  has a FIXED row of five ports a grid step apart, which do not move when the count changes,
  and each edge takes the one nearest the MIDPOINT between its two cards. Over the corpus
  and two generated trees:

  |                  | drawn line |   turns | straight edges | straight → jogged |
  | ---------------- | ---------: | ------: | -------------: | ----------------: |
  | 2026-09-05 rule  |     38,256 |     337 |      39 of 106 |             2,466 |
  | five fixed ports | **33,744** | **332** |         **44** |             **4** |

  Three things this cost a wrong turn each, and each is worth more than the repair:

  - **Aiming at the far card does not work.** Both ends lean toward each other, overshoot,
    and swap, so the step survives inverted — and a second pass makes them oscillate rather
    than converge. The midpoint is what two ends can agree on, which is the reason the rule
    before 2026-09-05 aimed there.
  - **Sliding an overrunning run back inside the side gives up far too easily.** Four edges
    on a seven-port side overran by one, slid, underran the other end, and fell back to the
    centred layout. Clamping per index instead took the straight-to-jogged count from 840
    to 18.
  - **A tighter pitch measures better and is worse.** At 16 the transitions fall from 11 to
    4 — by taking the straight edges from 44 to 41. Cards sit on a 24 grid, so a pitch that
    does not divide 24 puts two cards' port lattices permanently out of phase and no edge
    between them can ever be straight. Fewer are straight, so fewer can lose it.

  **One port per side was measured and declined.** It is the most stable rule there is —
  nothing can move — and it draws 39,730 units of line, which is worse than the rule it
  would replace. Every edge leaves from one spot and the nested stubs pay for it in
  detours.

- ~~**Side capacity.**~~ **Answered by the face rather than built** _(measured 2026-09-09,
  `testbeds/side-capacity.ts`)_. It read "a vertical side is full at four edges and
  compresses silently past that. Wants the face landed first" — and the face is what moved
  it. The 192 card gives a side 144 units of span against 96, so it holds **7 edges at full
  pitch** where it held 5, compresses from 8, and does not let the dots touch until 11. Across every board we have —
  five starters authored and auto-laid, plus the hand-built board — **the busiest side
  carries 4.** The four that prompted the story was one short of the old wall; it is half of
  the new one. The compression is still silent and still unreached, and a mark for a state no
  board produces is what ADR-014 declines.
- **Edge-order dependence.** Two edges on one starter; documented; the fix is larger than the
  symptom.

## 7. Sequencing

**Forced:** 48 before everything; within it, item 1 before 2. 48's items 2, 5 and 7 before
49 — item 5 left that list on the 12-unit margin and came back with the 144-tall card (§2). All three landed 2026-09-07. Nothing is forced within 51; its items 1, 2, 4, 5 and 6 have
landed, and 3 and 7 landed on 2026-09-08. **Phase 51 is closed**, with item 3 answered
narrower than it was asked: on selection rather than board-wide.

**Chosen 2026-09-07: 48 → 51 → then 49 and 50**, complaint-first. 48 and 51 are closed;
49 is next and depends on nothing outstanding. The edges are what prompted
the audit, 51 is the cheapest of the three, and its last item makes every measurement after it
describe a board somebody could have built.

**One re-grouping the review argues for:** 48.4 (a selection keeps its shape) and 49.1 (the
carried card) want the same field, so 48.4 should move into 49 rather than be written twice.
That leaves 48 entirely decision-free except for item 2's snapping question.

## 8. The decisions this leaves

Six were open; five were settled on 2026-09-07 and recorded where they belong — the margin at
12 and the splice exception in `PLACEMENT.md`, the count's placement, the status fallback and
the crest over the top port in `UI.md` §2, and the fixed-side mark deferred in §4 — since re-opened.
What is left:

1. ~~**N2 under the new fixed side rule**~~ — **settled 2026-09-08 with 51.2: the grow paths keep
   the fixed side.** Measured rather than argued: a top or bottom pull would lose its side on 80% of
   the drops a hand could make, which is not the "usually" the other option needed. §4 has the
   table and `testbeds/pull-versus-facing.ts` produces it.
2. ~~**Off-ladder coordinates for a selection's followers**~~ — **settled 2026-09-08:
   normalise once at grab, and neither horn of the dilemma is taken.** The question assumed
   the only rigid formulation writes off-ladder coordinates. It does not, because `moveTo`
   snaps at the funnel and is IDEMPOTENT: send it a destination already on the ladder and it
   changes nothing. So take each follower's destination as `snapPoint(origin) + snappedDelta`
   rather than `origin + delta`. Every destination is on the ladder by construction, the
   funnel needs no escape hatch, and the relative offsets are constant from the first frame
   on. §3 item 1 has the consequence and the one thing it leaves to the implementer.

## 9. What the review changed

Three agents read this plan against the code. What they found, so the next reader knows which
parts were verified and which were merely written:

- **Two items were no-ops.** 48.3 (grow tests the card) is already true, measured four ways.
  48.4's stated recipe does nothing, because `moveTo` re-snaps.
- **Two were re-sized upward for reasons in the code**: 48.2 writes off-grid coordinates
  forever; 48.5 does not produce 24 units by snapping.
- **One mechanism claim was wrong**: `aimed` carries no positions, so 49.1 is a different
  change than described — and a better one, since a provisional design fixes group panels and
  labels for free.
- **One item is not implementable as written**: the splice under N4.
- **One item does not satisfy its own story**: the fixed-side mark.
- **Three latent bugs were found in passing**, none of them this work's subject:
  `labelledBounds` pads the wrong side by the wrong constant; Escape mid-drag clears the
  selection while the drag continues; `gesture.moved` is written and never read.
