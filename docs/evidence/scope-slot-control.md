# Manual slot control — the drop already names the slot, and the release throws it away

_Investigated 2026-09-06. Evidence, not a decision._

Deferred at the end of the previous session in this shape: `EdgeRoute.from` and `.to` grow
from `{ side }` to `{ side, slot? }`, the pin sits ALONGSIDE the existing far-end ordering
rather than replacing it, and it "needs a gesture that doesn't collide with the repoint
drag." This note scopes the three parts — the format, the merge rule, the gesture — and finds
that the third was mis-stated.

**The gesture exists, and the release discards its answer.** While an end is in the air a
card draws one dot per slot it would have, `pickAt` resolves the drop to exactly one of
those dots and hands back its world point, and the release reads the dot's SIDE and drops
its index — `edge-slots.ts:62` says so in as many words: _"every slot on a side does the same
thing — a pin names the side, not the slot."_ The collision the deferral feared presumed a
second gesture. There is no second gesture, only a value the first one already computes and
throws away.

**The subject is small in the corpus and real on a hand-built board.** Seven of the forty-nine
sides that carry an edge in the shipped starters carry two or more; two of those seven put
two far ends on one row, where which line sits higher is decided by the alphabetical order of
two UUIDs.

**Found on the way, and measured: the re-point release does not pin the side on most of the
dots it draws.** `finishEdgeEnd` resolves the dropped side against the four side MIDPOINTS
(`candidateAnchors`) with an 11-unit reach, while the dots on screen are the per-slot ones
(`candidateSlots`) a grid step apart. Across the corpus, on the 49 sides already carrying an
edge, a re-pointed end let go exactly on a drawn dot pins that side at 5 of 109 dots. The
other 104 write nothing or leave the side to the router, after a preview drew the line
arriving there. `bfdf1d1` fixed exactly this for the line (`anchorUnder` calls `pickAt` now)
and renamed the call in the release without moving it. A slot pin cannot be built on that
seam until the release reads the hit it already holds — which is a smaller change than the
slot itself, and the right first commit.

## 0. Built 2026-09-09, and the ports are what made it cheap

**A slot is a PLACE now, not an index into a list.** This note was written on 2026-09-06,
against a resolver that spaced a side's edges evenly about its centre and re-spaced the
whole side whenever the count changed — so "the second of three" meant a different point
the moment a fourth arrived, and §4.1 had to argue about clamping and shifting.

E5's repair (2026-09-09) replaced that with a fixed row of five ports a grid step apart
that hold still when an edge joins or leaves. Three things follow, and all three make this
feature smaller than it was sized:

- **A pin cannot go stale by arithmetic.** Slot 1 is the same point on the card whatever
  else is attached, so §4.1's "removing a neighbour leaves an index past the end" is now
  only reachable from a hand-edited file, where it clamps.
- **§5's merge rule collapses.** A pinned claim asks for its port and a free one asks for
  the port nearest the midpoint between its two cards; both go through one pass. There is
  no separate "pinned take their index, free fill the rest" — a pin is a preference the
  reader wrote down rather than one the router derived, and nothing else about it differs.
- **§10's "if dots overlap at the zoom people actually work at" is answered.** Five ports
  at a fixed grid step is a known spacing rather than something that compresses as a side
  fills.

**What was NOT anticipated, and it is what made the gesture usable.** The card offered one
dot per edge plus one, on the argument that this is "the arrangement the release produces".
That argument dies with the feature: a drop names a port, so the arrangement depends on
WHICH dot it lands on, and a preview drawing only the ports in use leaves the rest
unreachable — the reader drags an end along the side, finds no dot where they are aiming,
and the release writes nothing. `candidateSlots` draws the card's whole row now, which also
means it needs neither the design nor where the held line comes from.

**§8's alternatives are unaffected** and stay declined for their own reasons. §2's finding
that the corpus is the wrong instrument stands too — what settled it was somebody trying
the gesture and finding it did nothing.

## 1. What a slot is today

