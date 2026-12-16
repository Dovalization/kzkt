# Node placement, audited — five ways a card gets a position, and one funnel they mostly share

_Audited 2026-09-07. Evidence, not a decision._

The node half of `scope-edge-placement.md`, asked for on the same grounds.
`docs/evidence/testbeds/node-stability.ts` reproduces every number.

**The good news first, because it changes how the rest reads.** There is one funnel —
`moveTo` snaps every position change, so an unquantised coordinate is not expressible by a
gesture — and one placement list, `placedNodes`, which both the painter and the picker
walk, so they cannot disagree about where a card is or which of two is in front. Those two
decisions remove most of the failure modes this kind of code usually has, and nothing below
is a consequence of a card not knowing where it is.

**What is left is three couplings and one gap.** A multi-selection silently changes shape
when it moves; an arrange snaps its own output AFTER routing for the unsnapped one; the
click region of a card is 55 units taller than the card, which the app's own grow gesture
places cards close enough to share; and nothing in the corpus exercises any of it, for the
same reason the edge audit found — the fixtures are not built the way boards are built.

## 1. Where a position comes from

| Source                           | Position it writes                                        | Snapped by                                  |
| -------------------------------- | --------------------------------------------------------- | ------------------------------------------- |
| Palette drop                     | the pointer, on the grid                                  | the gesture, before it reaches `place-node` |
| Port click (grow)                | `landingSpot` — a fixed reach on the side clicked         | `moveTo` at insertion                       |
| Splice onto an edge              | the drop point                                            | the gesture                                 |
| Drag, and keyboard nudge         | last position + delta                                     | `moveTo`, per node                          |
| Arrange                          | `layeredLayout` columns                                   | `movesTo`, AFTER the routes were computed   |
| Import, or any node with no hint | `fallbackPosition(index)` — `index × 240`, all at `y = 0` | never; it is not stored                     |

Two of those are worth stating as rules because they are load-bearing and easy to lose.
**`moveTo` merges rather than replaces**, so a position change cannot silently drop the
`layer` beside it. And **`placedNodes` sorts by layer, stably**, which is the single place
"which of these two stacked cards is in front" is decided — for the painter and the picker
at once.

## 2. A selection changes shape when it moves

`nodeDragCommands` snaps each node's own destination independently. Two cards at different
phases of the grid therefore converge on the same phase, and the gap between them changes
by up to half a step in one drag — silently, and with no way back except undo.

| step | gap before | the two cards move | gap after |
| ---- | ---------- | ------------------ | --------- |
| 12   | 6          | +12 and +18        | 12        |
| 24   | 12         | +24 and +36        | 24        |
| 48   | 24         | +48 and +72        | 48        |
| 96   | 48         | +96 and +144       | 96        |

At the coarsest step that is half a card width of relative movement, from a gesture that
said "move these two together". It is a straightforward violation of the first principle in
`docs/reference/PLACEMENT.md` — the board changed something the reader did not change — and it is the
kind that is hard to attribute, because the card that jumped is one the reader was holding.

**Reachable today without doing anything unusual.** Authored starter positions are all on
12 and 24, and four of eight are off 48 and 96 (§4 table below): choosing a coarser snap
step is all it takes to put a board's cards on mixed phases, and the next multi-drag then
re-spaces them. An imported design has no positions at all until `/import` lays it out, and
an arranged one is snapped by `movesTo` — so mixed phases arrive by ordinary use rather than
by corruption.

The repair is small and the shape is not in question: snap the DELTA once for the gesture,
then apply the same delta to every node, rather than snapping each destination. That keeps
a selection rigid and keeps a single node landing exactly where it lands today.

## 3. An arrange snaps after it has routed

`arrangeCommands` dispatches both halves of an arrange: the moves, through `movesTo`, which
snaps — and the `routes` beside them, which `layeredLayout` computed from the UNSNAPPED
positions. The corridors it reserved are measured against cards that then move.

| starter          | step | cards moved off the layout's position | worst shift | card cut: as laid → snapped |
| ---------------- | ---- | ------------------------------------- | ----------- | --------------------------- |
| checkout.fan-out | 24   | 8 of 8                                | 11          | 0 → 0                       |
| checkout.fan-out | 96   | 8 of 8                                | 35          | **0 → 168**                 |
| feed.read-path   | 96   | 7 of 7                                | 63          | 0 → 0                       |
| region.split     | 96   | 5 of 5                                | 48          | 0 → 0                       |
| timeline.fan-out | 96   | 6 of 6                                | 49          | 0 → 0                       |

At the default step the damage is invisible — eleven units, and no new card cutting on any
starter. At the coarsest it is 63 units of displacement, and on `checkout.fan-out` it turns
a layout with zero card crossing into one with 168. **Arrange is the one button whose whole
promise is "this will look right", and at step 96 it demonstrably does not deliver what it
computed.**

Two honest caveats. Nobody may be using step 96 — it is a ladder rung, not a default. And
the routes are `via` waypoints, which a subsequent node move discards anyway. Neither
changes the shape of the defect: the layout is asked for an answer and then the answer is
altered before it is applied.

