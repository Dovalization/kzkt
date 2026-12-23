# Edge placement, audited — five decisions, and what moves when one of them changes

_Audited 2026-09-07. Evidence, not a decision._

Asked for after a session of hand-building boards: _"i feel like our edges behave
unpredictably."_ This reads every module that decides where an edge goes, states the
approach each one takes, and measures what an edit costs the parts of the board the
edit was not about. `docs/evidence/testbeds/route-stability.ts` reproduces every number
here.

**The headline is not a bug, it is a default.** `connect` writes a side pin on the
source end of every edge somebody drags out, whether or not they aimed anything — and
that configuration measures as the WORST of the three available. It keeps every side
flip an automatic board has (4, 4, 2 across the starters that flip at all) and pays the
card-cutting of a fully pinned one (1086 against 912 on `checkout.fan-out`). Pinning
both ends removes the flips and costs nothing further; pinning neither costs least of
all. The one thing on the board today is the corner nobody would choose on purpose.

**The corpus cannot see it.** Not one shipped starter declares a `routes` entry, so
every test, testbed and screenshot in this repository is of a board with zero pins,
while every board a person draws has one on nearly every edge. That is the gap the
feeling comes from, and it is a fact about our fixtures rather than about the router.

## 1. The pipeline

Five decisions, in this order. Each is a separate mechanism with its own failure mode,
and only the last two are what anyone would call "routing".

| #   | Decision                       | Where                                     | Input it keys on                        |
| --- | ------------------------------ | ----------------------------------------- | --------------------------------------- |
| 1   | Which SIDE each end leaves by  | `edge-anchors.ts` `facing` / `claimSides` | the two node centres, or a pin          |
| 2   | Which SLOT along that side     | `slotOrder` + `slotsAlong`                | where every far end sits                |
| 3   | How far the stub stands off    | `resolveEdgeAnchors`, `standoff`          | the edge's INDEX in that side's order   |
| 4   | The corridor between the stubs | `clearTurns`                              | cards, bands, and lanes already claimed |
| 5   | The drawn polyline             | `edge-geometry.ts` `edgePath`             | the four above                          |

Two things are resolved for the WHOLE design at once rather than per edge, and both have
to be: a side is chosen from where the other node sits, and a slot depends on which other
edges chose the same side. That is correct and it is also the source of every coupling
below — an edge's drawn position is a function of the whole document, not of its two
nodes.

## 2. What each decision does when something changes

### 2.1 `facing` is a step function with no hysteresis

Two thresholds on the centre delta: `isStacked` at `NODE_FOOTPRINT.width` (192) and
`isSideBySide` at `drawnNodeHeight()` (175). Not stacked → `left`/`right`. Stacked but
not side by side → `top`/`bottom`. Both → the side that reaches furthest, `right`/`left`
leading.

The consequence is that ONE grid step across a threshold moves an edge to a different
face of the card. Swept twenty steps, a single node produces 2 to 3 side flips per sweep
and 4 to 8 across a starter (part 3). Each flip is the line leaving by a different face
between two frames of a drag, which is the largest single visual discontinuity the board
can produce and the one most likely to read as "it jumped".

There is no hysteresis anywhere in it, and there is precedent for wanting some: the port
affordance has exactly that, `REVEAL_REACH` 72 to win the ports and `RELEASE_REACH` 108
to give them up, for the reason its docstring gives — one threshold makes a boundary
blink. The side choice has the same shape and none of the defence.

**Measured on 2026-09-07, and this section overstated it.** `testbeds/side-flips.ts` sweeps
every node forty steps on both axes and asks not how many flips there are but how many
REVERSE — a jump away and back within three steps, which is what a threshold being crossed
twice by one gesture looks like. **Zero, on every starter, out of 112 flips.** Every flip on
a one-way drag is the board being right: the cards genuinely changed which was where, and the
edge changed face once and stayed.

Two pure candidates were measured beside it, both still functions of the two positions
alone — the same test on centres snapped to the grid, and a deadband around each threshold
resolved toward the axis with more room. Quantising changes nothing at all, because the
positions are already on the grid. The deadband removes 12 flips of 112 and **removes the
same 12 at widths of 12, 24 and 48**, which is the tell: a deadband that resolves by a fixed
rule is still a step function. It MOVES the boundary; it does not remove one. Only history
removes a boundary, which is the thing this board does not have and would pay for in
purity.

