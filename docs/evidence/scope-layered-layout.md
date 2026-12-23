# Auto-layout, restated — the constant that should not exist

_Investigated 2026-09-05. Evidence, not a decision._

Three defects were found by building a design by hand and looking at it, and each was
repaired with a patch: **lane assignment** so two edges stop sharing a corridor
(`92601dd`), **graded obstacle costs** so a route prefers a card's empty margin to its
face, and **a wider `ROW_SPACING`** so there is somewhere to route at all.

**All three are approximations to one constraint that is stated nowhere and, as written,
cannot be satisfied.** `packages/kzkt/src/design/auto-layout.ts:34` sets `ROW_SPACING = 168`
and a node's drawn height is 175. The rows overlap by seven units before a single edge
exists. No cost function over routes can find clear ground that the layout did not leave.

The literature calls the missing thing **properness**, and the constant `ROW_SPACING` is a
parameter the correct formulation does not have.

## 1. What a node occupies, and what the router believes

| Part            | World units   | Source                          | In the obstacle set |
| --------------- | ------------- | ------------------------------- | ------------------- |
| Card face       | 192 × 120     | `node-geometry.ts:87`           | **yes**             |
| Label above     | 26            | `node-frame.ts:45` (gap 8 + 18) | no                  |
| Badge row below | 29            | `node-frame.ts:108` (7 + 2×11)  | no                  |
| **Drawn**       | **192 × 175** | `node-frame.ts:253`             |                     |

`edge-anchors.ts:233` builds `cards` from `nodeBounds` — the face. `nodeHitBounds`
(`node-frame.ts:253`) is face + label + badges, and **`pickAt` has always used it**. The
pointer and the router already disagree about how big a node is, by 55 units of height.

That is the drift `edge-geometry.ts` warns about for the curve itself — _"a curve you can
see and a curve you can click have to be the same curve, and two modules each deriving it
would drift by a few world units and never be caught by anything but a mouse."_ Same
drift, one level up, and it was caught by a mouse.

## 2. The measurement

`docs/evidence/testbeds/route-coverage.ts` runs the real `layeredLayout` and
`resolveEdgeAnchors` over the nine-node photo-upload pipeline and totals how many world
units of drawn line fall inside each obstacle class.

```
ROW   channel   band crossed   card cut   cutting
168       -7           686        192   app-object=192
192       17           110        192   app-object=192
216       41           110        192   app-object=192
240       65           110        192   app-object=192
264       89           110        192   app-object=192
```

Three findings, and two of them contradicted what had just been proposed.

**Row spacing is the whole lever, and the knee is 192, not 240.** Band crossing falls 686 →
110 between 168 and 192 and is then flat through 264. The residue is stub length beside the
anchors, which no spacing removes. `ROW_SPACING = 240` had been recommended before this ran.

**Teaching the router about the band changed no route at all.** The graded-cost change was
implemented, the measurement re-run, and the SVG output was byte-identical at 168. Every
crossing that survives is somewhere the search has no other candidate. The tier is a
correct ordering guarantee and it is not the fix.

**`app → object` cuts a card by exactly 192 units — one full card width — at every
spacing.** It runs straight through `sql`. This is §3.

## 3. Stating it

Let `G = (V, E)`, acyclic after cycle removal.

**Layering.** `ℓ : V → ℤ` with `ℓ(v) − ℓ(u) ≥ 1` for every `(u,v) ∈ E`. Longest-path gives
the minimum-height solution; `depthByNode` already does this. An edge is **proper** when
`ℓ(v) − ℓ(u) = 1`.

**Properness.** Subdivide every non-proper edge with dummy vertices, so every edge joins
consecutive layers. Layer `V_k` then holds real nodes **and the edges passing through it**.

**Ordering.** A permutation `π_k` per layer. Crossing minimisation is NP-hard for two
layers; the barycentre sweeps in `orderedColumns` are the standard heuristic.

**Coordinates.** `x(v) = ℓ(v) · columnPitch`, and along the layer:

```
y(π_k[i+1]) − y(π_k[i])  ≥  (h(π_k[i]) + h(π_k[i+1])) / 2  +  δ
```

where `h` is the item's **drawn** extent.

### The bug, in one line

The code uses a constant for every adjacent pair, which is only valid if `h` is uniform. It
is not, in two directions at once:

