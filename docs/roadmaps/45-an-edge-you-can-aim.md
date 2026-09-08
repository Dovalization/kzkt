# Phase 45 — an edge you can aim, and three rules that had to go

_Scoped and built 2026-08-29. Closed 2026-08-30._

The board drew every edge as a bow between one fixed pair of points: `portAnchors` put every
`in` on a card's left edge and every `out` on its right, and `edgeControlPoint` bowed the
curve to separate two edges between the same pair. Nothing about that was authorable. A
reader could not aim an edge, and the tool could not draw a system whose flow is not left to
right.

An edge's shape is a thing the design says now — **automatic by default, overridable where
it is wrong.** What the phase did not expect is that most of its work would be **deleting**
rules rather than adding them, and that one of the deletions would be a rule this same
document had scoped four paragraphs in.

## The finding that outlives the phase: the flow ran backwards for 698 commits

`strokeFlowDashes` places each dash at `index * period - phase`, so a rising phase walks
every dash toward distance zero — the START of the path. **The traffic animation had been
running target → source on every edge on the board since `f22b073`, 2026-07-31**, the commit
that introduced flowing edges at all. 698 commits. Every phase from 1 to 44.

**It survived because it was structurally unfalsifiable.** The only thing on the board that
states an edge's direction independently is the arrowhead — and the arrowhead was drawn AT
the port anchor, with `nodes` added to the world after `edges`, so it sat under the port
disc on every edge, always. Two errors, each concealing the evidence for the other. Fix the
occlusion and the direction error is visible in one glance; leave it and nothing on the
board can disagree with the dashes.

**No test could have caught it, and that is not a gap in the tests.** `strokeFlowDashes` is
geometrically correct: the dashes lie on the path, the spacing is right, the phase advances
smoothly. Nothing is wrong except which way time runs, and no assertion in 1709 tests asks
that. The story suite renders a frame, not a sequence. It was found by a human looking at a
board on which the arrowhead had become visible for the first time.

### The rule it leaves behind

**A visual channel that nothing else can contradict will stay wrong indefinitely.** Not
"might" — the animation was wrong for a month in a project that re-derives its numbers by
measurement and argues about five world units of mark placement.

It is also a direct argument against a decision taken earlier in this same phase. The
arrowhead was removed on the reasoning that the flow animation already carries direction,
which is true only when the animation is right — and the arrowhead was the sole check on
whether it was. **Removing the only cross-check on a channel because the channel says the
same thing is circular**, and it is the shape the mistake takes every time: the redundancy
looks like waste right up until the moment it is the only thing that catches something.

The arrowhead stays. `docs/evidence/design-doc.md`'s "advisory must not nag" argues for fewer marks; this
argues that the marks which can FALSIFY another channel are not the ones to cut.

## What was built

### An anchor is a side, and a slot is derived

An edge attaches at a **side** — `top`, `right`, `bottom`, `left` — chosen from where the
other node sits. It does not attach at a numbered port.

**Slots are computed, not declared.** Every edge landing on one side spreads evenly along it
at `(i + 1) / (n + 1)`, ordered by where its far endpoint sits along that side's own axis,
so two edges never cross between the card and the fan, and a side never fills up. The
alternative — two or three fixed anchor points per side — is worse in both directions: it
runs out on a busy node and draws unused sockets on a quiet one.

### A route is a sidecar

```yaml
routes:
  orders-records:
    from: { side: bottom } # omitted → chosen from where the other node is
    to: { side: top } # omitted → likewise
    via: [{ x: 288, y: -96 }] # omitted → the generated path
```

**A new top-level field beside `layout`, not inside it.** `layout` means "where a node is"
and is keyed by node id; edge ids come from the same `crypto.randomUUID()` factory but
nothing enforces that the two never collide, and overloading one record to mean two things
is how that becomes a bug nobody can reproduce.

Two invariants bind it, both the ones `layout` answers to. **Invariant 5:** delete `routes`
entirely and every edge falls back to the generated shape, which is also what made this
shippable incrementally, since every existing design has none. **Invariant 11:** `routes`
stays out of `canonicalDesignForm`, exactly as `layout` does, so aiming an edge does not
change what a design compares as.

