# Phase 45 — an edge you can aim: anchors, routes, and orthogonal wiring

_Scoped 2026-08-29. Not built._

The board draws every edge as a bow between one fixed pair of points: `portAnchors` puts
every `in` on a card's left edge and every `out` on its right, and `edgeControlPoint` bows
the curve to separate two edges between the same pair. Nothing about that is authorable. A
reader cannot aim an edge, and the tool cannot draw a system whose flow is not left to right.

This phase makes an edge's shape a thing the design says, **automatic by default and
overridable where it is wrong**.

## Decided before scoping

Taken in conversation, recorded so the scope is not re-argued from scratch:

- **Orthogonal, not bezier.** Elbows read as wiring; bows read as flow. The experiment below
  settled it for the spine and named what still fails.
- **Automatic by default, user fine-tunes.** Pull an edge from a port to a port and the
  route generates itself; adjust it only where the generated one is wrong.
- **Anchors on four sides**, not just left and right.
- **An anchor's direction is fixed by use.** In or out, never both. Several edges may
  converge on one input.
- **A selected edge can be reversed** — a button, and therefore a command.
- **No per-edge styling.** Direction and shape only; width, hue and dash stay semantic.
  `edge-layer.ts` records why: hue is amplification, a broken line is `mode: async`, dash
  colour is the segment, and width is the last unspent channel.
- **The arrowhead stays, inset.** It was removed on the reasoning that the flow animation
  carries direction — and then turned out never to have been failing as a concept. It was
  drawn at the port anchor exactly, and `nodes` is added to the world after `edges`, so it
  sat UNDER the port disc on every edge on the board. It read as missing rather than as
  hidden, which is what made removing it look free. Inset by the port's own radius, it is
  visible, and the question of what a paused zero-traffic board shows does not arise.
- **Everything gets outgoing anchors.** `storage.sql` declares `out: []` and so cannot
  originate an edge at all today, which makes CDC, replication and a datastore feeding a
  search index inexpressible — and `feed.read-path` HAS a search index with no way to say
  how data reaches it. `ports` ranks the insertion menu rather than gating it, which is
  invariant 7's rule ("`accepts` ranks, never forbids") applied to the field beside it. An
  edge out of a datastore propagates load correctly already; if a topology is questionable
  that is a rule's job.
- **Port layout follows the ARCHETYPE, not the component.** Which sides a component offers,
  and for which direction, is derived from its archetype rather than declared per component.
  Invariant 9 is the reason — "contributors set numbers; they never write behaviour" — and
  seven archetypes is a set small enough to tune by looking at it, where fourteen components
  is fourteen chances to drift. **Uniform where uniform is right**: a service and a proxy
  both want in-left/out-right, and there is no virtue in making them differ. The layouts
  that should differ are the ones whose shape means something — a client that only emits, a
  datastore that only receives, a queue that reads as a pipe. A per-component override stays
  available as an escape hatch and is not built until an archetype default is actually wrong
  for one.

## Three findings that shape the design

**Semantic ports are vestigial.** Every component in the registry declares at most one port
per direction — nine are 1-in/1-out, the four datastores are 1-in/0-out, `client.browser` is
0-in/1-out. So `Edge.from.port` can only ever name the single out-port, and the only thing
`ports` actually says is **whether a direction exists at all**. There is no "which named
port" question to answer, which is why the anchor model below is one layer rather than a
geometric layer beneath a semantic one.

**Splitting an edge by segment is solver-neutral.** Measured, on one system authored both
ways — a single edge carrying reads and writes, against two edges carrying one each:
identical system p99, error rate, downstream load, utilisation, node p99 and downstream
wait. Six figures, no difference. So separating a read path from a write path costs nothing
in the model and is purely an authoring and drawing choice. `feed.read-path` already does
it where the paths genuinely diverge.

**The orthogonal experiment already ran**, and its plumbing is committed (`d84e031`). The horizontal spine
reads markedly better — it sits on the grid and a single line can be traced. The vertical
branches read worse, and every case that fails does so because ports are stuck on left and
right: an edge to a node BELOW has to leave rightward and Z, and a near-backward edge takes
a long way round. **Orthogonal-with-two-sides is the worst version of this idea**, and it
was the only version that was cheap. That is the argument for doing anchors and routing
together rather than shipping the elbow alone.

What landed from it is the representation rather than the look: `edgePath` produces a
polyline for either shape and the stroke, the flow dashes, the apex and the hit test all read
it, which killed `flow-dashes.ts`'s private second copy of `quadraticAt`. `EDGE_STYLE` sits
at `"bezier"`, so the board is unchanged and the orthogonal arm is dormant until step 2.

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

The arrowhead stays, inset. `docs/DESIGN.md`'s "advisory must not nag" argues for fewer
marks; this argues that the marks which can FALSIFY another channel are not the ones to cut.

## The model

### An anchor is a side, and a slot is derived

An edge attaches at a **side** — `top`, `right`, `bottom`, `left`. It does not attach at a
numbered port.

**Slots are computed, not declared.** Every edge landing on one side spreads evenly along
it, ordered by where its far endpoint sits, so a side never fills up and there is no empty
slot to look at. The alternative — two or three fixed anchor points per side — was
considered and is worse in both directions: it runs out on a busy node, and it draws
unused sockets on a quiet one.

**A side has one direction, set by its first edge.** That is the rule that "a port cannot be
both", generalised to the thing that actually exists. Several edges may converge on one
input side; nothing may leave it.

**And that rule lives in the interaction, not the schema.** `CLAUDE.md` forbids a
"configure this before you can run" step, and invariant 7 says questionable topologies get a
Rule finding rather than a hard stop. So: the editor will not let you drop an outgoing edge
on a side already receiving, a hand-written file that does so still loads and simulates, and
a rule reports it. Making it a schema constraint would be the first validation gate in the
product.