- `h(real node) = 175`. At 168 the gap is `168 − 175 = −7`: **the constraint is unsatisfied**,
  which is exactly what the testbed measures. That is why no routing cost helps — the
  feasible set is empty and `clearTurns` returns the least-bad infeasible point.
- `h(dummy) = 0`. A dummy is a line, not a card, and needs only `δ`. A uniform constant
  under-allocates to real nodes and over-allocates to dummies simultaneously.

So `ROW_SPACING` is an **output**, per gap. With `δ = 24` (one grid step):

| Adjacent pair     | Separation                     | Resulting gap      |
| ----------------- | ------------------------------ | ------------------ |
| node, node        | `175 + 24 = 199` → 216 on grid | 24                 |
| node, dummy, node | `2 × (87.5 + 24) = 223`        | 24 above and below |

**A layer carrying a through-edge is taller than one that does not — by exactly `δ`.** The
drawing grows precisely where an edge needs to pass and nowhere else.

### Which is why `app → object` cuts a card

`app` is at depth 3, `sql` at 4, `object` at 6. The edge spans three layers and gets no
dummies, so nothing reserves it a row through layer 4, where `sql` sits. Both endpoints
land on the same row, both stubs are horizontal, and the Z degenerates to a straight line.
`clearTurns` searches exactly one free coordinate — where the vertical middle run sits —
and no value of it lifts the horizontal legs off the row the intervening card is on.

`edge-geometry.ts:97` already excludes this by name: _"anything else is the obstacle
problem, which this does not try to solve."_ It is not a routing bug. **It is a missing
layout phase.**

## 4. It has a name, and a linear-time algorithm

**Brandes & Köpf, _Fast and Simple Horizontal Coordinate Assignment_ (GD 2001)** is the
standard coordinate phase. It computes four extremal layouts — down/up × left/right — and
balances them, in time linear in the graph.

The property that matters here is native to it: **the minimum separation may be chosen
independently for each pair of neighbouring vertices.** The recurrence above is not an
extension, it is the algorithm's own contract.

One relabelling to keep straight: KZKT flows left-to-right, so layers are columns and BK's
_horizontal_ coordinate assignment is our _vertical_ one.

## 5. There is a published paper on exactly this problem

**Rüegg, Schulze, Carstens & von Hanxleden, _Size- and Port-Aware Horizontal Node
Coordinate Assignment_ (GD 2015)** extends BK for _"nodes that have considerably different
sizes"_ and _"edges that have fixed attachment points on a node's perimeter (ports)"_,
preserving linear time. Its motivating diagrams are data-flow diagrams with orthogonal
edges and ports — LabVIEW, EHANDBOOK, Ptolemy. **That is this board's diagram class.**

It names the same distinction derived in §3: a global `δ_g` against a local `δ_l`, with its
Fig. 3a the drawing that ignores ports and 3b the one that does not.

Two extensions, both small:

- **Inner shift** (their Alg. 1) — a per-node offset _within_ its block, so an edge between
  two nodes whose ports sit at different offsets is still drawn straight. One pass, and it
  yields each block's width as a by-product.
- **Per-node width in compaction** (their Alg. 2, lines 10 and 13) — compaction uses each
  node's individual width rather than the block's overall width, which lets blocks _"flow
  into each other"_ instead of every node reserving the widest one's extent.

A third is optional and probably wanted here: a threshold that declines the last few units
of compaction when it buys an additional straight edge.

## 6. Two flaws to avoid before implementing BK

**Brandes, Walter & Zink, _Erratum: Fast and Simple Horizontal Coordinate Assignment_
(arXiv 2008.01252, 2020)**, both in the compaction subroutine:

- **Double shifting** (line S). Class offsets are added twice for vertices whose root has
  already been shifted. Well known and fixed many ways; their correction aligns the whole
  block inside `place_block`, so offsets are added exactly once at the end.
- **Shift accumulation** (line A) — _"a serious flaw that has not been documented before"_.
  Shift values are not accumulated along critical paths in the DAG of classes; line (A)
  assumes the current class is not itself shifted. The fix is a second longest-path pass
  over the class DAG, and their Lemma 1 (classes stack diagonally, top-to-bottom,
  right-to-left) is what lets it run without recursion.

They state explicitly that the corrections _"do not clash with extensions that have been
proposed to accommodate, for instance, vertices of varying size, ports, and other
constraints"_ — citing Rüegg. **The two compose.**