`docs/reference/FORMAT.md` documented the field before any code wrote one.

### Commands

Invariant 8: all mutations are serialisable `Command`s, so undo, diff and history are one
mechanism.

- `setEdgeRoute` / `unsetEdgeRoute` — the pair `move`/`unsetLayout` already models.
- `reverseEdge` — swaps `from` and `to`. **It is its own inverse**, the cheapest possible
  entry in the inverse table. The port keys are dropped rather than swapped: they were
  chosen for one direction, and both are optional.

### Automatic routing, in three parts

**Choosing the sides** is most of the visual win, and it is exactly what the orthogonal
experiment could not do. `facing()` scores each side by how far the target lies in its
direction and takes the furthest.

**The elbow** is one search over one number. Two stubs on the same axis leave the middle run
free; two on different axes leave the corner's position free. Candidates fan out from the
expected shape — the midpoint for a Z, the plain corner for the other pair — and the first
one wins whenever nothing is in the way.

**Obstacle avoidance** scores each candidate by how much card the route COVERS rather than
by whether it is clear, for the reason the edge chip's placement search learned: on a dense
board nothing is clear, and "take the first clear candidate" parks the line somewhere
absurd. Least-covered degrades into a near miss instead.

Two things about it are worth keeping. **The single-corner L is a member of the two-turn
family**, at the arriving stub's own coordinate, where `dedupe` folds the turns into one —
reading it as its own shape is what let an edge cut through the card it was arriving at,
because there appeared to be no freedom to search. And **the two cards an edge joins are
obstacles like any other**: they were excluded by name, on the reading that a stub starting
on a card cannot avoid it, which is true of the stubs and false of the run between them.

The limit is pinned by a test rather than left to be found. Two nodes on the same axis with
a card between them leave the middle run zero length — the Z degenerates to a straight line,
so there is no coordinate to search. Escaping needs a different SHAPE, out and back, which
is what a waypoint or a real pathfinder would be for.

## Three rules deleted, each on a measurement

### `ARCHETYPE_SIDES` — scoped in this document, built, and removed

This file scoped it: _"Port layout follows the ARCHETYPE, not the component… a queue that
reads as a pipe."_ It shipped as a table giving `queue` and `stream` left-in/right-out and
everything else all four sides. It is gone, and the argument against it is one sentence:

**a table like that can only ever act by CONTRADICTING the layout.** The side choice is
`facing()` filtered by the allowed list, so the result differs from the plain facing side if
and only if the facing side is filtered out. When it agrees it is redundant; when it
disagrees it overrides where the user put the card. There is no third case — which also
means there is no softer version, because a bias strong enough to matter IS the restriction.

Measured: swapping the `queue` and `stream` entries for all four sides moved **zero** anchors
across all three starters. Both pipes are already laid out left to right.

And what it was defending does not exist. The board never drew a pipe to be consistent
with — `render/` keys on archetype in exactly two places, which figures a card shows and
which icon it gets, so a queue is the same 192×120 rectangle as a service. The anchors were
the only thing asserting a shape nothing draws.

The file also already argued against itself, three paragraphs above the table: _"`ports`
ranks the insertion menu; it does not gate the geometry. Invariant 7."_ That is the case for
letting a `storage.sql` emit despite declaring `ports.out: []` — and then `queue` and
`stream` had their geometry gated by a hardcoded table on the same page.

**The layout decides which side, and a pin is the only override.** That is also what keeps
the obstacle work honest: the only thing that can now put an edge on a side its neighbour
does not face is somebody having aimed it there deliberately.

### "A side has one direction" — the right rule at the wrong grain

Scoped as _"A side has one direction, set by its first edge… several edges may converge on
one input side; nothing may leave it."_ It shipped as a `Map` of node-side → in/out that
bumped any edge disagreeing with it.

The grain was wrong. **A port carries one direction; a side carries as many as it likes** —
and the exclusivity needs no bookkeeping at all, because a port IS a slot and the slots are
derived one per edge, so an arrival and a departure sharing a side simply land at different
fractions along it.