**Fixed at `a88f44d`.** The layout takes the snap step and lands on it — separations
rounded up, Brandes–Köpf's half-steps rounded onto it, the arrange's translation snapped
once as a delta. Re-run: 0 of N cards off the ladder, worst shift 0, card cut 0 → 0, at 24
and 96 on every starter.

## 4. The click region is 55 units taller than the card

`pickAt` tests `nodeHitBounds`, which is the card plus the name above it (26) and the badge
row below it (29) — 175 against a 120-tall card. Everything in that band is the node, which
is right: clicking a card's name should select the card.

The consequence is that **two cards less than 55 units apart vertically share a band of
click region**, and inside it `pickAt` resolves by draw order — the later node in
`placedNodes` — rather than by which card the pointer is nearer.

The corpus never shows it: every starter's closest pair sits 79 units apart, and zero pairs
overlap either in faces or in click regions. **The app's own grow gesture does.**
`landingSpot`'s `REACH.down` is `NODE_FOOTPRINT.height + 24` — 144 between centres, a 24-unit
face gap, and therefore **31 units of shared click region**. A board built by clicking port
dots downward has an ambiguous band between every vertically adjacent pair, and the winner
is a document-order fact the reader cannot see.

**The cause is one line, and its own docstring says it should not be there.** `REACH` claims
to be "the gaps `layeredLayout` arranges with, so a node placed this way lands where an
arrange would have put it". Across, it is: both are `width + 96`, 288. Down, it is not —
grow uses the CARD height where the layout uses the DRAWN extent, so grow says 144 where
`layeredLayout` says `drawnNodeHeight() + 24` = 199. The layout leaves 24 units between
drawn extents; grow overlaps them by 31. Reconciling the two removes this section's defect
and makes the docstring true.

**It does NOT remove §5's refusals, and this sentence said it did.** Corrected 2026-09-07,
after `landingSpot` was re-implemented four ways and measured against the auto-laid starters:
at reach 199 the refusals are unchanged on four starters and WORSE on `ingest.write-path`,
11 of 28 to 13. Testing the drawn extent instead of the card changes nothing at all — the two
are identical on every starter at that reach. The refusals are genuine collisions on a
column-laid board, which is `grow-node.ts`'s own stated intent, and the only repair for them
is the one that file explicitly rejects: hunting for a free spot near the direction that was
named. That is a behaviour change, not a decision-free repair.

Worth being precise about the severity: the ambiguity is over WHICH node, not over node
versus board, and the two candidates are adjacent, so the wrong answer is a neighbour rather
than nothing. It is a papercut rather than a trap. But it is exactly the kind that reads as
"the board did something odd".

## 5. Growing refuses about half the directions it is asked for

`landingSpot` returns nothing when the spot one card-and-a-bit away is occupied, and the
palette then asks where instead of putting the node there. That is the house precedent for
what the board does about overlap — **refuse and ask, never push a neighbour aside** — and
it is the right instinct. It was made the rule for every gesture on 2026-09-07:
`docs/reference/PLACEMENT.md` N4 forbids an overlapping DROP, keeps the card in hand when one is
refused, and says why. This section is what that rule costs today, before the reach is
narrowed to the card.

Measured on the auto-laid starters, it fires a lot:

| starter           | directions | blocked  |
| ----------------- | ---------- | -------- |
| checkout.fan-out  | 32         | 16 (50%) |
| feed.read-path    | 28         | 12 (43%) |
| ingest.write-path | 28         | 11 (39%) |
| region.split      | 20         | 9 (45%)  |
| timeline.fan-out  | 24         | 11 (46%) |

Two things are folded into that number and only one of them is intended. The test is
against every card's FOOTPRINT, which is correct. But `REACH` clears a whole footprint on
both axes — 288 across, 144 down — so a direction counts as blocked when the spot is taken
by a card that is nowhere near the side clicked, including a diagonal neighbour. On a
column-laid board that is most of the vertical directions.

The reader sees this as a click that sometimes places a node and sometimes opens a palette
asking where, with no visible difference between the two cases beforehand. `grow-node.ts`
argues that a blocked direction falling through to "ask" is better than a dot that does
nothing, which is right — but a third option was never considered: say so on the dot, or
offer the next free spot along the same direction rather than the first one.

## 6. `fallbackPosition` is index-based, and the index moves

A node with no layout hint is placed at `index × 240, y = 0` — the index in `design.nodes`.
Adding a node ahead of an unpositioned one shifts it, which its own docstring names and
accepts as rare.

It is rare in the app and it is NOT rare on arrival: both importers deliberately write no
`layout` at all, on the good argument that a position is a fact about a board and a manifest
does not know one. `/import` lays the design out immediately, so the fallback is a frame or
two. What it means is that the fallback is load-bearing for exactly the flow where the most
nodes have no position — and that flow puts every one of them in a single row at `y = 0`,
240 apart, cards 192 wide. A 40-service import is a 9,600-unit strip before the layout runs.

Nothing is broken here. It is worth knowing that the safety net is doing more work than the
comment suggests.

## 7. The clearance a board actually has

