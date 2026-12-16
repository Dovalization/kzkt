# The edge model, audited: what it says, what it does, and the model in one sentence

_2026-09-10. This note came after the Phase 51 follow-ups (`65196e0` to `ebe8674`). Two picker
repairs were then in the working tree and not committed. `testbeds/edge-model-probes.ts`
reproduces each defect below, so each claim has a measurement behind it._

**The complaint.** The product owner said: "there seem to be a lot of bugs in the edge placement
logic". They also set the bar for the answer. The mental model must be simple enough that nobody
has to explain its details, and it must not surprise the user.

**The finding.** The routing arithmetic is correct, and the measurements behind it are correct.
The rules over the arithmetic are not correct. Seven functions write the route sidecar, which has
three fields, and five functions clear it. A different phase wrote each function, against a
different default. No document says what an end is.

Ten behaviours contradict the stories in `PLACEMENT.md`. The last change of the default (ADR-037)
made each of these rules wrong, and nobody read the rules again after it. Ten patches do not
repair them. One sentence repairs them, and that sentence says what an end is. Each writer then
obeys that sentence, and for most writers the change is a deletion.

## 1. The model as the code has it today

`EdgeRoute` has three optional fields. `from` and `to` each hold a `side` and an optional `slot`,
and `via` holds a list of points. The two tables below show which functions write these fields
and which functions clear them.
`scope-edge-placement.md` §2.6 has the table from three days before this note. Four rows of that
table are now false.

| Writer                 | Writes                                                                  | Since              |
| ---------------------- | ----------------------------------------------------------------------- | ------------------ |
| `connectCommands`      | `from.side` and `to.side` always, and `to.slot` on a dot                | ADR-037, `7c18182` |
| `finishEdgeEnd`        | the `{ side, slot }` of the dropped end on a dot, and nothing on a face | `7c18182`          |
| `placeNodeCommands`    | `from.side`, only when the drop agrees with the pull                    | 51.2               |
| `spliceNodeCommands`   | `to.side` on the first half, and `from.side` on the second half         | Phase 49           |
| `segmentDragging`      | `via`                                                                   | Phase 45           |
| `layeredLayout`        | `via`, for each edge that it divides                                    | Phase 48           |
| `designWithPendingEnd` | both sides, and the slot on the held end. Preview only.                 | `84053ee`          |

| Clearer             | Clears                                                                                   | When                   |
| ------------------- | ---------------------------------------------------------------------------------------- | ---------------------- |
| `releasedRoutes`    | the end on the moved card, and `via`. The whole route if both cards moved.               | each drag and nudge    |
| `arrangeCommands`   | each whole route inside the selection, and the inside end of a route across its boundary | arrange                |
| context menu        | the whole route ("Automatic route")                                                      | on request             |
| `keepsRoutesOnMove` | stops `releasedRoutes`                                                                   | a preference, "Manual" |
| `reverseEdge`       | nothing, but it must. See §2.4.                                                          |                        |

Thus a user must know **twelve** rules to predict the board. Seven rules write a route, and five
rules remove a route. The answer to "what happens to this line if I do X?" is the intersection of
the rows that apply.

## 2. Ten behaviours that contradict the stories

`testbeds/edge-model-probes.ts` reproduces each behaviour, as P1 to P10. Each heading names the
story in `PLACEMENT.md` that the behaviour breaks, and each cause names the function.

### 2.1 A pin loses its port to a free neighbour (P1) — E3

The docstring of `alignedSlots` says: _"a pin wins its port outright and the free claims fill in
around it."_ The measurement used one edge with a pin on the centre port, and two free
neighbours. The pin kept its port in one of four configurations. In the other three, a free claim
takes the port when its midpoint rounds to that port. The pin moves up one port. Nothing shows
this, and the document does not change.

**Cause.** The `rising` and `settled` passes treat a pin as a preference. These passes expect the
preferences in non-decreasing order, because `slotOrder` sorted the midpoints. A pin breaks that
premise. This mechanism causes the complaint that the ports jump up and down when you drag
cards. When you drag a third card, the midpoint of a free claim moves across the port of the
pin.

**Fix.** Put the pins first, as fixed points. Then fit each run of free claims into the gaps
between the pins. A free run that does not fit becomes smaller inside its gap. When two pins
collide, the pin that is first in reading order wins, and the other pin moves outward.
`scope-slot-control.md` §5 gave this rule on 2026-09-06, but the build used the preference
instead.