Enforced a side at a time it caused the defect it was meant to prevent: a card whose top
already emitted could not also receive from directly above, so the arriving edge was pushed
onto a horizontal side and travelled around the card to reach it. A detour to honour a
constraint that was never about sides.

The deletion paid for itself elsewhere too. `candidateAnchors` had been filtering out "sides
already receiving", which needed the whole design and a full `resolveEdgeAnchors` pass just
to draw the drag dots on one hovered card; its signature is `(lookup, nodeId)` now.

### Waypoints — replaced by obstacle avoidance, after trying it

Step 5 was waypoints and the drag affordance to place them. Three drags on `feed.read-path`
settled that they were not the gap:

- A realistic move routes cleanly with no intervention.
- Dropping a **third card onto an already-good route** sends the middle run through it — and
  **no side pin fixes that**, because neither side is wrong.

So the missing thing was mechanical rather than editorial, and mechanical work should not be
handed to the user. `via` stays in the format and the schema, unbuilt, for the day a route
needs a reason the router cannot know.

## Ports: investigated, built, dropped

The board has two port systems and they disagree. `port-geometry.portAnchors` reads the
registry's declared ports and puts every `in` on the left and every `out` on the right;
`edge-anchors.resolveEdgeAnchors` uses four sides and derived slots and reads no ports at
all. Both are live — but `portAnchors` no longer draws anything. It survives as a **name
lookup wearing a geometry function's shape**: `picking.ts` borrows the single out-port's key
to stamp on a new edge, and `board.tsx` uses it for the rubber-band start point.
`edgeAnchorPoint` is dead in `src` and called only from `tests/picking.test.ts`.

So `Edge.from.port` travels from the registry into the document and stops. Every drawn edge
carries one; nothing reads it back.

**Making `resolveEdgeAnchors` read the ports was built and reverted.** It works — a port
becomes the anchor, its side is the average direction of its edges, ports sharing a side
spread along it — and the two consequences are not separable from it:

- **Convergence.** `feed`'s three calls leave one dot instead of three. With one port per
  direction that says nothing more than "this is the out side", which the geometry already
  says.
- **A compromise where edges disagree.** A port is one place, so two edges facing different
  sides settle on an average and one travels around. Measured across the corpus, exactly one
  port pays it — `feed.read-path`'s load balancer, called from its left and from directly
  below — and that edge was clean before.

Paying a detour to merge dots that were already fine is a bad trade, so anchors stay per
edge. **Three lines out of a service means three dots**, which is the true statement: three
distinct dependencies, each with its own `fanout`, `carries`, retry and timeout.

### What the investigation is worth keeping

**Some ports are shared and some are enumerated, and the registry cannot say which.** Across
the corpus, seven node ends carry more than one edge:

| End               | Port       | Reads as                         |
| ----------------- | ---------- | -------------------------------- |
| `ledger` ×2 in    | `queries`  | one query interface, two callers |
| `edge` ×2 in      | `requests` | one ingress, two sources         |
| `firehose` ×2 out | `consume`  | one topic, two subscribers       |
| `orders` ×4 out   | `calls`    | four distinct dependencies       |
| `feed` ×3 out     | `calls`    | three distinct dependencies      |
| `ingest` ×2 out   | `calls`    | two distinct dependencies        |
| `client` ×2 out   | `requests` | two distinct paths               |

Convergence is TRUE for the first three and a flattening for the rest. The split does not
follow in/out — `firehose.consume` is an output that behaves like an input — and the
property underneath is **who initiates**: a store does not choose its callers and a stream
does not choose its subscribers, but a service chooses its dependencies.

**The trigger for revisiting any of this is specific: a component that declares two ports of
one direction.** Nothing does. Until then `Edge.from.port` can only ever name the single
port that direction has, so port identity carries no information and there is nothing for
the geometry to read. The nearest real candidate is a store declaring `reads` and `writes`
separately, which is `feed.read-path`'s lesson stated in the component rather than in a
`carries` list on an edge.

## What the marks settled