`docs/reference/PLACEMENT.md` N4 asks for a minimum distance between nodes, on the drawn extent. This
is what the board produces today — as authored, as `layeredLayout` computes it, and as it
LANDS once `movesTo` has snapped it.

| starter           | authored | as laid | snapped 24 | snapped 48 | snapped 96 |
| ----------------- | -------- | ------- | ---------- | ---------- | ---------- |
| checkout.fan-out  | 65       | **24**  | 17         | 17         | 17         |
| feed.read-path    | **−7**   | **24**  | 17         | 17         | 17         |
| ingest.write-path | **−7**   | **24**  | 17         | 65         | 17         |
| region.split      | 96       | **24**  | 17         | 17         | 96         |
| timeline.fan-out  | 65       | **24**  | 17         | 17         | 17         |

Three things, and each decides something.

**The layout's answer is exactly one grid step, on every starter.** `ROW_GAP` is 24 and
`nodeSize` is the drawn extent, so an arranged board comes out at exactly the clearance a
minimum-distance rule would ask for. The rule does not need a number invented for it.

**Snapping takes it back, at every step on the ladder** — and `PLACEMENT.md` set the margin
at 12 on the strength of exactly this, so what follows is why the layout still wants fixing
rather than why the rule cannot be met. The row pitch is
`drawnNodeHeight() + ROW_GAP` = 199, which is not a multiple of any snap step — so `movesTo`
pulls it to 192 and the clearance to 17. The board's own arrange therefore produces a board
that fails the rule its gestures would enforce, and it does so identically at 24, 48 and 96.
This is §3 again with a sharper consequence: it is not only that the corridors were computed
for other positions, it is that the positions themselves stop being the ones the layout
guaranteed. **The repair is the same one — snap inside the layout, before it commits to a
pitch — and the margin is what turns it from a tidy-up into a prerequisite.**

**Built, `a88f44d`.** The laid clearance is 41 at steps 24 and 48 and 89 at 96 rather than
the 24 in the table — the pitch rounds UP to the step, so `223` becomes 240 or 288 — and it
survives the snap, which is now the identity. The table's `laid` column reads 41 today.

**Two shipped starters are authored overlapping**, by 7 units of drawn extent. That is the
`ROW_SPACING 168` measurement from the row-spacing study, still in the corpus: rows overlap
before any edge is drawn. It is also the case that proves a placement rule cannot be
retroactive — those designs have to open and draw exactly as they are, which is what
`PLACEMENT.md` N4c says, and an arrange is what cleans them up.

## 8. The measurements, in one place

`pnpm exec tsx docs/evidence/testbeds/node-stability.ts`.

| Measurement      | Result                                                                                |
| ---------------- | ------------------------------------------------------------------------------------- |
| 1. Click regions | 0 overlapping pairs in the corpus; the grow gesture makes a 31-unit shared band       |
| 2. Multi-drag    | an off-phase card gains half a step of relative movement per drag                     |
| 3. On the ladder | every authored position is on 12 and 24; 4 of 8 are off 48 and 96                     |
| 4. Arrange       | 11 units of shift at step 24, 63 at step 96; 0 → 168 units of card cut on one starter |
| 5. Overlap       | none in the corpus, authored or auto-laid; closest faces 79 apart                     |
| 6. Grow          | 39–50% of port-click directions refuse and fall through to the palette                |

## 9. Ranked, with a recommendation each

1. **A selection changes shape when it moves** (§2). Recommendation: snap the delta once
   per gesture rather than each destination. Small, local, no decision needed.
2. ~~**Arrange snaps after routing, and after choosing a pitch**~~ (§3, §7). Done at
   `a88f44d`, as recommended: the snap is inside the layout, before it computes corridors, so
   the answer it returns is the answer that gets applied and the clearance survives.
3. **The shared click band** (§4). Recommendation: prefer the nearer CENTRE over draw order
   when two hit regions both contain the pointer, or shrink the band to the face plus the
   label and let the badge row belong to the card below it. Either is a small change in
   `pickAt`; the first is more predictable and the second is more honest about what a card
   occupies.
4. **Growing refuses too eagerly** (§5). Recommendation: test the spot rather than the reach
   — a direction is blocked when the CARD would overlap something, not when a full
   footprint's clearance is occupied — and consider stepping outward to the next free spot
   along the same direction before giving up.
5. **`fallbackPosition` on import** (§6). Recommendation: leave it. The flow that would hurt
   already lays out on arrival, and a smarter fallback is a layout engine in the safety net.

## 10. What this did not measure

- **Nothing here is about the arrange's taste**, only about whether what it computes is what
  gets applied. Whether `layeredLayout` produces a good picture is `scope-layered-layout.md`.
- **Groups were audited only where they touch placement.** Dragging a group's region feeds
  the same multi-node gesture, so §2 applies to it and is not separately measured; the
  region itself is derived from members and stores nothing, which is the right shape.
- **No user boards.** The corpus has no overlapping cards at all and no mixed grid phases,
  which is exactly why §2 and §4 measure as harmless there and would not on a board somebody
  built.