An anchor is a side; a slot is derived. `resolveEdgeAnchors` groups every claim by
`node:side`, sorts the group by where each edge's FAR end sits along that side's own axis
(`edge-anchors.ts:372`), and hands the sorted list to `slotsAlong`, which spaces them at a
fixed pitch about the side's centre (`edge-anchors.ts:164`). The stub each edge stands off
before turning is nested by the same index (`:403`), which is what stops a fan reading as a
comb.

| Constant     | Value   | Source                | Consequence                                                                  |
| ------------ | ------- | --------------------- | ---------------------------------------------------------------------------- |
| `SLOT_PITCH` | 24      | `edge-anchors.ts:622` | two dots a grid step apart read as two                                       |
| `SLOT_INSET` | 24      | `edge-anchors.ts:612` | the usable span is the side minus a step each end                            |
| card         | 192×120 | `node-geometry.ts`    | vertical span 72 → **4 slots** before compressing; horizontal 144 → 7        |
| reach        | 11      | `picking.ts:558`      | adjacent dots are distinct targets at scale ≥ 0.92; below that, nearest wins |

Two facts about the ordering that the file format would have to state and that nobody has
had to say aloud yet:

- **Index 0 is the LOW coordinate**, and world y grows toward the top of the screen
  (`edge-anchors.ts:125`). On `left` and `right`, slot 0 is the BOTTOM of the card; on `top`
  and `bottom` it is the left. `sideSlots` and `candidateSlots` return dots in the same
  order, so the dot a reader counts as "first from the top" on a vertical side is the last
  index.
- **Two far ends on one row are ordered by document order**, which after one round trip through the file is
  ascending UTF-16 order of the edge ids (`FORMAT.md` §4.4) — the spelling of two UUIDs. On
  `checkout.fan-out` as authored, `orders-history` and `orders-ledger` both head for the row
  below at y = −240 and take slots −36 and −12 in that order because `h` sorts before `l`.

## 2. Does it have a subject

`docs/evidence/testbeds/side-occupancy.ts`, part one. Every shipped starter, as authored and
after `layeredLayout`; a side is "busy" when two or more edges share it.

```
starter                edges ends sides | AUTHORED busy sides           | AUTO-LAID busy sides
checkout.fan-out          8   16    12 | orders:right×4 ledger:left×2   | orders:right×4 ledger:left×2
  one row  authored: orders:right   auto-laid: ledger:left
feed.read-path            7   14    11 | client:right×2 feed:right×3    | client:right×2 edge:left×2 feed:right×3
ingest.write-path         6   12    10 | ingest:right×2 firehose:right×2 | ingest:right×2 firehose:right×2
region.split              4    8     8 | —                              | api:right×2
timeline.fan-out          5   10     8 | api:right×3                    | api:right×3
```

Four findings.

**Seven of 49 sides as authored; nine after auto-layout.** The rest carry one edge, where a
slot pin and a side pin are the same statement. On a busy side the choice is between two,
three or four positions, never more: `orders:right×4` is exactly the vertical ceiling from
§1, and a fifth edge there compresses the pitch to 18.

**No busy side carries both directions.** Every one is all-departures or all-arrivals. The
case a slot pin is most obviously FOR — put the one arrival at the top and the departures
below it — has no corpus subject, which does not mean it has no user; it means the corpus
cannot measure it. `MILESTONE-45.md`'s port investigation counted seven ends the same way, six
of them these, and read them as three genuinely shared and four flattened.

**Two sides with two far ends on one row.** `orders:right` as authored and `ledger:left`
auto-laid. These are the only places in the corpus where the router's order was arbitrary
rather than merely automatic —
and the only places a reader could look at a board and say "those two are the wrong way
round" with the router unable to disagree.

**The corpus is the wrong instrument for the question.** `scope-layered-layout.md` §9 said it
of the router and it holds here: a starter is nine nodes arranged once. Whether a hand-built
board puts four edges on one side, and whether the person who built it cares which is which,
is only visible on that board. The previous session's working design — the one that raised
this — is not in the repository and was not measured.