**One flow track per edge.** An edge carrying reads and writes drew two parallel dash tracks
in different hues; it draws one now. The split was measured to be solver-neutral — the same
system authored as one edge carrying both, against two edges carrying one each, produced
identical p99, error rate, downstream load, utilisation, node p99 and downstream wait, six
figures with no difference — so the second track was a rendering of something the numbers do
not distinguish. Hue-for-kind also failed on evidence: mixed edges are the DEFAULT, since
`carries` is sparse and absent means all segments, so tinting mixed edges by their write half
turned most of the board purple.

**A healthy edge is neutral, not green.** `--canvas-flow` is the canvas cyan
(`--canvas-node-selected`, written as one token reading another the way `globals.css`
requires), and colour appears only where something is wrong. `isQuietStatus` names the
healthy-or-idle case the board keeps quiet.

**Width carries rate**, log-scaled between 1.6 and 6.5 world units against a 50 000 rps
reference — the last unspent channel, and the one that does not compete with status.

**The dashes are dots**, 3 long with a 9 gap, with rounded joins so a corner reads the same
as the line under it.

## Three things that landed after this was first written

### Everything reading an edge was walking a different line from the one drawn

`edgeApexPoint`, `edgeMarkCentre`, `edgeMarkBounds` and `edgePanelSide` all took
`(start, end)` and nothing else, so they walked `edgePath`'s DEFAULT shape — out of the
right, in through the left — while the renderer stroked the routed one. Measured across the
corpus:

```
checkout.fan-out  orders-ledger:  drift 143u   drawn(389,-15)  mark(288,-116)
```

**143 world units, further than a card is tall.** Every disc, hover target and panel anchor
on that edge pointed at empty board. `distanceToEdge` had it half right — the hit test was
passing `fromSide`/`toSide` rebuilt into a fresh object, which silently dropped `via`, so it
walked the pre-avoidance path too.

**The fix is one shape: stop reducing `EdgeAttachment` to two points.** `hover-target`'s
`edgeSpan` was resolving the whole attachment and then returning `[from, to]`, throwing away
exactly what it needed. `EdgeAttachment extends EdgeSides`, so once it returns the
attachment every call site passes it straight through.

**It is the third instance of this phase's own rule**, and the cleanest one. Nothing on the
board contradicts a mark's position — there is no second channel saying where a disc belongs
— so it was wrong for as long as it took a person to notice. The guard is a test asserting
the apex is MORE than a badge radius from the default shape's, which is what stops the fix
quietly becoming a no-op.

### An edge can be named

`Edge.label` was `docs/roadmaps/44-the-board-reads-at-every-distance.md`'s answer to the chip it dropped — already in the
schema, authored, sparse, read in one place as an inspector heading and drawn nowhere. It
draws now, beside the line rather than on it: the marks own the apex, so a name sharing that
point would sit through whatever the edge is carrying.

**Authored is the whole argument.** The chip drew on every edge because it could, and said
nothing on 86% of them. A name appears only where somebody typed one — the density control a
derived annotation cannot have — and no rule will ever produce `fetch line items`. The
corpus names four edges, and the golden diff was exactly four added lines: the emitter
already knew how to write `label`, nothing had ever set one.

**No new command.** `patchEdge` with `{ label: undefined }` removes the key, because
`clearedBy` treats a missing value as "clear it" and the inverse restores the old name with
no special case. Invariant 8 for free.

### `EDGE_STYLE` collapsed, and took the old anchoring path with it

The constant sat at `"orthogonal"` with both arms compiling and nine bow tests permanently
`skipIf`'d — a field nobody can change, which is the pitched camera's precedent for deleting
rather than pinning. Gone, along with `edgeControlPoint`, the private `quadraticAt`,
`CURVE_SAMPLES` and the skipped block.

**`edgeAnchorPoint` and `edgeAnchors` went with it**, and that is the part worth recording:
both were DEAD in `src`. They put every `in` on a card's left and every `out` on its right,
`resolveEdgeAnchors` replaced them at this phase, and what kept them alive was three tests —
which were therefore pinning a shape the board does not draw, and passing because both ends
were wrong together. Those tests resolve through `resolveEdgeAnchors` now, the way the code
under test does.

`portAnchors` is `outPortKey` now, which is what it had become: a name lookup wearing a
geometry function's shape. `PORT_RADIUS` is the only geometry left in that file. And the
rubber band while dragging a new edge starts from the dot actually grabbed —
`candidateAnchors` is what drew it — instead of jumping to the card's right edge first.