### A route is a sidecar

```yaml
routes:
  orders-records:
    from: { side: bottom } # omitted → chosen from where the other node is
    to: { side: top } # omitted → likewise
    via: [{ x: 288, y: -96 }] # omitted → the generated path
```

**A new top-level field beside `layout`, not inside it.** `layout` means "where a node is",
and it is keyed by node id; edge ids come from the same `crypto.randomUUID()` factory but
nothing enforces that the two never collide, and overloading one record to mean two things
is how that becomes a bug nobody can reproduce.

Two invariants bind it, and both are the same ones `layout` answers to:

- **Invariant 5.** Delete `routes` entirely and every edge falls back to the generated
  shape. A design with no routes is a valid, simulable, fully drawable design — which is
  also what makes this shippable incrementally, since every existing design already has none.
- **Invariant 11.** `routes` stays OUT of `canonicalDesignForm`, exactly as `layout` does.
  Aiming an edge must not change what a design compares as, or the diff reports a change to
  a document that did not change.

`docs/FORMAT.md` is public API and gets the field documented before any code writes one.

### Commands

Invariant 8: all mutations are serialisable `Command`s, so undo, diff and history are one
mechanism.

- `setEdgeRoute` / `unsetEdgeRoute` — the pair `move`/`unsetLayout` already models.
- `reverseEdge` — swaps `from` and `to`. **It is its own inverse**, which is the cheapest
  possible entry in the inverse table. The port keys are dropped rather than swapped: they
  were chosen for one direction, and both are optional.

## What automatic routing has to do

Three jobs, in rising order of cost:

**Choose the sides.** From the relative position of the two nodes — target above, leave from
the top. Cheap, and it is most of the visual win, because it is exactly what the experiment
could not do.

**Draw the elbow.** Already built and working on this branch: `edgePath` produces a polyline
for either style, and the stroke, the flow dashes, the apex and the hit test all read it. It
needs extending from "out right, in left" to "out of side A, in to side B", where the stub
direction follows the side.

**Keep parallel edges apart.** Several edges sharing a corridor stack into a bus — visible
in the experiment at Feed API's right, where three edges share one vertical lane. This is
the expensive one and it is the honest candidate for deferral: a first version can ship
without lane assignment and look good on a sparse board.

**Obstacle avoidance is a fourth job, and there is a head start.** The edge chip's
placement search — cards as obstacles, candidate positions scored by overlap area — is the
same shape as a router's inner loop and is recoverable at `ec45614^` rather than lost.

## Blast radius

Every export in `edge-geometry.ts` takes `(start, end)` and assumes one shape. `edgePath`
already absorbed most of that on this branch — `edgeApexPoint`, `distanceToEdge`,
`edgeMarkCentre` and `edgePanelSide` now read the polyline, and `flow-dashes.ts` lost its
private second copy of `quadraticAt`. What remains:

- `portAnchors` becomes position-aware: an anchor's side depends on where the other node is,
  so it can no longer be computed from one node alone.
- Port hit-testing and the drag-to-connect gesture follow the anchors to four sides.
- The insertion menu's "drag from a port" affordance has four times as many origins.

## Steps

1. **`docs/FORMAT.md` first.** The field is public API; design it before anything writes it.
2. **Anchors on four sides, chosen automatically.** No overrides, no waypoints, no commands
   — just `portAnchors` becoming position-aware and the elbow following the side. This alone
   is testable against the experiment's failures and is where most of the visual gain is.
3. **The `routes` sidecar and its commands**, with side overrides only. Waypoints deferred
   one step, because side choice is what fixes the common case.
4. **`reverseEdge`**, which is independent of all of the above and cheap.
5. **Waypoints**, and the drag affordance to place them.
6. **Lane assignment**, if a real board still reads badly without it.

## Open, and flagged rather than assumed

- **The replica stack extends past the card, and ports do not.** `stackedCardBounds` shifts
  each ghost card by `STACK.offset` of 4 world units, capped at 3, in **+x and −y** — so a
  node with four or more replicas has a silhouette 12 units wider to the right and 12 lower
  than `nodeBounds`. Ports sit on `nodeBounds`, so on a busy node the right-side port and the
  arrowhead entering it appear to sit ON the stack rather than at the node's visible edge.

  **The anchor cannot follow the stack**, which is what rules out the obvious fix: pressing
  `+` would then slide every attached edge sideways, and an edge that moves when a number
  changes is worse than one that sits a few units in. So the stack is what gives — either it
  offsets in a direction no side attaches on (there is none, once anchors are on four sides),
  or it stops extending the silhouette at all and reads as depth some other way. Live before
  four-side anchors land, because `right` was the only side that mattered and now `bottom`
  has the same problem.

- **Two ways to see reads and writes.** An unsplit edge draws parallel dash tracks; a split
  pair draws two edges. Both are correct and both will exist. The decision taken is that the
  UI does NOT offer to split — it is already expressible and solver-neutral, and a second
  authoring path for one thing is how modes accumulate. What is left open is whether the
  corpus should prefer one form once anchors make split pairs legible.
- **Lane assignment**, deferred with a named trigger: build it when a CORPUS STARTER reads as
  a bus, not before. The experiment already put three edges in one corridor on a seven-node
  board, so the trigger may fire early — but "may" is not a reason to build the expensive
  half first.
- **`EDGE_STYLE` collapses when this phase lands.** The constant, the bezier arm of
  `edgeApexPoint` and the nine bow tests all go with it. Keeping both shapes as a setting was
  rejected on the pitched camera's precedent: it was deleted rather than pinned, because a
  field nobody can change is state that misleads.