## 3. The gesture is the one that exists

Walk the drop as the code does today, with an end in the air over a card whose right side
already carries two edges.

1. `candidateNodeAt` names the card (`edge-slots.ts`, one node offers and it holds).
2. `candidateSlots` draws **three** dots on that side — the two it has, plus one — at
   −24, 0, +24 from the centre (`edge-slots.ts:84`).
3. `pickAt` resolves the pointer to the nearest dot within reach and returns a `port` hit
   carrying `anchorSide` and `at`, the dot's own world point (`picking.ts:535`).
4. The preview pins that SIDE on a provisional design and asks the router where the pending
   edge lands (`edge-preview.ts:97`); the router sorts it among the side's edges by its far
   end, and the line is drawn to the router's slot — `graph-layer.ts:893` draws
   `pending.path` when there is one.
5. The release reads `anchorSide`. The index of the dot — which of the three — is not read
   by anything.

So at step 4 the pointer is on dot _k_ and the line ends at dot _rank(far end)_. They agree
for exactly one of the three dots. On a side with _n_ edges, _n_ of the _n+1_ dots draw the
line somewhere other than under the pointer, by arithmetic rather than by defect: the dots
say "here are the places this side will have", and the line says "and this is the one you
get." That is the state the previous session left on purpose, and it is the state that made
someone ask for slot control.

**The gesture that gives a slot is the drop, reading the index.** Let go on dot _k_ and the
edge takes slot _k_. Let go on the face and the router chooses, side and slot both. It is
one drag, the one that already exists, and the three cases the deferral wanted all fall out:

| Drop                                              | Today                            | With the index read               |
| ------------------------------------------------- | -------------------------------- | --------------------------------- |
| new edge, on a dot                                | `from.side` pinned; `to` free    | `from` pinned; `to: {side, slot}` |
| re-point, on a dot of another card                | side pinned (when it hits, §3.1) | `{side, slot}` pinned             |
| re-point, on a **different dot of the same side** | nothing written                  | slot pinned — **the reorder**     |
| any, on the face                                  | side left to the router          | unchanged                         |

The third row is the "manual slot control alongside the auto ordering" the deferral asked
for: pick an end up, put it down one dot over. It needs no new gesture because it is the
same gesture ending on the same card.

**draw.io's rule is this one, with a third case.** `mxConstraintHandler` snaps the pointer to
the nearest fixed point when it is inside that point's icon (`intersects`, a bounds test)
and writes it as `exitX`/`exitY` fractions on the edge's style; dropping on the shape's
outline away from a point writes a fixed point at that fraction (`getOutlineConstraint`,
enabled by `outlineConnect = true` at `Graph.js:26775`); dropping inside the shape writes
nothing and the connection floats (`mxGraph.js:7163` clears all five keys). One drag, three
outcomes, decided by where the pointer is let go. Ours already makes the fixed/floating cut
at the side level — `finishEdgeEnd`'s own comment, _"landing on an anchor IS the side, and
landing anywhere else is not"_ (`viewport-controls.ts:751`) — and the slot is the same cut one
level down. tldraw draws the line differently, between a centre binding and a "precise"
binding to the exact point, and reaches precise by holding the pointer still on the shape
or with a modifier; the distinction is the same one.

### 3.1 What the release does with the dots today, measured

`side-occupancy.ts`, part two. Every dot `candidateSlots` draws across the five starters
while an end is in the air, let go exactly on that dot, resolved the way `finishEdgeEnd`
resolves it: `nearestCandidate` over `candidateAnchors` — the four side midpoints — within
`candidateReach`.

```
at scale 1, reach 11 world units
sides 132, of which 49 already carry an edge
dots drawn 192; a re-pointed end let go on one pins a side at 88
dots on sides already carrying an edge 109; pinned at 5
```

The 88 are the 83 empty sides, whose one dot IS the midpoint, plus five. The five are the
middle dot of the four sides that carry exactly two edges (three dots at −24, 0, +24) and of
`orders:right` (five dots, the middle one at 0). **Every side carrying one edge — 2 dots at
±12, 12 > 11 — and every side carrying three pins on none of its dots.**