## 7. The routing half is a different problem, and one claim made about it was wrong

It was proposed that the channel between two columns reduces to interval-graph colouring,
exact and optimal. **That is true in one regime only.**

It holds immediately after auto-layout, when every edge is proper and crosses exactly one
channel: each edge is a vertical track spanning a `y`-interval, conflicts are interval
overlaps, interval graphs are perfect, and greedy by interval start uses exactly the
maximum density. It **stops holding the moment a node is dragged** — and dragging is core
here, with `resolveEdgeAnchors` on the pointer path. After a drag the general
obstacle-avoidance problem is back.

That one is also well studied. **Wybrow, Marriott & Stuckey, _Orthogonal Connector Routing_
(GD 2009)** — three stages: an orthogonal visibility graph (`O(n²)` nodes, `O(n²)` edges,
built in `O(n²)`), A* over it minimising a monotonic function of length and bends with a
deterministic tie-break, then **nudging** to order and separate connectors sharing a
segment. That third stage is what `Lanes` approximates: greedy first-fit in claim order,
with no notion of density and no bound.

**Marriott, Stuckey & Wybrow, _Seeing Around Corners_ (2014)** is the version an
interactive editor wants: a **1-bend visibility graph** — one node per obstacle corner and
connector endpoint, an edge between two iff they connect with a single bend — giving `O(n)`
nodes rather than `O(n²)`, and optimal routes `O(n)` long rather than `O(n²)`. About ten
times faster on a large diagram.

## 8. What this changes about the plan

**Two problems, and they were being treated as one.**

**Layout** — batch, on a button press, and well specified. Proper layering with dummy
vertices is BK's _precondition_, not an optimisation. Everything else follows from it: `δ`
becomes per-pair, `ROW_SPACING` and `COLUMN_SPACING` stop existing as inputs, Rüegg's inner
shift handles the port anchors this board already draws, and the four extremal layouts give
the symmetry. Linear time, two published errata to avoid, one paper that is this exact
diagram class.

**Routing** — interactive, on the pointer path, and much larger. Defer it. After a layout
with proper dummies most edges are short and proper; the current heuristic may be adequate
everywhere except where a user has dragged something. That is a measurement to take before
building a visibility graph, not an assumption to act on.

**What comes out.** `LANE_PITCH`/`Lanes` becomes nudging's job and would be replaced rather
than deleted. The band tier measured as changing nothing and is kept only as an ordering
guarantee. The lexicographic scoring is worth keeping regardless of everything above: the
weighted sum that shipped with lane assignment has a latent bug, since at a quarter weight
300 units along another edge scores worse than 60 units through a card, so the router would
cut a card to keep its line to itself.

The three patches described in the opening shipped as `92601dd` (lane assignment) and
`47116c8` (lexicographic scoring, with the band tier).

**Built 2026-09-05, same day.** §8's layout half is done and §8's routing half is not.
`layeredLayout` subdivides every edge spanning more than one column, orders the bends
against the nodes beside them, and spaces each column from its items' own drawn extents —
`ROW_SPACING` and `COLUMN_SPACING` are gone as inputs, replaced by a `rowGap` and a
`columnGap` between what things actually draw. The bend chain becomes `EdgeRoute.via`,
which had been in the schema since Phase 45, written by the file format, and **read by
nothing**: `resolveEdgeAnchors` walks a staircase through declared waypoints now, so the
field reaches the drawing.

Re-measured on the same design, with the same instrument:

```
GAP   channel   band crossed   card cut   cutting
0          0           768          0
12        12             0          0
24        24           110          0
48        48           110          0
96        96           110          0
```

**Card cut is zero at every gap.** `app → object` no longer crosses `sql`; it drops into
the row its bends reserved and passes 51 world units clear. The 110 units of band crossing
that survive are the stub residue §2 identified, which no spacing removes and properness
does not touch.

**Then Brandes-Köpf, the same day**, with both erratum fixes and all four extremal passes.
A chain of bends is aligned into one block and a block gets one coordinate, so a long edge
is drawn as a line rather than stepping once per column — which took the band crossing from
110 to **55**, because the staircase legs were what remained of it.

```
GAP   channel   band crossed   card cut
0          0           247          0
24        24            55          0
96        96            55          0
```

The interactive router is untouched, deliberately — §8's argument was that a good layout
shrinks the routing problem, and 55 units of stub is what is left of it on this design.