Net: **183 lines deleted**, and the suite has no skipped tests left in it.

## Still open

- **Lane assignment**, deferred with its trigger unchanged and unfired: build it when a
  CORPUS STARTER reads as a bus. Several edges sharing a corridor at the same coordinate is
  the case that is genuinely ambiguous, because you cannot tell where one line ends.
  **Crossings are not that case and should not be added to obstacle avoidance** — a card
  ERASES a line, and a crossing leaves both fully readable. It would also make routing a
  fixed point rather than a search: edges move, so A routes, B avoids A, and A would now
  prefer somewhere else. First-come-first-served would then reshuffle routes on the far side
  of the board when one node moves, which is motion nothing on screen can explain.
- **`via` waypoints** are in the format and the schema and nothing writes one. Deliberate,
  per the step-5 finding above.
- ~~**`EDGE_STYLE` did not collapse.**~~ and ~~**`portAnchors` still hardcodes left and
  right**~~ — both closed, and the section below has what came out with them.
- **The drag dots and the anchors diverge.** `candidateAnchors` returns the centre of each
  side; an edge lands at a derived slot. They agree while a side carries one edge and part
  company at two.
- **Two ways to see reads and writes.** An unsplit edge is one track; a split pair is two
  edges. Both are correct and both exist. The UI does NOT offer to split — it is already
  expressible and solver-neutral, and a second authoring path for one thing is how modes
  accumulate. What is open is whether the corpus should prefer one form.

## What this phase closed elsewhere

`docs/evidence/design-doc.md` and `CLAUDE.md` both carried **"Edge routing, and the sidecar it needs"** as
open, on the grounds that `layout` is keyed by node id and waypoints would need either edge
ids in that same record or a new sidecar field. Answered: a new top-level `routes`, keyed by
edge id, out of the canonical form, with invariant 5 holding.

The replica stack question is closed too. It extended the silhouette 12 units right and down
while anchors sat on `nodeBounds`, so a busy node's port appeared to sit ON the stack. The
stack gave: `renderReplicaStacks` draws the ghosts UNDER the edges, so a busy node no longer
swallows the lines reaching it.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 45 — an edge you can aim, and three rules that had to go

The board drew every edge as a bow between two fixed points, `in` on the left and `out` on
the right, and nothing about that was authorable. The phase was meant to add: four-side
anchors, a `routes` sidecar, orthogonal wiring, waypoints. Most of what it actually did was
**delete**, and one of the deletions was a rule the scoping document had itself proposed.

#### The flow had been running backwards for 698 commits

`strokeFlowDashes` walks each dash toward distance zero, so the traffic animation had been
running target → source on every edge on the board since `f22b073` on 2026-07-31 — the
commit that introduced flowing edges at all. Every phase from 1 to 44.

It survived because the only mark that states an edge's direction independently is the
arrowhead, and the arrowhead was drawn at the port anchor with `nodes` added to the world
after `edges`, so it sat under the port disc on every edge, always. Two errors, each hiding
the evidence for the other.

No test could have caught it. `strokeFlowDashes` is geometrically correct — the dashes lie
on the path, the spacing is right — and nothing is wrong except which way time runs, which
no assertion in 1709 tests asks. The story suite renders a frame, not a sequence. A human
found it by looking at a board where the arrowhead had become visible for the first time.

**A visual channel that nothing else can contradict will stay wrong indefinitely.** And the
reasoning that had removed the arrowhead earlier in the same phase was circular: "the
animation already shows direction" is true only when the animation is right, and the
arrowhead was the sole check on whether it was. That went into `CLAUDE.md`'s do-not list the
same day.

#### The archetype table only ever acted by disagreeing with the layout

The scope proposed it and it shipped: `queue` and `stream` pinned to left-in/right-out,
everything else free. Then the arithmetic — the side is `facing()` filtered by an allowed
list, so the result differs from the plain facing side **if and only if** the facing side is
filtered out. When it agrees it is redundant; when it disagrees it overrides where the user
put the card. No third case, so no softer version either: a bias strong enough to matter is
the restriction.