What that means on a board. Pick up an end from a side with one other edge on it, put it
down on the other dot: nothing is written, and the two edges stay in the order the router
chose. Drop a re-pointed end on a dot of a card's side that already has an edge: the line
was drawn arriving there, the side is not pinned, and the router chooses the facing side —
which is usually the same side, so it is survivable in the way `bfdf1d1` said its own defect
was: _"never on WHICH card."_ It is also zoom-dependent, because the reach is 11 SCREEN pixels
in world units: at scale 0.92 the ±12 dots start to pin and at 0.46 the ±24 ones do, so
whether a drop on a drawn dot writes a side depends on how far out the board is zoomed.

`bfdf1d1`'s diff shows how it survived: the commit replaced `candidateSideAt` with
`nearestCandidate` in `finishEdgeEnd` and left `candidateAnchors` as its argument, while
moving `anchorUnder` — the preview — onto `pickAt`. The test it added pins the line and the
NODE; the side the release writes is asserted nowhere. `finishNewEdge` is unaffected only because it never
pins the arriving side at all (§6).

**The repair is what the commit message already argued, applied to the other half.** The
release holds `target`, which is the `port` hit `pickAt` produced with `anchorSide` and
`at` on it; the second walk is redundant with it and disagrees with it. Read the hit. That
is the first commit of this work whether or not a slot ever lands, and it is where a
`slot` field on the hit would go.

**Landed the same day, `857eea6`.** The release reads the hit; the test pins that the hit on
every drawn dot is that dot, side and all, and keeps the anchors-only walk as the witness
that it missed both dots beside an occupied side's midpoint.

## 4. The format change

```yaml
routes:
  orders-ledger:
    from: { side: right, slot: 1 } # slot omitted → the router's ordering
    to: { side: left }
```

**Within `@2`, no version bump.** `routes` itself was added within `@2` on the argument
`FORMAT.md` §5.1 records — a droppable sidecar gaining a key is not a semantic change — and
`slot` is a key inside that sidecar. `EdgeRoute` is a plain `z.object`, so an older build
parses `{ side: right, slot: 1 }` as `{ side: right }`: it keeps the pin it understands and
loses the one it does not, which is the right degradation and the one §6.1 already promises
(_"unlike `layout`, this mapping does NOT carry unknown keys"_). §4.6 says a reader SHOULD
report the dropped key. The `Since` column reads `@2` with the same footnote `routes` has.

**`slot` requires `side`.** A slot on a side the router chooses is an index into a list
that does not exist yet. The schema already says so by shape — `slot` lives inside the
`{ side }` object, so there is no way to write one without the other — and `pinEdgeSide`'s
`AUTOMATIC` clears the whole end, slot included.

**On `routes`, not on `Edge.from.port`.** The endpoint's `port` is the registry's name for
the ONE port that direction has, and invariants 5 and 11 put geometry in the sidecar. A slot
is where a line touches a card; it is not what the line means.

**It does not go stale.** §6.1 draws the line at _"`via` goes stale and `from`/`to` do
not"_: a coordinate dies when its node moves, a side survives. An index is not a
coordinate, so `slot` is on the side's side of that line and `droppedRoutes` need not touch
it. What can go stale is the REASON for it — the far end moves to the other side of the
card and the pinned slot now crosses a neighbour the router would have kept clear of. That
is the same class as a side pin producing a detour, and §6.1 already settles it: a pin that
produces a questionable shape is a rule's business, not the format's. Invariant 7.

### 4.1 What `slot` holds — three options

**An index, counted along the side (recommended).** It is what the dot means: the reader
dropped on the second of three. It is what the resolver already has: `slotsAlong` returns
positions by index and `standoff` nests by index. Removing a neighbour leaves an index past
the end, which clamps to the last slot; adding one shifts nothing that was pinned.