### 2.2 The preview and the release disagree about the source side (P2) — E1

Pull a new edge from the top dot of a card, and drop it on a card to the right. During the drag,
the preview draws the line out of the top. The release writes `from.side = right`, and the line
jumps when you release the button.

**Cause.** `board.tsx` makes the pending end with `anchor.side = gesture.fromSide`, and
`designWithPendingEnd` fixes that side. `connectCommands` ignores `fromSide` on purpose. In Step 51.2,
a fixed pulled side lost to another option on each measure. That decision was correct, but nobody
changed the preview to agree with it.

### 2.3 A re-point onto the face of a card keeps the side, port and bend of the old card (P3) — E7, E2

Drag the `to` end of `a → b` away from `b`, and drop it on the face of `c`, below `a`. The route
still says `to: { side: left, slot: 0 }`, which is a side and a port for `b`. The `via` still
holds the bend for the `a → b` corridor. The line goes out of `a` to the right, goes around, and
goes into `c` from the left at the top port. The sidecar tells it to do this.

`finishEdgeEnd` writes nothing on a face, because the user asked for nothing. That rule was
correct when an absent entry meant a floating end. The rule is wrong now, because `connect`
fixes both ends. A
face drop on a new edge writes the choice of the router. The same drop on an existing edge keeps
a choice that was made for a different card.

### 2.4 A reversed edge keeps its route the wrong way round (P4)

`reverseEdge` swaps the nodes and does not change `routes`. Thus `from: { side: right, slot: 0 }`,
a side and a port for `a`, now applies to `b`. In the measurement, `a` and `b` are side by side,
and `a → b` draws `right → left`. The reversed edge goes out of the right side of `b`, away from
`a`, and turns back to go into `a` from the left. The docstring of the command tells about the
port keys, and it says nothing about the sidecar.

### 2.5 A carry of both cards of an edge removes its shape (P5) — N4a, E10

Select `a` and `b`, and drag them 480 units down together. `releasedRoutes` sees that both ends
moved, and it emits `unsetEdgeRoute`. The bend goes, and both sides go. An edge drawn
`top → top` over a bend becomes a straight `right → left` edge. Nothing changed between the two
cards.

N4a says that a selection carried as one keeps "its shape exactly". The cards keep their shape,
but the lines between them do not. `FORMAT.md` §6.1 told an editor to drop `via` when one
endpoint moves, and not to translate the points. That clause was about a move of one endpoint.
A common delta is a translation, and a translation is exact.

### 2.6 A splice keeps the bend of the split edge and drops the pin on the far card (P6) — N3

`spliceNodeCommands` copies `...design.routes[edgeId]` onto the first half. Thus a `via` for
`a → b` is now an instruction on `a → n`, and its corner is on the far side of `n`. The second
edge, `n → b`, gets `from.side` and nothing more, so the pin that the user put on `b` is gone. N3
says "neither `a` nor `b` moves", but the end on `b` moved.

### 2.7 A new neighbour on a side moves the corner of an untouched edge (P7) — E5

Add `a → c` to a side that already has `a → b`. The stub of `a → b` grows from 24 to 48, and the
middle segment of its Z moves 12 units. The port stays in position, because of `65196e0`. The
corner moves.