**It also moved out of the package.** `layeredLayout` lived in `packages/kzkt/` because the
two importers called it — and the importers turn out to be reachable only from
`src/components/designs/import-form.tsx`, an app component, never from the CLI. The package
placement bought nothing and cost the thing that matters here: a position is sized from what
a card DRAWS, so the package had to be handed `192 × 175` as a default it had no business
knowing, restating `node-frame.ts`'s numbers a second time. It reads them directly now, and
the importers emit no `layout` at all — `/import` lays the design out on arrival, which is
the only place an import is ever opened.

## 9. What would make this wrong

- ~~**If dragging turns out to dominate.**~~ **Measured, and it fires** — see §10.
- **If `δ = 24` is wrong.** Every derived spacing in §3 is `h + δ`, and `δ` is a look rather
  than a fact. It is set to one grid step because `LANE_PITCH` and `GRID_STEP` are both 24;
  no measurement says two lines 24 units apart read as two lines.
- **If the badge band should not be reserved unconditionally.** `nodeHitBounds` reserves it
  whether or not a badge draws, which is what stops routes jumping when the traffic slider
  makes a finding appear. The cost is height on a board with no findings at all.
- **The property test is the only thing holding compaction up.** `tests/board/brandes-koepf.test.ts`
  asserts the separation constraint over a hundred generated layerings, and that is what
  caught the erratum's undocumented shift-accumulation flaw when it was mutated out — no
  hand-written fixture did. A compaction bug in a shape those hundred do not reach would
  ship silently.
- **The measurement is one design.** Nine nodes, ten edges, one topology. Every number in §2
  and §8 is from `docs/evidence/testbeds/route-coverage.ts` over that design and nothing else.
- **Rüegg's inner shift is not built, and may be wanted later.** It offsets a node within
  its block so an edge between two differently-sized nodes with FIXED ports is still
  straight. This board has no fixed ports at layout time — an anchor is chosen by
  `resolveEdgeAnchors` from where the other node ended up — so there is nothing to correct
  for today. The day a component declares where an edge attaches, there is.

## 10. Measured after the fact: the hazard in §9 fires

`docs/evidence/testbeds/route-fragility.ts`, run once the layout work was in. Two parts, and
they say opposite things.

**Hand-authored boards route almost clean.** Every shipped starter, as its author placed it:

| Starter             | nodes | edges | card cut, as authored       | after auto-layout |
| ------------------- | ----- | ----- | --------------------------- | ----------------- |
| `checkout.fan-out`  | 8     | 8     | **192** (`orders → ledger`) | 0                 |
| `feed.read-path`    | 7     | 7     | 0                           | 0                 |
| `ingest.write-path` | 7     | 6     | 0                           | 0                 |
| `region.split`      | 5     | 4     | 0                           | 0                 |
| `timeline.fan-out`  | 6     | 5     | 0                           | 0                 |

One in five, and it is the same signature as §3: 192 units, one full card width, an edge
whose endpoints share a row. Auto-layout fixes it. On this evidence the router is fine and
the button is the whole answer.

**It is not, because a clean board does not stay clean.** From the auto-laid
`checkout.fan-out`, every node moved on its own by one step in eight directions, discarding
the moves that leave two cards overlapping — those are the user making a mess, not the
router failing:

```
drag one node  96 units:  12 of 28 cut a card  (worst 335 units)
drag one node 240 units:   0 of 16 cut a card
```

~~**Forty-three percent of small drags from a perfect layout draw a line through a card.**~~
**That number was an artefact of this measurement and is withdrawn.** "No cards overlapping"
is not a strict enough filter. A stub is `ORTHOGONAL_STUB` long and starts ON a card's edge,
so two cards less than two stubs apart leave every route between them partly inside one of
them — and no search helps, because the stub length is fixed and the anchor is where it is.
Half the trials were that, counted as routing failures.

Filtered properly — every card still two stubs clear of every other:

```
drag one node  96 units:  0 of 16 cut a card
drag one node 240 units:  0 of 16 cut a card
(32 of 64 moves left two cards under two stubs apart, excluded)
```

**Zero, before the repair and after it.** The interactive router is not indicated by any
evidence here.

### The repair, and what it was actually worth