Measured before deleting: swapping both entries for all four sides moved zero anchors across
all three starters. And what it defended does not exist — `render/` keys on archetype in
exactly two places, which figures a card shows and which icon it gets, so a queue is the same
rectangle as a service. The anchors were the only thing asserting a shape nothing draws.

The file had also argued against itself three paragraphs above the table: _"`ports` ranks the
insertion menu; it does not gate the geometry. Invariant 7."_

#### A port carries one direction, not a whole side

"A side has one direction, set by its first edge" was the right rule at the wrong grain, and
it caused the defect it was meant to prevent: a card whose top already emitted could not also
receive from directly above, so the arriving edge was pushed onto a horizontal side and
travelled around the card to reach it.

A port IS a slot, and slots are derived one per edge, so the exclusivity needs no bookkeeping
at all — an arrival and a departure sharing a side land at different fractions along it. The
`Map` went, and `candidateAnchors` stopped needing the whole design and a full anchor pass
just to draw four dots on one hovered card.

#### Waypoints were not the gap

Step 5 was waypoints. Three drags on `feed.read-path` said otherwise: a realistic move routes
cleanly with no intervention, and dropping a third card onto an already-good route sends the
middle run through it — which **no side pin fixes**, because neither side is wrong. Mechanical
rather than editorial, so obstacle avoidance got built and `via` stays in the format, unbuilt.

Building it turned up the reason the router had no freedom in the case that mattered: the
single-corner L is a **member of the two-turn family**, at the arriving stub's own
coordinate. Read as its own shape it looked fixed, which is how an edge came to cut through
the card it was arriving at — the destination card having also been excluded from its own
obstacle set, by name.

#### Ports: built, measured, reverted

Making the anchor resolver read the registry's declared ports works, and its two consequences
are not separable from it. Convergence: `feed`'s three calls leave one dot, which with one
port per direction says nothing more than "this is the out side". And a compromise wherever
edges disagree, because a port is one place — measured across the corpus, exactly one port
pays it, and that edge was clean before.

Three lines out of a service means three dots. Three distinct dependencies, each with its own
`fanout`, `carries`, retry and timeout.

The investigation left one thing worth keeping: **some ports are shared and some are
enumerated, and the registry cannot say which.** `ledger.queries` is one interface with two
callers; `orders.calls` is four dependencies. The split follows _who initiates_ rather than
in/out — `firehose.consume` is an output that behaves like an input. The trigger for
revisiting it is a component that declares two ports of one direction, which nothing does.

#### And three things that landed after the phase was written up

**Everything reading an edge was walking a different line from the one drawn.** The apex,
the mark row, the panel side and the mark bounds all took `(start, end)` and nothing else,
so they computed the pre-anchor shape — out of the right, in through the left — while the
renderer stroked the routed one. On `checkout.fan-out`'s `orders-ledger` that is a drift of
**143 world units**, further than a card is tall: every disc and hover target on that edge
pointed at empty board. The hit test had it half right, passing the two sides rebuilt into a
fresh object, which dropped `via` and walked the pre-avoidance path.

The fix is one shape — stop reducing `EdgeAttachment` to two points. `hover-target`'s
`edgeSpan` was resolving the whole attachment and returning `[from, to]`, throwing away
exactly what it needed.

It is the third instance of this phase's own rule and the cleanest. Nothing on the board
contradicts a mark's position, so it stayed wrong until somebody looked. The guard against
the fix silently becoming a no-op is a test asserting the apex is more than a badge radius
from where the default shape puts it.

**An edge can be named.** `Edge.label` was Phase 44's answer to the chip it dropped — in the
schema, authored, sparse, drawn nowhere. It draws beside the line rather than on it, because
the marks own the apex. Authored is the whole argument: the chip drew on every edge because
it could and said nothing on 86% of them, while a name appears only where somebody typed
one. The golden diff was exactly four lines — the emitter already knew how to write `label`,
nothing had ever set one. No new command either: `patchEdge` with `undefined` clears a key,
and the inverse restores it with no special case.