**Cause.** In `resolveEdgeAnchors`, `standoff` is `ORTHOGONAL_STUB + index × STUB_PITCH`. Here
`index` is the position of the edge in the sort order of the side, so its value changes with the
neighbours, by design. `scope-edge-placement.md` §2.4 named this ("the stub is the edge's
INDEX"). The exception for bent edges at `2e4199c` repaired the case where the stub removed a
bend. It did not repair the case where the stub moves a corner.

### 2.8 A new fixed side for an end keeps a bend that now draws a spike (P8) — E9

Apply `fixEdgeSide(…, "top", 2)` to an edge with `via: [{200,150}]`. The `via` stays, and the
resolved path is `[200,0] → [200,150] → [200,120]`. The path goes out to the waypoint, then 30
units straight back. A card move drops the bend for this reason. A side change moves the anchor
more, but it keeps the bend.

### 2.9 Two edges can have a pin on one port, and the board moves one of them with no mark (P9)

`candidateSlots` offers all five dots on a side, and the occupied dots too. A drop on an occupied
dot writes the `slot` that a neighbour holds. `alignedSlots` then pushes one of the two ends away.
The file can say that two ends are in one place, and the board draws them in two places, with no
mark on either end.

### 2.10 A held end moves the port of the other end in the preview (P10) — E7

`designWithPendingEnd` writes `[other]: { side: anchor.side }` over the entry of the anchored
end, and this drops its `slot`. In the measurement, the far end is at port `y = 48` in the
document. The preview draws it at `y = −48` for the whole drag, and it jumps back on release. The
first bullet of E7 is "the other end stays exactly where it is".

## 3. Rules that contradict each other, or that describe a board that no longer exists

None of these items is a defect alone. Each is a place where the code tells a person who reads it
the wrong thing. Together, they are the reason why nobody saw the ten defects above.

- **"Fixed" has two meanings.** ADR-037 took the draw.io words "fixed" and "floating" for the
  side of an end. `resolveEdgeAnchors` has `isFixed = (edge) => via.length > 0`, which is a bend.
  Twelve lines above it, `isBent` is the same predicate, and `grow-node.ts` calls the same thing
  `fixed`. One predicate has four names, and one of them is the canonical word for a different
  thing.
- **The `route` row in the panel cannot tell a placed bend from a generated corridor.**
  `edge-declaration.ts` says: _"The router never writes a `via`, so a bend is always somebody
  stating where the line goes."_ But `layeredLayout` writes `via` for each edge that it divides.
  After an arrange, the panel says `route: yours` on lines that nobody touched. `PLACEMENT.md` §1
  uses this row to tell the two apart.
- **`claimSides` describes a `towards` that it does not compute.** The comment says that an edge
  with waypoints aims at the first waypoint. The code always returns `other.position`.
- **`keptWaypoints` is for a case that does not occur alone now.** Its docstring says that the
  trim is for a stub that grew past a waypoint. `2e4199c` gave bent edges the plain stub, so a
  stub does not grow past a waypoint now. The only input that still gets to the trim is an old
  `via`, as in §2.3 and §2.8. `edge-bends.ts` then says that the hidden waypoint "is still an
  instruction, and moving the node it hides behind brings it back". The claim is false, because
  a move of the node deletes the waypoint.
- **The docstring of `edgePath` cites `portAnchors`** ("every `in` on a card's left edge and
  every `out` on its right"). The same file says that Phase 45 deleted `portAnchors`.
- **`Hit.port.side: "in" | "out"`** is always `"out"`. The comments say that a hit on an in-port
  goes through to the node. That hit cannot occur.
- **`AUTOMATIC` on `fixEdgeSide`** has no caller outside a test. The board uses `releaseEdgeEnd`.
- **`stored()` in `route-commands.ts`** has a second, inline copy in
  `segmentDragging.settleSegment`.
- **`sameRoute` in `arrange-commands.ts`** compares the sides and the `via`, but not the slots.
- **The "Edge routing: Automatic / Manual" preference** is a global switch. With it, the same
  drag does two different things to the same edge. Thus a setting breaks P3 ("nothing invisible
  decides behaviour"). Its text changed three times, because the behaviour below it changed. The
  model did not decide, so the preference decides for it. A model that decides does not need a
  preference.
- **`scope-edge-placement.md` §2.6** still says that `connect` fixes only `from.side`.

## 4. How many rules a user must know today

This count uses the bar in `PLACEMENT.md`: "as little argument as possible".

1. An edge starts with both sides held, at sides that the board chose.
2. A dot also holds a port. A face holds only a side.
3. The board chooses a held side again when its card moves, but not when the other card moves.
4. If both cards moved, the board chooses everything again.
5. If the preference says Manual, the board chooses nothing again.
6. A bend stays when a neighbour arrives, and goes when one of the two cards moves. But it stays
   after a re-point and after a side change (§2.3, §2.8).
7. An arrange clears each route inside the selection, and half of each route across its
   boundary.
8. A splice keeps the bend on the first half, and loses the port of the far end (§2.6).
9. A reverse keeps the route (§2.4).
10. A pin holds its port, except when the midpoint of a neighbour wants that port (§2.1).
11. The square handle, as opposed to the circle, marks a held side. Each end has a held side, so
    the mark tells nothing.
12. The preview shows what you get, except for the source side (§2.2) and the far end (§2.10).

Rules 4, 5, 8, 9, 10, 11 and 12 are defects, or rules left from an earlier model. Rules 1 to 3, 6
and 7 are the model. Even those are three rules where one rule is sufficient.

## 5. draw.io, from its source code

This note used a clone of draw.io at `~/Developer/drawio`. No copy was on the machine before.
mxGraph is the draw.io fork at `src/main/webapp/mxgraph/src/`, and the draw.io overrides are in
`js/grapheditor/Graph.js`. The paragraphs below give the points that are important for us, with
the function that settles each point.

**An end has two states, and no third state.** `mxConnectionConstraint` is a relative point on
the bounds of the shape, or `point == null`. `mxGraph.getConnectionConstraint` reads
`exitX/exitY` or `entryX/entryY` from the edge style, and it returns a constraint in both cases.
A null point is the floating case (`mxCellState.isFloatingTerminalPoint`). There is no state for
"this side, any point". Our `{ side }` without a slot is a state that draw.io does not have.

**draw.io solves each floating end again on each validate, from the geometry only.**
`mxGraphView.updateEdgeState` runs the fixed ends, then the router, then
`updateFloatingTerminalPoints`, target first. Each floating end is the perimeter point in the
direction of `getNextPoint`. That point is the first waypoint if there is one, and otherwise the
centre of the other terminal (`mxPerimeter.RectanglePerimeter`).

The orthogonal branch drops straight when the next point is inside the band of the side. draw.io
stores nothing. Our all-floating column measures this behaviour, and it flips.

**Parallel floating edges overlap.** The perimeter functions are pure in (bounds, next point).
The default constraint of `OrthConnector` is `[0.5, 0.5]` on both ends. Thus each floating
orthogonal edge on a side goes out from the centre line of that side.

`mxParallelEdgeLayout` is an explicit layout that adds one waypoint to each edge. Nothing in the
default edit path spreads the edges. Our lattice is a real improvement on the model that gave us
the words.

**The drop rule is the same as ours, and our rule came two days before this read.**
`mxConstraintHandler` shows the connection points of the shape on focus, and keeps
`currentFocusArea`. `candidateNodeAt` names `currentFocusArea` as the source of its hysteresis.

In `mxEdgeHandler.mouseUp`, a focus icon under the pointer writes `exitX/exitY`, which is a fixed
end. The highlight of the shape writes a null constraint, which is a floating end. Outline
connect, with Shift or a hover of two seconds, writes the relative position of the pointer as a
fixed point. On a selected edge, draw.io draws `fixedHandleImage` on each end that has a
constraint.

**A move of a shape clears nothing on its edges.** `resetEdgesOnMove = false` and
`resetEdgesOnResize = false`, and draw.io also sets `resetEdgesOnConnect = false`. `cellsMoved`
translates the cell, and calls `resetEdges` only when that flag is set. Also, `resetEdge` clears
only `geo.points`, so no path in a move or a resize touches `exitX/entryX`.

A fixed point moves with its shape, because it is relative. When one terminal of an edge moves, a
waypoint on the edge stays where it was, in parent coordinates. The floating end then aims at it
again.

When both terminals move, draw.io translates the edge with its waypoints
(`mxGeometry.translate`, `TRANSLATE_CONTROL_POINTS = true`). A reconnect of an end also keeps the
waypoints, after `mxEdgeSegmentHandler.connect` merges collinear segments.

**The segment drag is the same as ours.** `mxEdgeSegmentHandler` puts a `col-resize` or
`row-resize` handle on each segment. A drag of a segment moves its two corners on one axis. The
preview runs the fixed ends, the router and the floating ends again, so a floating end aims at
the moved corner during the drag.

On mouse-up, draw.io writes the points, and `SegmentConnector` walks them. The walk changes
orientation at each hint. `throughWaypoints` is the same walk.

**The one thing to take from draw.io is the answer to "do the edges do too much
automatically?"** draw.io does one thing automatically: it finds where a floating end meets its
shape. It never removes a decision for the user, under any edit. A fixed point and a waypoint are
decisions. Our board makes the same choice, and then adds five ways to remove a choice (§1,
second table). Each defect in §2, except 2.1 and 2.7, is in this removal.

The price of the draw.io rule is visible on many draw.io diagrams. A moved shape leaves a
waypoint in empty space, and the line still goes through it. Our price is that a bend disappears
after a move that did not seem to be about that bend.

## 6. The model in one sentence, and three models that it beat

**The product owner made the decision on 2026-09-10, in a review of this note, and ADR-039
records it.** The model has two states, as §6.1 recommends. A bend stays after a move. The draw.io
rule says the same, and the last paragraph of §6.1 offers it as an option. Thus the last clause of
the sentence is _"stays until you straighten it"_.

`keptWaypoints` stays, for a waypoint that a side change puts behind a stub. Arrange still clears
routes. P7 stays, and E5 states it. `docs/roadmaps/52-yours-or-the-boards.md` records the build.

**Two questions, and their answers.**

_Is the note about the simulation?_ No. Nothing in this note changes `solve()`, a number or a
finding. `routes` is a sidecar, and the canonical form does not include it. Each defect above is
a line that the board draws in the wrong place.

_Do the edges do too much automatically?_ Half of that idea is true, and that half is important.
The board does two automatic things. It chooses a place for an end that the user did not aim. It
also removes a choice that the user made, such as a port or a bend, when a later edit makes the
choice look old. draw.io does the first thing and never does the second (§5).

The first thing is not the problem. A user does not aim every end, and `facing` chooses well.
Seven of the ten defects are in the second thing. The user feels it as a surprise, because the
edit that causes it does not seem to be about that line. The sentence below keeps the first
thing. It keeps one cause for the second thing, and the last paragraph of §6.1 asks if that cause
must also go.

### 6.1 Recommended: "yours or the board's"

> **Every end of a line is either on a port you chose, or wherever the board thinks best.**
> You choose by dropping on a dot. The board chooses when you drop on a card, and it chooses
> again only when you move that card. A bend you dragged stays until either card moves.

The whole model is in that sentence: two kinds of end, one kind of bend, and one trigger. Each item in §2 and
§3 follows from the sentence, or the sentence deletes it.

| Today                                                                                           | Under the sentence                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{ side }` and `{ side, slot }` are both "fixed"                                                | A `slot` means **yours**, and a `side` alone means **the board's**. The file already says this: since `7c18182`, a dot always writes a slot, and a face never does. No migration is necessary. |
| The handle is square if `side` is set, which is every end                                       | Square if `slot` is set. This answers E13 for the whole board, and the arithmetic makes the square rare.                                                                                       |
| A move releases the moved end, side and slot                                                    | A move chooses the board's ends on the moved card again. **Yours stay.** This answers the open question of the handoff.                                                                        |
| A carry of both cards clears everything                                                         | Translate `via` by the delta. Touch nothing more.                                                                                                                                              |
| A re-point onto a face writes nothing                                                           | Write the board's choice, as `connect` does. Drop `via`.                                                                                                                                       |
| A re-point onto a dot, or a side change, keeps `via`                                            | Drop `via`. A bend is about two anchors, and one of them moved.                                                                                                                                |
| A reverse keeps the route                                                                       | Swap `from` and `to`.                                                                                                                                                                          |
| A splice copies the old route                                                                   | The first half keeps `from` and gets the board's `to`. The second half gets the board's `from` and the old `to`. Neither half gets a `via`.                                                    |
| An arrange clears the routes inside, and releases the inside end                                | The same rule as a move, for each card that the arrange moved. One code path.                                                                                                                  |
| A pin is a preference                                                                           | A pin is a fixed point. Free claims fill the gaps.                                                                                                                                             |
| The board offers an occupied dot                                                                | The board does not offer an occupied dot. draw.io hides nothing here, and its edges overlap. We have a lattice, so we can refuse the dot.                                                      |
| The preview fixes the pulled side                                                               | The preview and the release call one function that gives the route.                                                                                                                            |
| The Automatic / Manual preference                                                               | Deleted. "Yours stay, the board's follow the card" is the only mode.                                                                                                                           |
| `keptWaypoints`, the hidden-waypoint case of `drawnBends`, and `declaredAt` in `segmentHandles` | Deleted. Each anchor change drops `via`, so a waypoint is never behind a stub.                                                                                                                 |

The sentence does not change `facing`, the lattice of `alignedSlots`, `clearTurns`, the lanes,
the stub nesting or `slotOrder`. The arithmetic stays, and the rules over it become one rule.

**The measured decision that it keeps.** "The board chooses again only when you move that card"
is the own-ends release of `f0f9c66`. That rule beat full floating on five of six boards, and it
flips nothing on a card that nobody touched. The sentence states that mechanism for a user, and
it is not a patch on the inversion.

**The one decision that is left: does a bend stay after a move?**

The sentence says no. That is the rule of Phase 45, and the SHOULD in `FORMAT.md` §6.1. draw.io
says yes. In draw.io a move never clears a waypoint. The free end aims at the waypoint again, and
the user straightens the line when they want to.

The argument for the draw.io rule is the goal of this note. When a bend goes because a card
moved, the board removes a choice that the user made. The sentence keeps that one removal. The
argument against it is visible on many draw.io diagrams. A line goes through a point in empty
space, because that point was important last week.

If "no surprise" is more important than "no route that nobody chose", use the draw.io rule. The
last clause of the sentence then changes to: _a bend you dragged stays until you straighten it._
Both rules fit in one sentence. The product owner must decide. The decision reverses a recorded
decision, so it needs an ADR as well as a commit.

**What it costs.** The meaning of one field changes, and the schema does not. `slot` now records
who chose the port, and `FORMAT.md` §6.1 gets one more sentence. The mark on the end handle moves
from `side` to `slot`, and this makes the mark rare again. On the hand-built board, one end in
seven has it, which is the number that `102969c` found.

§2.7 stays. A corner that moves 12 units when a neighbour joins is the price of the nesting. E5
must state it, and not hide it.

### 6.2 Rejected: "everything is a port" (schematic editors, Factorio)

Each end always has a specific port. The board gives it a free port when you make the edge, and
it never changes that port. This rule is the simplest: a line stays in its port until you move
it. The all-fixed column in `testbeds/stale-sides.ts` measures this rule. After twelve edits, that
column has 5664 units of line against 3492, and half of the ends go to old positions of cards.
The new choice of the board on a move is worth its one clause.

### 6.3 Rejected: all of the draw.io model

In this model, each floating end comes again from the perimeter, in the direction of the next
point. There is no lattice, and parallel edges overlap until a person fixes them by hand. Our own
measurement rejects it. All-floating flips a side 16 times in one sweep of the hand-built board.
The lattice keeps the ports in position when a neighbour arrives (2,466 jogs to 4). The part to
take is smaller, and §5 names it.

### 6.4 Considered: bends as objects (the reroute nodes of Blender)

`UI.md` §5 records the trade. This change does not need it, because the bend rule in the
sentence is already one clause. An object model adds a thing that you can select. The P1
complaint on this board is about the movement of things that nobody touched.

## 7. Simplifications that the code can make with any model

They are in the order of their value. Each is independent of the model decision.

1. **One function decides what a release writes, and the preview calls it.**
   `routeAfterRelease(design, gesture, hit) → EdgeRoute | undefined` has three callers:
   `finishNewEdge`, `finishEdgeEnd` and `designWithPendingEnd`. The function gives E1 and E8 by design. It
   deletes `PendingEnd.anchor.side`, the second job of `Gesture.newEdge.fromSide`, and
   `edgeEnd.anchorSide`.
2. **One predicate for "has a bend"**, exported once, with four call sites.
3. **Delete `keepsRoutesOnMove`**, and the routing control in `BoardSettings`.
4. **Delete `AUTOMATIC`**, and the branch in `fixEdgeSide`. `releaseEdgeEnd` is the clearer.
5. **`stored()` once.** `settleSegment` calls it.
6. **`Hit.port.side` goes.** `candidateAnchors` and `candidateSlots` become one function. It
   offers the centre port at rest and five ports in the air, each with its slot. Thus a pull can
   also name its start port, and this closes the deferred asymmetry at no cost.
7. **`reverseEdge` swaps the route** in the package, where the command is.
8. **`keptWaypoints`, and each function that reads it, go** when each anchor change drops `via`.
   `throughWaypoints` then walks `declared` directly, `segmentHandles` loses `declaredAt`, and
   `drawnBends` becomes `route.via`.

## 8. What could make this note wrong

- **A user can drop on a dot and mean "this side", not "this port".** Then "yours stay through a
  move" leaves ports on a side that the card left. `scope-slot-control.md` §10 gave this risk.
  The answer did not change: the face is the larger target, and it means "you choose". The only
  way to know is still to watch a person use the board.
- **A user can want the far end to change when the near card moves.** The sentence says that it
  does not change, because of the measurement in `f0f9c66`. That measurement is of line length.
  Nobody measured whether a user prefers a shorter line, or a far end that stays in position.
- **§2.7 can be the real complaint.** A corner that moves 12 units on an untouched edge is a
  small change. The sentence changes each item in §2 except this one. If users mean this
  movement when they say "jumps", the nesting needs a new key that belongs to the edge itself.
  Such a key is a change to the routing, not to the rules.