What is left is genuinely narrower than "the biggest visual discontinuity on the board": a
hand parked exactly on a threshold will still flicker as it wobbles, and no sweep can say
how often that happens in use. **Recommendation: closed, not deferred.** Re-open it if
somebody reports the wobble, with the wobble as the evidence.

### 2.2 The slot order is keyed on the FAR end

`slotOrder` sorts a side's claims by where each edge's other end sits along that side's
axis, so lines do not cross between the card and the fan. It is the right key for
avoiding crossings and it means **an edge's attachment point on card A is a function of
where card C sits** — move a node at one end of the board and an edge attached to two
untouched cards can change where it lands.

Measured, this is the mildest of the couplings: nudging one node one grid step redraws at
most one untouched edge on any starter, and 0.0 to 0.1 on average (part 2). It is real
but it is not what anyone is noticing.

### 2.3 `slotsAlong` re-spaces the whole side when the count changes

Slots sit at a fixed `SLOT_PITCH` (24) about the side's CENTRE, so adding one edge to a
side moves every edge already on it by half a pitch. That is the mechanism behind the most
visible number in the audit: **drawing one new edge between two cards that are already on
the board redraws 1.6 to 2.0 existing edges on average and up to 5, and moves an existing
attachment point by up to 18 world units** (part 5). It holds at every size — the same
1.6 mean on a 50-node generated board (part 6).

That is a deliberate reversal, dated 2026-09-05 in `slotsAlong`'s own docstring: slots
used to ask for the coordinate their far end sat at, which kept a lone edge straight and
let two edges bunch at one end of a side. Symmetric spacing is more legible at rest and
strictly more coupled under edit.

The pitch also sets a capacity nobody has written down:

| edges on a side                         | 2–4 | 5   | 6    | 7   | 8    |
| --------------------------------------- | --- | --- | ---- | --- | ---- |
| pitch, vertical side (72 units of room) | 24  | 18  | 14.4 | 12  | 10.3 |
| pitch, horizontal side (144)            | 24  | 24  | 24   | 24  | 20.6 |

A port dot is 16 units across and `pickAt`'s reach is 11. So a vertical side is full at
four edges: at five the dots have two units of air between them, at six they overlap, and
the affordance degrades before the drawing does — the reader can no longer see which dot
they are about to get, and adjacent catchments merge. `region.split` and
`checkout.fan-out` already carry sides with four.

### 2.4 The stub is the edge's INDEX, and it can eat a bend

`standoff` is `ORTHOGONAL_STUB + index * STUB_PITCH` — 24, 48, 72 — so an edge's stub
grows when another edge sorts ahead of it on the same side. `keptWaypoints` then drops
every declared waypoint that now lies inside the stub.

Measured, with a bend slid to 36 units off the card's edge:

```
alone on the side     stub 24   declared 2   walked 2   turns drawn 5
one more edge on it   stub 48   declared 2   walked 0   turns drawn 1
```

**A hand-placed bend disappears from the drawn line when an unrelated edge joins the same
side** — and the two waypoints stay in the document, so the route is invisible and still
there. Delete the neighbour and the bend comes back. Nothing is dispatched, nothing is
said, and the diff shows no change because nothing changed: the document is intact and
only the drawing moved.

The trim itself is right — its docstring has the reasoning, and walking to a waypoint
inside the stub draws a reversal. What is wrong is that the input to the trim moves for a
reason that has nothing to do with the edge that owns the waypoint.

**A second trim defect, found authoring the corpus's first route _(2026-09-07, fixed at
`e5f4908`)_.** The predicate had the two vertical sides backwards — world +y is up, so a
`bottom` stub ends at a smaller y than its card — and kept the waypoint inside the stub while
dropping every one ahead of it. Any edge aimed off a top or bottom port lost its whole bend
and drew as though nobody had bent it. Invisible here for the same reason as everything else
in this section: every route the layout writes runs between a left side and a right one, and
so did every fixture. `tests/board/edge-waypoints.test.ts` pins all four sides at both ends.

**The growing stub is fixed too _(2026-09-07, `2e4199c`)_, and the numbers are in
`testbeds/bend-survival.ts`.** A bent edge keeps the plain stub whatever its slot. On the case
above: 2 of 2 waypoints walked with one and with two neighbours, where it was 0 of 2, and no
crossing added. What remains is a 12-unit jog per neighbour — the slot moves the port and the
corner does not — which none of the three candidates touches, and which `PLACEMENT.md` §9 now
carries against E10.

