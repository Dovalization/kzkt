# The edge model, audited — what it says, what it does, and the one-sentence version

_2026-09-10. Written after the Phase 51 follow-ups (`ec59a6e` to `9fd3559`) and the two
picker repairs still uncommitted in the working tree. Every defect below is reproduced by
`testbeds/edge-model-probes.ts`; nothing here is argued from reading alone._

**The complaint this answers**: "there seem to be a lot of bugs in the edge placement logic",
and the bar set for the answer — _the mental model has to be simple enough that its details
never need explaining, with no surprising behaviour._

**The finding in one paragraph.** The routing arithmetic is sound and the measurements behind
it hold. What is not sound is the set of RULES layered over it: seven writers and five clearers
of one three-field sidecar, each written in a different phase against a different default, and
no one place that states what an end IS. Ten behaviours contradict the stories in
`PLACEMENT.md`, and every one of them is a rule that the last inversion (ADR-037) made wrong
without anyone re-reading it. The repair is not ten patches. It is one sentence about what an
end is, and then making every writer say that sentence — most of them by deleting code.

## 1. The model as the code has it today

`EdgeRoute` is `{ from?: { side, slot? }, to?: { side, slot? }, via?: Point[] }`. Three fields,
and here is who writes and clears them now. `scope-edge-placement.md` §2.6 has the table from
three days ago; four rows of it are already false.

| Writer                 | Writes                                                         | Since              |
| ---------------------- | -------------------------------------------------------------- | ------------------ |
| `connectCommands`      | `from.side` and `to.side` always; `to.slot` on a dot           | ADR-037, `86fbc96` |
| `finishEdgeEnd`        | the dropped end's `{ side, slot }` on a dot; NOTHING on a face | `86fbc96`          |
| `placeNodeCommands`    | `from.side`, only while the drop agrees with the pull          | 51.2               |
| `spliceNodeCommands`   | `to.side` on the first half, `from.side` on the second         | Phase 49           |
| `segmentDragging`      | `via`                                                          | Phase 45           |
| `layeredLayout`        | `via`, for an edge it subdivided                               | Phase 48           |
| `designWithPendingEnd` | both sides, and the slot on the held end — PREVIEW only        | `fba98f4`          |

| Clearer             | Clears                                                            | When                   |
| ------------------- | ----------------------------------------------------------------- | ---------------------- |
| `releasedRoutes`    | the moved card's own end and `via`; the WHOLE route if both moved | every drag and nudge   |
| `arrangeCommands`   | whole route inside the selection; the inside end across it        | arrange                |
| context menu        | whole route ("Automatic route")                                   | asked for              |
| `keepsRoutesOnMove` | turns `releasedRoutes` OFF                                        | a preference, "Manual" |
| `reverseEdge`       | nothing — and should, see §2.4                                    |                        |

The number a reader has to hold in their head to predict the board is therefore **twelve**:
seven ways a route gets written and five ways one gets taken away, and the answer to "what
happens to this line if I do X" is the intersection of whichever rows apply.

## 2. Ten behaviours that contradict the stories

Each reproduced in `testbeds/edge-model-probes.ts` (P1–P10 there). The story each breaks is
`PLACEMENT.md`'s; the root cause names the function.

### 2.1 A pin loses its port to a free neighbour (P1) — E3

`alignedSlots` docstring: _"a pin wins its port outright and the free claims fill in around
it."_ Measured: one edge pinned to the centre port with two free neighbours, and the pin is
honoured in one of four configurations. In the other three a free claim whose midpoint rounds
to the pin's port takes it and the pin is shoved up one — silently, with the document unchanged.

Cause: a pin is fed into the same `rising`/`settled` passes as a preference, and those passes
assume the preferences arrive non-decreasing because `slotOrder` sorted the midpoints. A pin
breaks that premise. This is the mechanism behind "the ports jump up and down when cards are
dragged": dragging a third card moves a free claim's midpoint across the pin's port.

Fix: place pins first as fixed points, then fit each run of free claims into the gaps between
them (a free run that does not fit compresses within its gap). Pin/pin collision: earlier in
reading order wins, the loser steps outward. `scope-slot-control.md` §5 wrote this rule down
on 2026-09-06 and the build took the preference route instead.