**A fraction along the side, draw.io's `exitX`.** Declined, and the reason is the decision
of 2026-09-05 recorded at `edge-anchors.ts:164`: slots are SYMMETRIC about the centre at a
fixed pitch, chosen over "each slot asks for the coordinate its far end sits at" because
evenly spaced ports are legible and drifting ones read as a mistake. A fraction is either
snapped to the nearest derived slot — an index wearing a decimal — or honoured, which puts
one port off the ladder the others sit on and reintroduces the drift on purpose. draw.io
can use a fraction because its shapes declare fixed points at 0.25/0.5/0.75; ours derive
them from the edge count.

**A reference to a neighbour** — "before `orders-history`". Declined: it dangles when the
neighbour is removed, it cannot express "the top slot" on a side with no neighbour, and the
dot the reader dropped on is a place rather than a relation.

### 4.2 Which way it counts — a decision the code has and the file does not

`slotsAlong` counts from the low world coordinate, and world y grows upward, so on `right`
slot 0 is the bottom. That is a fact about the projection that already needs a comment
where it bites (`edge-anchors.ts:125`), and a file format is read by people who have never
seen that comment.

The recommendation is **reading order in the file** — top to bottom on `left` and `right`,
left to right on `top` and `bottom` — with the inversion done once in the resolver, because
the alternative is a `slot: 0` that means "bottom" in a document a colleague reads in a pull
request. The cost is one mapping and the discipline that `candidateSlots` numbers its dots
the same way the file does, which a test can pin by dropping on every dot and reading back
the slot.

## 5. The merge rule — pinned and free on one side

Pure, stateless, per side, and byte-identical to today when nothing is pinned. That last
property is the test to write first, on the corpus-retune rule in `ROADMAP.md`: a mechanism
declaring nothing is additive by construction, and provably so.

1. **n** is the number of claims on the side, pinned and free together. The slot
   positions are `slotsAlong(span, n)` — unchanged.
2. **Pinned claims take their index**, clamped to `n − 1`. Two pins on one index resolve in
   far-end order, the loser stepping to the next free index upward. Deterministic, and only
   reachable by editing the file or by a neighbour's removal.
3. **Free claims fill the remaining indices in far-end order** — the existing sort, over a
   shorter list.
4. **Stub nesting stays keyed by the final index**, so the approaches still do not cross
   each other on the way in.

Two things it deliberately does not do. It does not treat a pinned slot as a constraint on
the ORDER of the free ones — a pin at index 0 and three free edges gives the free three
indices 1–3 in their own order, which is what a reader who pinned one thing expects. And it
does not search for a crossing-free assignment when a pin creates a crossing between the
card and the fan: the far-end order exists to prevent that crossing, a pin is the reader
overriding it, and the router honouring the override is the whole point (§4).

**The fan crossing is a separate, cheaper repair and should land regardless.** Two far ends
on one row are ordered lexically today. Ordering them geometrically — by which line turns
first — removes both arbitrary cases in §2 for one comparator, and does it for every board
rather than only the ones somebody pins by hand. Which of the two belongs OUTER is a routing
question about the nested stubs, not a slot question, and this note does not settle it.

**Landed the same day, after `857eea6`.** `slotOrder` in `edge-anchors.ts`: the line to the
nearer far end turns first, so it takes the slot on the side it is heading for — low when
the row is below or left of the card, high when above or right. Measured with a crossing
count over every starter's drawn paths: the auto-laid `ledger:left` pair had drawn the
crossing and no longer does, nothing else on the corpus moved, and
`route-fragility` is byte-identical. The authored `orders:right` pair already had the order
the rule gives, by the luck of `h` before `l`.

## 6. Two release paths, two rules, one preview

`connect` pins only `from.side`, deliberately: _"Only the side the drag STARTED from is
pinned. Where it lands is a place the pointer happened to be, and the router picks the
target's side from geometry better than a drop position does"_ (`viewport-controls.ts:225`).
`finishEdgeEnd` pins the side the end was dropped on (`:751`). `designWithPendingEnd` pins
BOTH ends on the provisional design the preview draws from (`edge-preview.ts:97`), for both
gestures.