**`EDGE_STYLE` collapsed, and took the old anchoring path with it.** The constant sat at
`"orthogonal"` with both arms compiling and nine bow tests permanently skipped. Deleting it
turned up something better: `edgeAnchorPoint` and `edgeAnchors` were **dead in `src`**, kept
alive by three tests that were therefore pinning a left/right placement the board does not
draw — and passing, because both ends were wrong together. `portAnchors` is `outPortKey`
now, which is what it had become. 183 lines deleted, and no skipped tests left in the suite.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 45 — an edge you can aim, and three rules that had to go

**Built 2026-08-29. Closed 2026-08-30.** Full breakdown in `docs/roadmaps/45-an-edge-you-can-aim.md`. An edge's shape is a
thing the design says now — automatic by default, overridable where it is wrong — and most of
the work was **deleting** rules rather than adding them, one of which the scoping document had
itself proposed.

**Four-side anchors, derived slots, orthogonal wiring, and a `routes` sidecar.** A new
top-level field beside `layout`, keyed by edge id, out of `canonicalDesignForm` — invariant 5
holds, so deleting it leaves every edge drawing. `setEdgeRoute` / `unsetEdgeRoute` /
`reverseEdge`, the last of which is **its own inverse**. This closes the "Edge routing, and the
sidecar it needs" item `docs/evidence/design-doc.md` and `CLAUDE.md` both carried open.

**The flow had been running backwards for 698 commits** — target → source on every edge since
`f22b073`, 2026-07-31, the commit that introduced flowing edges. It survived because the one
mark that could contradict it, the arrowhead, was drawn under the port disc on every edge.
No test could have caught it: the geometry is correct and nothing is wrong except which way
time runs. **A visual channel that nothing else can contradict will stay wrong indefinitely**,
and the argument that had removed the arrowhead was circular. Recorded in `CLAUDE.md`.

**`ARCHETYPE_SIDES` was scoped, built and removed.** A table of which sides an archetype
attaches on can only ever act by CONTRADICTING the layout — the side is `facing()` filtered by
the list, so the answer changes if and only if the facing side is filtered out. Measured:
swapping the queue and stream entries for all four sides moved **zero** anchors across all
three starters. And the board never drew a pipe to be consistent with.

**A port carries one direction, not a whole side** — the right rule at the wrong grain, which
caused the defect it was meant to prevent. A port IS a slot and slots are derived one per edge,
so the exclusivity needs no bookkeeping.

**Waypoints were not the gap; obstacle avoidance was.** Settled by dragging: a card dropped
onto an already-good route is crossed, and no side pin fixes it because neither side is wrong.
`via` stays in the format, unbuilt. The search also found that the single-corner L is a member
of the two-turn family, which is why it had appeared to have no freedom.

**Ports were built into the anchor resolver and reverted.** Convergence and a compromise-where-
edges-disagree are not separable from it, and with one port per direction the convergence says
nothing the geometry does not. Kept from the investigation: **some ports are shared and some
enumerated, and the registry cannot say which** — the split follows who initiates, not in/out.
Trigger to revisit: a component declaring two ports of one direction.

**Three things landed after the record was first written.** Everything reading an edge — the
apex, the mark row, the panel side — took `(start, end)` and walked the PRE-ANCHOR shape while
the renderer stroked the routed one: 143 world units of drift on `checkout.fan-out`'s
`orders-ledger`, so every disc on it pointed at empty board. Third instance of this phase's own
rule, and the cleanest. **`Edge.label` draws**, closing what Phase 44 named as the thing that
should be on an edge instead of a chip. And **`EDGE_STYLE` collapsed**, which turned up that
`edgeAnchorPoint` and `edgeAnchors` were dead in `src`, kept alive by three tests pinning a
placement the board does not draw. 183 lines deleted; no skipped tests left.

**Left open.** Lane assignment, with its trigger unchanged and unfired — build it when a corpus
starter reads as a bus. Crossings are explicitly NOT that case: a card erases a line and a
crossing does not, and scoring against other edges would make routing a fixed point rather
than a search. `EDGE_STYLE` did not collapse as the scope predicted and both arms still
compile. `portAnchors` still hardcodes left/right on a board where nothing draws through it.