### 2.2 The preview and the release disagree about the source side (P2) — E1

Pull a new edge from a card's TOP dot and drop it on a card to the right. The preview draws the
line leaving by the top for the whole drag; the release writes `from.side = right`, and the
line jumps on let-go.

Cause: `board.tsx` builds the pending end with `anchor.side = gesture.fromSide` and
`designWithPendingEnd` fixes that side; `connectCommands` ignores `fromSide` deliberately (51.2:
"what was dominated was fixing the side you PULLED from"). The decision was right and the
preview was never told.

### 2.3 Re-pointing an end onto a card's FACE keeps the old card's side, port and bend (P3) — E7, E2

Drag the `to` end of `a → b` off `b` and drop it on the face of `c`, which sits below `a`. The
route still reads `to: { side: left, slot: 0 }` — a side and a port chosen for `b` — and the
`via` still holds the bend drawn for the `a → b` corridor. The line leaves `a` to the right,
travels round, and enters `c` from the left at the top port, because that is what the sidecar
says. `finishEdgeEnd` writes nothing on a face ("nothing was asked for"), which was the right
rule while an absent entry meant floating and is the wrong one now that `connect` fixes both
ends: a face drop on a NEW edge gets the router's pick written; the same drop on an existing
edge keeps a stranger's.

### 2.4 Reversing an edge keeps its route the wrong way round (P4)

`reverseEdge` swaps the nodes and leaves `routes` alone, so `from: { side: right, slot: 0 }`,
chosen for `a`, now applies to `b`. Measured: `a → b` side by side draws `right → left`;
reversed it draws `b` leaving by its RIGHT — away from `a` — and looping back to enter `a` from
the left. The command's docstring covers the port keys and says nothing about the sidecar.

### 2.5 Carrying both cards of an edge together throws away its shape (P5) — N4a, E10

Select `a` and `b`, drag them 480 down as one. `releasedRoutes` sees both ends moved and emits
`unsetEdgeRoute`: the bend goes, both sides go, and an edge drawn `top → top` over a bend comes
back `right → left` straight. Nothing about the pair changed. A selection carried rigid keeps
"its shape exactly" (N4a) for the cards and not for the lines between them. `FORMAT.md` §6.1's
"drop `via` when either endpoint moves rather than translating" was written about ONE endpoint
moving; a common delta is a translation, and translating is exact.

### 2.6 A splice keeps the split edge's bend and drops the far card's pin (P6) — N3

`spliceNodeCommands` spreads `...design.routes[edgeId]` onto the first half, so a `via` placed
for `a → b` is now an instruction on `a → n`, and the corner it named is on the far side of `n`.
The onward edge `n → b` gets `from.side` and nothing else, so a port the reader had pinned on
`b` is gone. N3 says "neither `a` nor `b` moves"; `b`'s end moved.

### 2.7 A neighbour joining a side moves an untouched edge's corner (P7) — E5