So a NEW edge let go on a non-facing dot — the top of a card that sits to the right, say —
is previewed arriving at the top and lands on the left. The dots on all four sides of the
candidate node are drawn while a new edge is in the air, so the non-facing ones are
reachable and the preview commits to them.

**Read from the code rather than watched, and that half was wrong.** The claim here was that
the browser tooling cannot hold a button down. It can: `left_click_drag` presses, moves and
releases, which is the whole gesture, and the defect above was reproduced on a two-card board
by dropping a new edge on the App Server's top dot and watching it arrive at the left. What
remains true is the other half — `placement-gesture.test.ts` tests the pure half of a drag and
nothing drives `attachViewportControls`, so the release is not under test either way.

A slot pin cannot land on the new-edge path without choosing. Two ways to close it:

- **Honour the drop on both paths**: a dot writes `{ side, slot }`, the face writes nothing.
  One rule, the one `finishEdgeEnd` already states, and the draw.io rule. It reverses the
  decision at `:225`, and the case for reversing it is that the affordance already
  contradicts it — a dot drawn on a side that the drop will not honour is the shape
  `CLAUDE.md`'s arrowhead entry warns about, a channel with nothing to check it.
- **Draw a new edge's dots only on the facing side**, so the affordance says what the
  release does. Keeps `:225` and makes it visible; costs the reader the ability to aim a
  new edge at a side of their choosing without a second drag.

Recommended: the first. The second buys consistency by promising less, which is the trade
`MILESTONE-45.md` declined for the edge chip.

**Built the same day, as the first.** `connect` takes the side the release landed on and pins
`to` when there was a dot under it; a drop on the face still writes nothing, which is how the
gesture says "no opinion". Watched both ways on the board rather than argued: with the pin the
new edge arrives at the top dot it was dropped on, and with it reverted the same drop lands on
the facing left side alongside the edge already there.

## 7. What a slot pin inherits

Three behaviours a side pin has today that a slot would share, none of them this note's to
fix and all of them worth knowing before the first one is reported as new.

- ~~**`droppedRoutes` unsets the whole entry.**~~ **Fixed the same day.** A node moving
  dropped its edges' `via` by unsetting the ROUTE, sides included — so an edge carrying both
  a bend and a pinned side lost the side the moment either card moved, for a reason that
  applies only to the bend. `dropEdgeWaypoints` unsets `via` and keeps the ends, and it lives
  in `route-commands.ts` because the rule it needs is that file's own: a route with nothing
  left in it comes OUT of the document rather than sitting there empty. It had not bitten
  because nothing writes both to one edge except a person, and a slot is the kind of thing a
  person writes.
- **An arrange clears every pin** (`arrange-commands.ts:45`). That is the right escape hatch
  and it is silent; the reader who pinned three slots and pressed arrange learns from the
  board. `keepsRoutes` guards a drag and not an arrange.
- **A pin has no mark.** The only sign that an edge is pinned is a context-menu row that
  appears (`board-context-menu.tsx:282`, "Automatic route"). For a side that was
  survivable, since a pinned side is usually the side the router would choose. A pinned
  SLOT is chosen against the router's own ordering and looks exactly like an unpinned one.
  `CLAUDE.md`'s rule — do not remove the only thing that can contradict a visual channel —
  cuts the other way here: there is nothing to remove, because nothing was ever drawn.
  Smallest candidate: the end discs a selected edge already draws, filled when that end is
  pinned. `docs/reference/UI.md` owns the answer.

## 8. Alternatives that were considered

- **A modifier on the end drag** — Shift to slide along the side, plain to re-point. It is
  draw.io's own Shift-for-outline, and it fails `UI.md` §6's test the route sub-mode failed:
  a control nobody finds is worth less than a busy line. Alt is unused on the board and
  should stay that way for the same reason.
- **A field in the inspector** — "2nd of 3 on the right". Legal under `CLAUDE.md`'s
  sidebar rule and wrong under `route-commands.ts`'s: every route decision except clearing
  is made by putting something somewhere, because clearing is an absence and everything
  else is a place. A slot is a place.