### 2.5 `clearTurns` searches a discrete set, and the set is scored against a shared map

The corridor search is deliberately small: one free coordinate, nine candidates from
`turnCandidates` (midpoint first, then ±15/30/42/85% of the span), plus twenty-five
cross-axis candidates when both stubs share an axis. Scored as a TUPLE — card, then lane,
then band — rather than a weighted sum, which is the right call and stated well.

Two properties follow. The candidate set is DISCRETE, so a continuous drag produces a
route that snaps between a fixed number of shapes rather than sliding. And `lanes` is
filled as the walk goes, so **the answer depends on the order `design.edges` is in** —
the module says so in as many words. Measured, rotation of the array changes nothing on
four starters and redraws 2 edges on `timeline.fan-out` (part 1). Small, real, and
invisible to the diff, since `canonicalDesignForm` sorts edges before anything compares.

The walk order is `via`-carrying edges first, then document order. Nothing else orders it
— not length, not how constrained an edge is — so the first edge in the file gets the
corridor it wants and the last takes what is left.

### 2.6 Who writes a route, and who takes one away

_Overtaken: `scope-edge-model.md` §1 has the table as of 2026-09-10, and Phase 52 replaces
it with one rule (ADR-039). Kept as the record of what was true on 2026-09-07._

| Writer          | Writes                                 | When                                   |
| --------------- | -------------------------------------- | -------------------------------------- |
| `connect`       | `from.side` always; `to.side` on a dot | every new edge dragged out             |
| `finishEdgeEnd` | the dropped end's side                 | re-pointing an end onto a dot          |
| `place-node`    | `from.side`                            | growing a node from a port             |
| splice          | both sides                             | dropping a component on an edge        |
| `segment-drag`  | `via`                                  | sliding a segment                      |
| `layeredLayout` | `via`                                  | arrange, for edges it had to subdivide |

| Clearer                         | Clears                                                                                                          | When                                         |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| context menu, "Automatic route" | the whole entry                                                                                                 | asked for                                    |
| `arrangeCommands`               | the whole entry for an edge with both ends inside; the inside end's pin and `via` for one crossing the boundary | arrange — the crossing half as of 2026-09-07 |
| `dropEdgeWaypoints`             | `via` only                                                                                                      | a node moves (as of 2026-09-06)              |

The arrange asymmetry this paragraph used to name — an edge leaving the selection kept a
pin chosen for a layout that no longer existed — closed at `6d1de2f`. The end inside the
selection is released, pin and bend; the end outside keeps its pin, because that card did
not move and the pin is a decision about it.

## 3. The pin is invisible state, and the current default is the worst corner

`claimSides` gives a pin absolute precedence — _"a pin wins outright, and it is now the
ONLY thing that can put an edge on a side its neighbour does not face"_ — which is the
right rule for something somebody asked for. The problem is who asked.

`connect` writes `{ from: { side: fromSide } }` on **every** edge dragged out of a port,
unconditionally. The reasoning is sound in isolation — the side you pulled from is the one
part of the gesture that was a decision — but the effect is that a board built by hand has
a pin on essentially every edge, put there by people who were drawing a connection rather
than aiming one. From then on, `facing` is inert for those ends. Move the cards around and
the sides do not follow.

The same sweep as part 3, against boards pinned three ways:

| starter           | side flips: auto / source / both | card cut: auto / source / both |
| ----------------- | -------------------------------- | ------------------------------ |
| checkout.fan-out  | 4 / 4 / **0**                    | **912** / 1086 / 1080          |
| feed.read-path    | 4 / 4 / **0**                    | **648** / 868 / 864            |
| ingest.write-path | 2 / 2 / **0**                    | **585** / 697 / 693            |
| region.split      | 0 / 0 / 0                        | 441 / 441 / 441                |
| timeline.fan-out  | 2 / 2 / **0**                    | **441** / 561 / 510            |

`source` is what the app writes today. It is dominated in both columns at once: the flips
are unchanged, because they come from the unpinned end, and the cutting is as bad as
full pinning or worse. Whatever one thinks of pinning, half of it is the wrong amount.

Two secondary facts about pins:

- **There is no pin mark.** A pinned end is drawn exactly like an automatic one; the only
  sign is a context-menu row that appears. `scope-slot-control.md` §7 already names this
  and hands it to `docs/reference/UI.md`. It matters more than it looks, because the two kinds of
  edge behave differently under every edit above and the reader has no way to sort them.