The cheap candidate was built and measured against a control. It is smaller than "a
five-point route": the fix is **the same Z turned onto the other axis**, which `zigZag`
already draws. A Z leaves its middle run free and its two LEGS pinned on the anchors' own
lines; turning it the other way makes the legs short runs out of each stub and frees the long
one. Listed second among the candidates, so a tie still goes to the shape a reader expects.

|        | `checkout.fan-out` as authored | drags (filtered) |
| ------ | ------------------------------ | ---------------- |
| before | **192** cut                    | 0 of 32          |
| after  | **0**                          | 0 of 32          |

**It buys exactly one thing, and that thing is real**: the one starter in the shipped corpus
that drew a line through a card no longer does. It buys nothing on drags, because there was
nothing there to buy.

A test had pinned the limitation it removes — _"cannot route around a card directly between
two aligned nodes"_ — with the reasoning written out. It survives inverted rather than
deleted, because what it pins is the same fact either way.

### And one live bug, found by reading the failures instead of the totals

`EdgeRoute.via`'s own docstring states a policy: _"the policy is to drop an edge's waypoints
when either of its nodes moves — translating them proportionally sounds kinder and produces a
route nobody chose."_ **Nothing implemented it**, which cost nothing while nothing wrote a
`via` — and §8 made the layout write them. A dragged node kept a corridor reserved for where
it used to be. `nodeDragCommands` drops them now, only for edges an endpoint of which moved,
and only where there is something to drop.

### Found by looking at the drawing: an edge underneath another

288 world units of the async `App Server -> Message Queue` sat exactly under the sync
`CDN -> Object Store`, both at y = 254.75, with the solid one drawn later and covering it.
The only visible evidence was the dashes reappearing at either end. `Lanes` exists to stop
precisely this.

**The cause is not the scoring, it is the order.** An edge carrying declared waypoints does
not consult the lanes at all — its shape was decided by a layout that reserved it a corridor.
Walking the document in order let a FREE edge take that corridor before the pinned one had
claimed it, and the pinned edge then drew straight through, because by then it was not
choosing anything. Claiming in constraint order — what cannot move first, then what can —
costs one partition and removes every coincident run on this design.

**The tier order was wrong as well, and changed nothing measurable.** It was `card, band,
lane`; it is `card, lane, band` now. The argument is about what a reader LOSES rather than how
untidy it looks: a line through a card misreads the topology, two edges drawn as one line is
the same harm one step quieter, and a line across a label band costs nothing because the line
and the label are both still legible. It was reordered while chasing the overlap above, did
not fix it, and is kept on the argument rather than on a measurement.

### A vertical pair only when the cards sit above one another

The async edge entered its target from the TOP while the identically-placed edge one column
along entered from the left. `facing` chose by whichever direction reached furthest, on the
centres, and `app -> queue` was the one edge in the design whose centre delta was taller than
it was wide — because the band offset made it so.

**That is a choice depending on a distance rather than on a relationship.** The band offset is
measured from the tallest column on either side, so an unrelated column gaining a node could
flip an edge onto a different pair of sides. Cards overlapping in `x` is what "above one
another" means, and a card is a fixed size, so `|dx| < NODE_FOOTPRINT.width` is the whole test.

|                      | pipeline band | corpus, auto-laid      |
| -------------------- | ------------- | ---------------------- |
| dominant axis        | 55            | two starters at 55     |
| cards overlap in `x` | **0**         | **every starter at 0** |

**The 55 units written off twice as irreducible stub length were this.**

It is not free. A blocker sitting in the whole gap between two near neighbours — 336 apart,
so a 96-unit gap against a 192-wide card — was routable with a vertical pair and is not with a
horizontal one. A same-axis pair's free coordinate is bounded by its own two cards: a
candidate outside the gap doubles back over an endpoint's card, which scores worse than the
blocker it was avoiding, so the search cannot leave the gap. **Widening the fan was tried and
measured as changing nothing**, for that reason.

The case is now a test that states the limit, the way the aligned-nodes one did before it
became a capability. What would lift it is letting the edge take a different SIDE, which is
the escalation below.

### Slots that ask where they are going

Anchors were spread evenly along a side, `(i + 1) / (n + 1)`. An edge running the width of
the board therefore arrived at whatever fraction its index won, and its last act was a step
sideways to reach it — on a long straight run, the only bend in the drawing.