Add `a → c` to a side already carrying `a → b`: `a → b`'s stub grows from 24 to 48 and its
Z's middle segment moves 12 units. The port held still, which is what `ec59a6e` bought, and the
corner did not. Cause: `standoff` in `resolveEdgeAnchors` is `ORTHOGONAL_STUB + index ×
STUB_PITCH` where `index` is the edge's position in the side's sort order — a neighbour-dependent
quantity by construction. `scope-edge-placement.md` §2.4 named this ("the stub is the edge's
INDEX") and the bent-edge exception at `f4aa8ab` repaired the case where it ate a bend, not the
case where it moves a corner.

### 2.8 Re-fixing an end's side keeps a bend that now draws a spike (P8) — E9

`fixEdgeSide(…, "top", 2)` on an edge carrying `via: [{200,150}]` keeps the `via`; the
resolved path is `[200,0] → [200,150] → [200,120]`: out to the waypoint and 30 units straight
back. A card MOVE drops the bend for exactly this reason; a side change, which moves the
anchor further, keeps it.

### 2.9 Two edges can be pinned to one port, and one of them is quietly moved (P9)

`candidateSlots` offers all five dots on a side, occupied or not, and a drop on an occupied one
writes the same `slot` a neighbour holds. `alignedSlots` then shoves one of them. The file can
say two things are in one place and the board draws them in two, with no mark on either.

### 2.10 Picking up one end moves the OTHER end's port in the preview (P10) — E7

`designWithPendingEnd` writes `[other]: { side: anchor.side }` over the anchored end's entry,
which drops its `slot`. Measured: the far end at port `y = 48` in the document is drawn at
`y = −48` for the whole drag and snaps back on release. E7's first bullet is "the other end
stays exactly where it is".

## 3. Rules that contradict each other, or describe a board that no longer exists

None of these is a defect on its own. Each is a place a reader of the code is told the wrong
thing, and together they are why the ten above went unnoticed.

- **"Fixed" means two things.** ADR-037 borrowed draw.io's fixed/floating for an END's side.
  `resolveEdgeAnchors` has `isFixed = (edge) => via.length > 0` — a BEND — and `isBent` twelve
  lines above it for the same predicate; `grow-node.ts` calls the same thing `fixed`. Four
  spellings of one predicate, one of them the canonical word for something else.
- **The panel's `route` row cannot tell a placed bend from a generated corridor.**
  `edge-declaration.ts`: _"The router never writes a `via`, so a bend is always somebody
  stating where the line goes."_ `layeredLayout` writes `via` for every edge it subdivides.
  After an arrange the panel says `route: yours` on lines nobody touched — and `PLACEMENT.md`
  §1 relies on this row being the thing that tells the two apart.
- **`claimSides` describes a `towards` it does not compute.** The comment says an edge carrying
  waypoints heads for the first of them; the code returns `other.position` unconditionally.
- **`keptWaypoints` exists for a case that no longer arises on its own.** Its docstring: the
  trim is for a stub that GREW past a waypoint. `f4aa8ab` gave bent edges the plain stub, so a
  stub never grows past a waypoint any more. What still reaches it is a STALE `via` — §2.3 and
  §2.8 — and `edge-bends.ts` then says the hidden waypoint "is still an instruction, and moving
  the node it hides behind brings it back", which is false: moving the node deletes it.
- **`edgePath`'s docstring cites `portAnchors`** ("every `in` on a card's left edge and every
  `out` on its right"), deleted at Phase 45 by the same file's own account.
- **`Hit.port.side: "in" | "out"`** is only ever constructed as `"out"`; the comments about an
  in-port falling through to the node describe a hit that cannot occur.
- **`AUTOMATIC` on `fixEdgeSide`** has no caller outside a test. `releaseEdgeEnd` is what the
  board actually does.
- **`stored()` in `route-commands.ts`** is re-spelled inline in `segmentDragging.settleSegment`.
- **`sameRoute` in `arrange-commands.ts`** compares sides and `via` and not slots.
- **The "Edge routing: Automatic / Manual" preference** is a global switch that makes the same
  drag do two different things to the same edge, which is P3 ("nothing invisible decides
  behaviour") violated by a setting. Its copy has been rewritten three times because the
  behaviour underneath it kept moving. It exists because the model could not decide; a model
  that can does not need it.
- **`scope-edge-placement.md` §2.6** still says `connect` pins `from.side` only.

## 4. How many things a reader has to know today

Counted against `PLACEMENT.md`'s own bar — "as little argument as possible":

1. An edge starts with both sides held, at sides the board chose.
2. A dot holds a port as well; a face holds a side only.
3. A held side re-picks when the card it is on moves — but not when the other card moves.
4. Unless both cards moved, when everything re-picks.
5. Unless the preference says Manual, when nothing does.
6. A bend survives a neighbour arriving and dies when either card moves — but survives a
   re-point and a side change (§2.3, §2.8).
7. An arrange clears everything inside the selection and half of what crosses it.
8. A splice keeps the first half's bend and loses the far end's port (§2.6).
9. Reversing keeps the route (§2.4).
10. A pinned port holds unless a neighbour's midpoint wants it (§2.1).
11. The square-versus-circle handle marks a held SIDE, which is every end, so it says nothing.
12. What the preview shows is what you get, except for the source side (§2.2) and the far
    end (§2.10).

Rules 4, 5, 8, 9, 10, 11 and 12 are defects or leftovers. Rules 1–3, 6 and 7 are the model,
and even those are three rules where one would do.

## 5. draw.io, read from source

Cloned to `~/Developer/drawio` for this read (no copy existed on the machine); mxGraph is
draw.io's own fork at `src/main/webapp/mxgraph/src/`, with draw.io's overrides in
`js/grapheditor/Graph.js`. What matters for us, with the function that settles each point:

**An end has two states and no third.** `mxConnectionConstraint` is a relative point on the
shape's bounds, or `point == null`. `mxGraph.getConnectionConstraint` reads `exitX/exitY` or
`entryX/entryY` off the edge style and returns a constraint EITHER way — a null point is the
floating case (`mxCellState.isFloatingTerminalPoint`). There is no "this side, any point"
state. Our `{ side }` without a slot is a state draw.io does not have.

**Floating is re-solved on every validate, from geometry alone.** `mxGraphView.updateEdgeState`
runs fixed ends, then the router, then `updateFloatingTerminalPoints`, target first: each
floating end is the perimeter point toward `getNextPoint` — the first waypoint if there is one,
else the other terminal's centre (`mxPerimeter.RectanglePerimeter`, with the orthogonal branch
dropping straight when the next point is inside the side's band). Nothing is stored. That is
our all-floating column, and it flips.

**Parallel floating edges overlap.** Perimeter functions are pure in (bounds, next point) and
`OrthConnector`'s default constraint is `[0.5, 0.5]` on both ends, so every floating orthogonal
edge on a side leaves from its centre line. `mxParallelEdgeLayout` exists as an explicit layout
that adds one waypoint per edge; nothing in the default editing path spreads them. Our lattice
is a genuine improvement over the model we borrowed the words from.

**The drop rule is exactly ours, and it was ours first by two days.** `mxConstraintHandler`
shows the shape's connection points on focus and keeps `currentFocusArea` — the hysteresis
`candidateNodeAt` credits it for. `mxEdgeHandler.mouseUp`: a focus icon under the pointer
writes `exitX/exitY` (fixed); the shape highlight writes a null constraint (floating). Outline
connect — Shift, or a two-second hover — writes a fixed point at the pointer's relative
position. draw.io draws `fixedHandleImage` on an end that has a constraint, on selection.

**A shape moving clears NOTHING on its edges.** `resetEdgesOnMove = false`,
`resetEdgesOnResize = false`, and draw.io additionally sets `resetEdgesOnConnect = false`.
`cellsMoved` translates the cell and calls `resetEdges` only under that flag, and `resetEdge`
clears only `geo.points` in any case — no path in a move or resize touches `exitX/entryX`. A
fixed point moves with its shape because it is relative. A waypoint on an edge whose one
terminal moved STAYS where it was, in parent coordinates, and the floating end re-aims at it.
An edge whose both terminals move is translated with its waypoints
(`mxGeometry.translate`, `TRANSLATE_CONTROL_POINTS = true`). Reconnecting an end keeps
waypoints too, after `mxEdgeSegmentHandler.connect` merges collinear segments.

**Segment dragging is ours.** `mxEdgeSegmentHandler` puts a `col-resize`/`row-resize` handle
on every segment; dragging one moves both its corners on one axis; the preview reruns fixed
ends, router, floating ends, so a floating end re-aims at the moved corner live. On mouse-up
the points are written and `SegmentConnector` walks them alternating orientation per hint —
`throughWaypoints` is the same walk.

**The one thing worth taking, and it is the answer to "do the edges do too much
automatically?"** draw.io automates exactly one thing: where a FLOATING end meets its shape.
It never un-does a decision — a fixed point, a waypoint — on the reader's behalf, under any
edit. Our board automates the same choosing and then adds five ways of un-choosing (§1,
second table). Every defect in §2 except 2.1 and 2.7 is in the un-choosing. draw.io's price is
visible on any diagram there: a waypoint left behind by a moved shape, with the line dutifully
going through it. Ours is that a bend somebody placed vanishes on a move they did not think
was about it.

## 6. The one-sentence model, and three it beat

**Decided 2026-09-10, walking this note with the user, and recorded as ADR-039.** Two states,
as §6.1 recommends. A bend OUTLIVES a move — draw.io's rule, the option §6.1's last paragraph
offers — so the sentence's last clause is _"stays until you straighten it"_ and `keptWaypoints`
stays for the waypoint a side change leaves behind a stub. Arrange keeps clearing. P7 stays
and is stated in E5. `docs/roadmaps/52-yours-or-the-boards.md` is the build.

**Two questions asked while this was being written, answered first.** _Is this about the
simulation?_ No — nothing in this note touches `solve()`, a number, or a finding; `routes` is a
sidecar the canonical form drops, and every defect above is a line drawn in the wrong place. _Do
the edges do too much automatically?_ Half right, and the half matters. The board does two
automatic things: it CHOOSES where an end you did not aim should go, and it UN-CHOOSES things
you did — a port, a bend — when some later edit makes it think they are stale. draw.io does the
first and never the second (§5). Choosing is not the problem; a reader will not aim every end
and `facing` picks well. Un-choosing is where seven of the ten defects live, and it is what a
reader experiences as a surprise, because the trigger is an edit they did not think was about
that line. The sentence below keeps the choosing and cuts the un-choosing to one trigger, and
§6.1's last paragraph is the decision about whether to cut it to zero.

### 6.1 Recommended — "yours or the board's"

> **Every end of a line is either on a port you chose, or wherever the board thinks best.**
> You choose by dropping on a dot. The board chooses when you drop on a card, and it chooses
> again only when you move that card. A bend you dragged stays until either card moves.

That is the whole model. Two kinds of end, one kind of bend, one trigger. Everything in §2 and
§3 either follows from it or is deleted by it:

| Today                                                                                 | Under the sentence                                                                                                                                                          |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{ side }` and `{ side, slot }` are both "fixed"                                      | `slot` present = **yours**; `side` alone = **the board's**. The file already says this — a dot always writes a slot since `86fbc96`, a face never does. Nothing to migrate. |
| Handle: square if `side` set (every end)                                              | Square if `slot` set. E13 answered, board-wide, and rare by arithmetic.                                                                                                     |
| Move releases the moved end, side and slot                                            | Move re-picks the board's ends on the moved card; **yours stay**. Answers the handoff's open question.                                                                      |
| Carry both: clear everything                                                          | Translate `via` by the delta; touch nothing else.                                                                                                                           |
| Re-point onto a face: write nothing                                                   | Write the board's pick, as `connect` does; drop `via`.                                                                                                                      |
| Re-point onto a dot / change a side: keep `via`                                       | Drop `via`. A bend is about two anchors, and one just moved.                                                                                                                |
| Reverse: keep the route                                                               | Swap `from` and `to`.                                                                                                                                                       |
| Splice: spread the old route                                                          | First half keeps `from`, gets the board's `to`; second half gets the board's `from` and the old `to`. No `via` on either.                                                   |
| Arrange: clear inside, release the inside end                                         | Same rule as a move, applied to every card the arrange moved. One code path.                                                                                                |
| Pin as a preference                                                                   | Pin as a fixed point; free claims fill the gaps.                                                                                                                            |
| Occupied dot offered                                                                  | Occupied dots are not offered (draw.io hides nothing here and overlaps; we have a lattice, so we can decline).                                                              |
| Preview fixes the pulled side                                                         | Preview and release call ONE function that says what the route will be.                                                                                                     |
| Automatic / Manual preference                                                         | Deleted. "Yours stay, the board's follow the card" is the only mode.                                                                                                        |
| `keptWaypoints`, `drawnBends`' hidden-waypoint case, `declaredAt` in `segmentHandles` | Deleted: with `via` dropped on every anchor change, a waypoint is never behind a stub.                                                                                      |

What it does NOT change: `facing`, `alignedSlots`' lattice, `clearTurns`, the lanes, the stub
nesting, `slotOrder`. The arithmetic stays; the rules over it shrink to one.

**The measured decision it keeps.** "The board chooses again only when you move that card" is
`dd22b25`'s own-ends-release, which beat full floating on five of six boards and flips nothing
on a card nobody touched. The sentence is that mechanism stated for a reader rather than a
patch on the inversion.

**The one decision left in it: does a bend outlive a move?** The sentence says no, which is
Phase 45's rule and `FORMAT.md` §6.1's SHOULD. draw.io says yes — a waypoint is never cleared
by a move, the floating end re-aims at it, and the reader straightens it when they want to. The
case for draw.io's answer is the bar this note was set: a bend that vanishes because a card
was moved is the board un-choosing, and it is the one un-choosing the sentence keeps. The case
against is on any draw.io diagram: a line detouring through a point in empty space that meant
something last week. If "no surprising behaviour" outranks "no route nobody chose", take
draw.io's rule and the sentence loses its last clause: _a bend you dragged stays until you
straighten it._ Either is one sentence; this is the reader's call, and it reverses a recorded
decision, so it should be an ADR rather than a commit.

**What it costs.** One schema-level meaning change with no schema change: `slot` becomes
load-bearing as provenance. `FORMAT.md` §6.1 gains a sentence. The end-handle mark moves from
`side` to `slot`, which makes it rare again (one end in seven on the hand-built board, the
number `f3ccdf7` found). And §2.7 stays: a corner moving 12 units when a neighbour joins is
the nesting's price, and it is worth stating in E5 rather than pretending it is not there.

### 6.2 Rejected — "everything is a port" (schematic editors, Factorio)

Every end always occupies a specific port; the board assigns a free one at creation and
never touches it. The simplest possible statement — "a line is plugged in until you unplug
it" — and it is the all-fixed column in `testbeds/stale-sides.ts`: 5664 units of line after
twelve edits against 3492, with half of every end pointing at where a card used to be. The
board's re-pick on move is worth its one clause.

### 6.3 Rejected — draw.io's model whole

Floating ends re-derived from the perimeter toward the next point, no lattice, parallel edges
overlapping until fixed by hand. Rejected on our own measurement: all-floating flips a side 16
times over one sweep of the hand-built board, and the lattice is what holds ports still when a
neighbour arrives (2,466 jogs to 4). What is worth taking is narrower and §5 names it.

### 6.4 Considered — bends as objects (Blender's reroute nodes)

`UI.md` §5 records the trade. Not needed for this: the bend rule in the sentence is already one
clause, and an object model would add a selectable thing to a board whose P1 complaint is about
things moving that were not touched.

## 7. Simplifications the code can take regardless

In the order they pay off, each independent of the model decision:

1. **One function decides what a release writes, and the preview calls it.** `routeAfterRelease
(design, gesture, hit) → EdgeRoute | undefined`, used by `finishNewEdge`, `finishEdgeEnd` and
   `designWithPendingEnd`. E1 and E8 by construction; deletes `PendingEnd.anchor.side`,
   `Gesture.newEdge.fromSide`'s second job, and `edgeEnd.anchorSide`.
2. **One predicate for "has a bend"**, exported once, four call sites.
3. **Delete `keepsRoutesOnMove`** and `BoardSettings`' routing control.
4. **Delete `AUTOMATIC`** and the branch in `fixEdgeSide`; `releaseEdgeEnd` is the clearer.
5. **`stored()` once.** `settleSegment` calls it.
6. **`Hit.port.side`** goes; `candidateAnchors` and `candidateSlots` become one function that
   offers the centre port at rest and five in the air, each tagged with its slot — which also
   lets a PULL name its start port, closing the deferred asymmetry for free.
7. **`reverseEdge` swaps the route** in the package, where the command lives.
8. **`keptWaypoints` and everything that reads it** go once `via` is dropped on every anchor
   change: `throughWaypoints` walks `declared` directly, `segmentHandles` loses `declaredAt`,
   `drawnBends` becomes `route.via`.

## 8. What would make this wrong

- **If readers pin a port meaning "this side" rather than "this dot"**, then "yours stay
  through a move" strands ports on the side a card left. `scope-slot-control.md` §10 raised
  this; the counter is unchanged — the face is the larger target and means "you choose" —
  and the way to find out is still to watch someone.
- **If the far end SHOULD re-pick when the near card moves.** The sentence says it does not,
  on `dd22b25`'s measurement. That measurement is line length; nobody has measured whether a
  reader prefers a shorter line over a far end that holds still.
- **If §2.7 is the complaint.** A 12-unit corner move on an untouched edge is small and it is
  the one thing in §2 the sentence leaves alone. If it is what "jumps" means in practice, the
  nesting needs re-keying on something intrinsic, and that is a routing change rather than a
  rule change.