- **Nothing ages a pin out.** A side chosen when the target was to the left is still
  honoured after the target is dragged to the right, and the only repairs are a
  context-menu row and an arrange.

## 4. The measurements, in one place

Every number from `pnpm exec tsx docs/evidence/testbeds/route-stability.ts`, on the five
shipped starters after `layeredLayout`.

| Measurement                    | Result                                                                |
| ------------------------------ | --------------------------------------------------------------------- |
| 1. Edge array rotated          | 0 edges redrawn on four starters, 2 on `timeline.fan-out`             |
| 2. One node nudged one step    | at most 1 untouched edge redrawn; mean 0.0–0.1                        |
| 3. One node swept 20 steps     | 2–3 side flips per sweep, 4–8 per starter                             |
| 4. Sides carrying 2+ edges     | 1–3 of 7–12 sides used; busiest carries 4                             |
| 5. One new edge drawn          | 1.6–2.0 existing edges redrawn (worst 5), anchors move up to 18 units |
| 6. Generated tree, 14–50 nodes | same 1.6 mean; nudge blast radius 0                                   |
| 7. Bend inside a grown stub    | 2 waypoints walked → 0, silently, document unchanged                  |
| 8. Pinned vs automatic         | see §3                                                                |

## 5. Ranked, with a recommendation each

1. **The unconditional source pin** (§3). Recommendation: stop writing a pin the user did
   not ask for — pin only what a drop on a DOT names, on both ends, and let the face mean
   "no opinion" as `finishEdgeEnd` already reads it. That moves the board from the
   `source` column to something between `auto` and `both`, both of which beat it. It is
   a behaviour change to a gesture people rely on, so it wants a decision rather than a
   commit.
2. **The vanishing bend** (§2.4). Recommendation: treat a declared waypoint as measured
   from the ANCHOR rather than from the stub, or clamp instead of trimming when the stub
   is what moved. A bend that disappears because of an edge somebody else drew is the
   worst kind of unpredictability, because nothing on screen or in the document records
   that it happened.
3. ~~**No hysteresis on `facing`** (§2.1).~~ **Closed by measurement, 2026-09-07.** The
   original recommendation was a release threshold like the port affordance's. What the
   measurement found is that there is nothing for it to fix on a one-way drag — zero of 112
   flips reverse — and that no PURE threshold change helps, because a deadband is still a
   step function. Real hysteresis would cost the property that routing is a function of the
   document, for a wobble nobody has reported. See §2.1.
4. **Side capacity is undeclared** (§2.3). Recommendation: say what a full side is —
   four on a vertical side — and decide what a fifth edge does. Today it compresses until
   the dots overlap and the affordance stops being pointable, with nothing said.
5. ~~**Arrange leaves boundary pins**~~ (§2.6). Done at `6d1de2f`, as recommended: the end
   inside the selection loses its pin and the bend, and the end outside keeps its pin.
6. ~~**The corpus has no routes at all**~~ (§3). Done at `ae01892`: `checkout.fan-out` aims
   `orders-ledger` out of a bottom port, along the channel between its rows, into a top port —
   both ends pinned and a bend. It earned its keep before it landed: authoring it is what found
   the vertical trim above.
7. **Edge-order dependence** (§2.5). Recommendation: leave it. It is 2 edges on one
   starter, the module documents it, and the fix — ordering the walk by something
   intrinsic — is a bigger change than the symptom justifies.

## 6. What this did not measure, and what would make it wrong

- **Everything here is geometry on a static design.** Nothing measures what the board
  looks like DURING a drag, where the preview resolves against a provisional design and
  the answer changes at pointer rate. The one defect found there this week —
  `anchorUnder` resolving nothing at all for seven commits — was found by looking, not by
  measuring.
- **The starters are five sparse boards** whose busiest side carries four edges. The
  generated tree is denser in node count and no denser per side, so nothing here tests a
  board where sides are genuinely full. If real boards routinely put five edges on one
  side, §2.3 stops being a limit and becomes the main event.
- **No user boards were measured**, because none are in the repository. The pinning claim
  in §3 rests on reading the write sites rather than on counting pins in the wild; a board
  built entirely by arranging rather than dragging would carry none of them.
- **"Unpredictable" was not decomposed with the person who said it.** The ranking above is
  by measured blast radius, which is a proxy. If the actual complaint is one specific
  jump, §2.1 is the first place to look and this note is longer than it needed to be.