Each slot now asks for the point BETWEEN its two nodes and the answers are separated only as
far as they must be, which is the same one-dimensional problem the layout solves down a
column. The midpoint rather than the far end matters: two ends each asking for the other's
coordinate can only agree when the nodes already sit on one line, where asking for the point
between them agrees whenever a straight line is possible at all. Bends across the pipeline
went 16 to 14, with `app -> sql` and `cdn -> object` straightening.

A side may carry several edges — that is what ports are for — so this is about where each sits
when they share, not about avoiding sharing.

### A route that doubled back

Three edges arriving on one side are nested a lane apart, so the third's stub stands 72 units
off the card where the layout's corridor exit was placed for 24. The drawn line went out to
the corridor exit, back to the stub, and then in — right, left, in, which reads as broken
rather than as a long way round.

A route is written by the layout, which knows where the two cards are and not how far off
them a particular edge stands. Waypoints lying PAST the stub they head for are now trimmed
rather than clamped: one that far along has nothing left to say, and moving it would put a
bend where the layout never asked for one. No edge on the pipeline doubles back.

**What is left at that node is not a defect.** Three edges converge on the Object Store and
its left side is 120 units tall; at most one of them can align with the corridor its chain was
given, because Brandes-Köpf aligns a target with its MEDIAN predecessor and there is only one
median. The other two step once at the end. That is the drawing being honest about three
things arriving at one place.

### A mixed pair on a diagonal, built and reverted

An edge leaving its source's bottom and entering its target's side draws with one bend where a
matched pair needs two, and the first of those two is a stub hugging the card it just left. It
is the better shape, it is what a reader expects, and it was built.

**It costs band crossing, structurally.** A mixed pair's long leg travels along the target's
own row, which in a columnar layout is the row other cards sit on, so it clips their labels and
badge rows:

|               | `checkout.fan-out` authored | auto-laid, four starters |
| ------------- | --------------------------- | ------------------------ |
| matched pairs | 0                           | 0                        |
| mixed pairs   | **336**                     | 96 / 96 / 29 / 29        |

Attributing it took four bisects, and the first three were wrong: reverting the slot placement
made it WORSE (552), reverting the aim made it worse, and excluding the endpoints' own bands
changed nothing. Only removing the diagonal branch entirely restored zero — and the earlier
"revert" of it had flipped which end took which axis rather than removing it, which is why it
looked innocent.

The cost is not a tuning failure: the search has freedom in a mixed pair and still finds
nothing, because the row IS occupied. Lifting it needs the band to be only as wide as it is
drawn, and that is the stability this file gave up on purpose — reserving per finding would
move every route the moment the traffic slider made a badge appear.

### The excluded half, measured rather than assumed

Half the trials were dropped for leaving two cards under two stubs apart. Calling those "no
room, so shorten the stub" was a guess, and it is wrong. With the loose filter — only
genuinely overlapping cards excluded — and `ORTHOGONAL_STUB` varied:

| stub         | trials cutting | units cut |
| ------------ | -------------- | --------- |
| 24 (shipped) | 12 of 28       | 2024      |
| 12           | 12 of 28       | 1520      |
| 6            | 12 of 28       | 1268      |
| 2            | 12 of 28       | 1097      |

**The stub is about half the magnitude and none of the incidence.** A twelfth of the shipped
length still cuts the same twelve trials, so the residual is not a stub poking into a
neighbour — it is other edges' corridors having nowhere clear to run once the cards close up.
An adaptive stub would make the same drawing wrong by less, which is not worth a change to
geometry two modules share.

### What to do: nothing, and the trigger to watch

Every failure that survives measurement is a board with the room squeezed out of it. On a
board with room — the corpus as authored, and anything the layout button has touched —
routing is clean, before this repair and after.

Two escalations stay sized and unbuilt:

- **A joint search over both coordinates.** Today each family varies ONE number; a genuine
  five-point route varies where the legs turn as well, at `k²` candidates. It is the next
  cheap thing and it is the one to measure first.
- **An orthogonal visibility graph with A\*** — Wybrow et al., or the 1-bend variant. The
  right answer for a genuinely dense board and much the largest piece here.

**Neither is indicated by anything measured.** The trigger to watch for is a design that is
dense _because the system is_, rather than because somebody dragged two cards together: every
failure above is self-inflicted and self-correcting, since the move that caused it is one
undo or one press of the layout button away. A corpus design that cannot be laid out with
room — or a user board that arrives that way — is what would change the answer, and none
exists today.