- **Fewer dots** — one per side while an edge is in the air, so the affordance promises
  only what the release delivers. Reverses `295ba0f` and `8d4cd12`, which put the dots there
  so the reader can see where a side is GOING, and it is the same trade as §6's second
  option.
- **The fan crossing and nothing else.** Removes both arbitrary cases in the corpus and
  none of the deliberate ones. It is not an alternative to a slot; it is the part of a slot
  that costs one line, and §5 says to land it regardless.

## 9. Sizing

Small, with one ordering constraint: §3.1's repair first, because every test of the slot
goes through the release, and the release currently cannot see the dot.

| Step                                                  | Files                                                            | Size |
| ----------------------------------------------------- | ---------------------------------------------------------------- | ---- |
| Release reads the hit it holds                        | `viewport-controls.ts` (`finishEdgeEnd`); test on the side       | XS   |
| `slot` on the hit and the dots                        | `picking.ts` (`port` hit), `edge-slots.ts` (index per dot)       | XS   |
| Schema and format                                     | `design.ts`, `FORMAT.md` §6.1, `format/document.ts`, golden      | S    |
| Merge rule                                            | `edge-anchors.ts` (`resolveEdgeAnchors`), `edge-routing.test.ts` | S    |
| Both releases write `{ side, slot }`; preview pins it | `viewport-controls.ts`, `edge-preview.ts`, `route-commands.ts`   | S    |
| A pin mark for a pinned end                           | `graph-layer.ts`, `UI.md`                                        | S    |

Tests, in the order they become writable: a solve of the corpus routes byte-identically with
no pins (the additive proof); `pinEdgeSide` writes and `AUTOMATIC` clears the slot; a pinned
index is honoured, clamped, and loses a collision to far-end order; dropping on every drawn
dot lands the edge on that dot and reads the same slot back — the `board-preview.test.ts`
grid, extended from "which card" to "which dot"; the golden file round-trips a slot.

## 10. What would make this wrong

- **If the boards people build never put three edges on a side**, the fan crossing alone
  covers the corpus and the slot is a field nobody writes. The previous session's board is
  the only evidence either way and it was not kept.
- **If the reader's intent on a dot is "this side" and not "this dot"**, then honouring the
  index pins things nobody meant, and every busy side accumulates pins the first time
  someone re-points near it. The counter is that the face is the larger target and means
  "anywhere", and that an arrange clears them — but that is an argument, and the way to
  find out is to watch someone use it.
- **If dots overlap at the zoom people actually work at.** At scale 0.46 the reach is 24
  and two adjacent dots share a catchment; `nearestCandidate` still answers deterministically,
  but the reader cannot see which one won until the line moves. The preview honouring the
  slot (§3, step 4 with the slot pinned) is what makes that visible, so it has to ship with
  the release change and not after it.
- **If the merge rule's collision case is reachable from the board** rather than only from
  the file. It should not be — the dots are one per slot and a drop takes one — and a test
  should say so.

## 11. The decisions this leaves

1. **Whether to build it at all**, given §2. Recommendation: §3.1's repair and §5's
   fan crossing regardless — both landed the same day — and the slot when a hand-built board
   asks for it a second time, which is a trigger rather than a date.
2. **What `slot` holds.** Recommendation: an index (§4.1), in reading order (§4.2).
3. **Whether a dot always writes the slot, or only when it differs from the router's
   choice.** Recommendation: always. A conditional write is invisible, and the precedent
   for "nothing was asked for" (`viewport-controls.ts:781`) is a drop on the SAME place, not a
   drop that happened to agree. The face is the way to say "no opinion".
4. ~~**Whether a new edge honours the drop** (§6).~~ **Answered yes and built**, one rule for
   both releases: a dot pins the side it was dropped on, the face pins nothing.
5. **What a pinned end looks like** (§7). Owned by `UI.md`; the end disc is the smallest
   candidate.
