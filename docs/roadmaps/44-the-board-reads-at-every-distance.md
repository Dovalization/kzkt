# Phase 44 — the board reads at every distance, and a chip that did not earn its place

_Scoped and built 2026-08-28/29. Closed 2026-08-30._

**The number records when it was scoped, not where it sits in the arc.** 41, 42 and 43 are
taken by the git-native arc (`docs/evidence/git-native.md`), and this work outranks Phase 40 by
`docs/evidence/design-doc.md` §2's own tie-breaker — Discover beats Defend — so a `.5` inserted after 40
would read backwards. 44 is the next free integer and means nothing more than that.

## What this phase was for

`docs/evidence/design-doc.md` §"The funnel is visual, and the gate is the moat" named three consequences
as _"none of them captured yet"_. This phase closes all three, and the most useful thing it
produced is that **one of them turned out to be wrong about its own premise.**

## 1. The starters became systems

Every registry scenario was close to a chain, and a chain does not photograph as a system.
Four scenarios now carry real topological width — `checkout.fan-out` at eight nodes,
`feed.read-path` at seven with its first starter, `ingest.write-path` widened and
re-measured, and `collab.live-room` added deliberately starterless so
`docs/roadmaps/04.5-the-submission-gate.md` §3c survives rather than being reversed.

Component coverage went from 4 of 14 to 12 of 14. Every figure was measured rather than
chosen, in the discipline `docs/roadmaps/04.5-the-submission-gate.md` set: _"Every number here was measured, not
chosen."_

**The column step widened from 240 to 288**, giving a 96-unit gap between 192-wide cards
rather than 48. The row step did NOT widen, and that is worth recording because it was tried
and reverted: widening both axes dropped `feed.read-path`'s default framing from **1.14 to
0.96**, a sixteen percent shrink on everything at rest, in exchange for nothing. A chip is
offset perpendicular to its edge but its text always runs horizontally, so **x is the axis
that gives an annotation room on both horizontal and vertical edges.** The vertical half
bought only the smaller framing.

## 2. Detail arrives with distance

`src/board/detail-tier.ts` splits the board into `shape`, `reading` and `detail` at zoom 0.7
and 1.8. The thresholds are derived rather than chosen: the projection is square-on with the
focal length cancelling, so one world unit is exactly `zoom` pixels, and 11 units of body
type is 7.7px at 0.7 — the floor at which a figure is a figure rather than a smudge. `detail`
starts where a 192-unit card is 346px.

At `shape` a card keeps its outline colour, its type icon, its meter and **its name**, and
drops every figure, badge, stepper, divider and edge mark. The name was the one contested
call: the first build dropped it, on the argument that `shape` is about form. It came back
because identity is the reason to zoom out at all — a board of anonymous cards can be counted
and traced but not read.

**Picking follows for free**, gated inside `boardShowing`, which already meant "what the
board is drawing". Nothing invisible stays clickable, and no hit test needed to learn that a
tier exists.

**`ZOOM_RANGE` tightened from `{ 0.25, 4 }` to `{ 0.3, 2.5 }`.** Both ends are legibility
bounds and the floor is load-bearing beyond that: `fitCamera` clamps what it computes, so the
minimum zoom is also **the widest design that can ever be framed** — about 4200 world units
on a 1400px canvas at 0.3. That is why it is not simply set to where `shape` becomes readable.

## 3. The README opens on the canvas

Reordered to canvas → files → gate, with a recording of the traffic sweep at the top. The
two landed together, as `docs/evidence/design-doc.md` said they should.

## The finding that outranks all three: `fanout` and `share` are not one field

An artifact drafted during this phase claimed they were one coefficient wearing two names, on
the evidence that `edgeContribution` multiplies them together. **That is true of load and
false of latency, and the second half is the half that decides whether a fact can be
collapsed.**

`edgeReach` reads `share` and deliberately not `fanout`, and says why in the source:

> reach is the probability a request takes this path, and a request that fans out to 150
> calls still took the path once.

Reach then gates the latency walk at `reach > 1 − q` (`solver/graph.ts`) — a path fewer than
1% of requests take cannot hold the 99th percentile, so the walk drops it. Measured, on one
design solved twice with the same 0.005 coefficient in each field:

| written as      | load downstream | reach             | system p99   |
| --------------- | --------------- | ----------------- | ------------ |
| `share: 0.005`  | 5 rps           | 0.005 — gated out | **49.09 ms** |
| `fanout: 0.005` | 5 rps           | 1.0 — counted     | **94.11 ms** |

Same load, nearly double the p99. The two fields name different systems: **branching** — one
request in two hundred comes down here at all — against **batching**, where every request
comes down here and a hundred of them coalesce into one call. Collapsing them would make
batching inexpressible.

The corpus was right too. `ingest.write-path` declares `fanout: 0.01` on its rollups edge and
its comment already calls it batching; the draft read that as a misuse and it was the correct
spelling. **No format change follows. The two fields stay.**

## The chip: built, evaluated, and not shipped

The first bullet of `docs/evidence/design-doc.md` §2 asked for the board to draw the document rather than
only its status, and named the test: _"A reader who cannot see the fan-out cannot see why the
design fails."_ A chip was built to satisfy it — a pill on each edge naming its declared
fields, terse at `reading` and stacked at `detail`, with placement that avoided node bounds
by scoring candidates on overlap area.

**It is not being shipped, and the evidence against it is worth keeping.**

**It is rare.** Across four starters plus the repo's own design, 29 edges declare `fanout`
and 25 of them are `1`. A board feature that says nothing on 86% of edges.

**The rule says it better.** `fanout.into-loaded-dependency` reads _"One request, several
calls, into something loaded — this edge multiplies each inbound request into several
downstream calls, and what it calls is running out of room"_, and its `explain` names the
levers: batching, caching one, denormalising so the second read is unnecessary. A `×3` chip
states the number; the rule states the meaning and the repair.

**The effect is already drawn.** The downstream node shows its rate and its meter; the edge
panel shows the edge's own rate against its source's. The multiplication is visible
arithmetically before any coefficient is named.

**And step 1 had already fixed it.** `checkout-fanout.yaml` carries a comment written while
widening the starters:

> The fan-out is TOPOLOGICAL as well as numeric, and that is the point rather than
> decoration. `EdgeMarkKind` is `"finding" | "async"`, so a `fanout: 3` on an edge draws
> nothing: a reader looking at the board cannot see the thing the title is named after. Three
> branches out of `orders` can be seen.

**Widening the starters was the fix.** The chip was a second fix for a complaint the first
step had already answered, built without rereading it.

### What the failure taught, which is the part worth keeping

**Anything worth seeing on an edge already raises a rule.** A missing timeout, a fan-out into
something loaded, a retry storm — each of them fires, and a fired rule already draws a mark
and carries prose. Board-resident copies of the document's own values duplicate a surface
that explains them better.

**Seven surfaces is the real defect.** By the end of the build one edge had a finding disc,
an async disc, a chip, a hover panel, a disc tooltip, an inspector panel and an Issues row.
That is accretion rather than design, and clicking any mark already opens the inspector,
which is the only surface that can change anything.

### The thing that should be drawn instead

**`Edge.label` already exists** — `design.ts`, `z.string().optional()`, authored, sparse, in
the format today. It is read in exactly one place, as the inspector heading's fallback to
`"Edge"`. Drawn nowhere. Editable nowhere.

`NodeInstance.label` was added and wired to the board in this phase; `Edge.label` is the
symmetric half, already in the schema and never finished. `fetch line items` tells a reader
more than `×3` ever will, and it appears only on edges somebody cared enough to name — which
is the density control a derived annotation cannot have.

## Both importers emitted no layout

Found by live-testing the OpenTelemetry importer against a hand-built trace of eleven
services and 320 spans. It parsed correctly and derived fan-out from real call counts — and
laid every node in one row, because neither importer wrote a `layout` at all and
`board/layout.ts`'s `fallbackPosition` put them at `index × 240`.

That function calls itself _"a safety net rather than a layout engine"_, acceptable _"for a
case that should stay rare, and visible enough to notice if it stops being rare."_ It stopped
being rare: every imported design was a row, unreadable above `shape`.

`packages/kzkt/src/design/auto-layout.ts` gives both importers a layered placement — column
by longest path from a source, rows centred per column. The safety net is unchanged; what
changed is that an importer no longer relies on it.

## Arranging, on demand and on a selection

`src/board/arrange.ts` plus an inspector panel that appears when more than one node is
selected: six alignments, two distributions, and arrange-by-flow, which runs the same layered
placement over the selection only and translates it back onto the centre it started from.

**Every button is a `batch` of `move`s**, so tidying eleven nodes is one undo, one history
entry and one diff. That is invariant 8 doing its job rather than a choice made here — both
commands already existed, so an arrange needed no new one.

Two details pinned by tests because both are invisible until they are wrong. Align-right
aligns right **edges**, not positions — with equal-width cards the wrong version is identical
to align-left. And distribute leaves equal **gaps**, not equal centres, which agree today
because every card is 192×120 and diverge the moment they do not.

## Open, and deliberately

~~**Edge routing, and the sidecar it needs.**~~ — **answered by Phase 45
(`docs/roadmaps/45-an-edge-you-can-aim.md`): a new top-level `routes`, keyed by edge id, outside the canonical
form, with invariant 5 holding.** The format question posed here was the real one — `layout` is
keyed by node id, and putting edge ids in it assumes one namespace — and the answer was the
third option: its own field.

One prediction here did NOT survive, and it is the more interesting half. This said a user who
can route an edge "routes around the crowding themselves, which deletes the problem rather than
solving it". They do not, and should not have to: Phase 45 found by dragging that a card dropped
onto an already-good route gets crossed, and no side pin fixes that because neither side is
wrong. The gap was mechanical, so the router avoids cards and the user is not handed a job with
no judgement in it.

The original text is kept above rather than rewritten, because a phase record that quietly
loses a wrong prediction is worth less than one that keeps it.

**Whether a rule's verdict may share an object with the document's own values.** Asked during
this phase and left open, because it stopped being the blocker once the chip was dropped. The
precedent exists and is worth recording: `node-badges.ts` already puts `finding.title` in slot
0 of the same row as solver-derived status and faults, and orders it **by stability** —
_"everything after it comes and goes with the traffic slider… at slot 0 it holds still."_ So
the board's answer today is yes, they may share, most-stable first.

## What was still to do, and is done

_Written while the chip was in the tree; every line of it landed before the phase closed._

The chip was removed — `board/edge-chip.ts`, `render/edge-chips.ts`, their placement geometry
and the `edgeChip` hit arm are all gone — and `edge-status-tooltip.tsx` was folded into the
merged edge panel, so a disc and a line raise one panel rather than two.

The merged panel itself stays: it took the flow tracks and the declaration into one surface,
fixed a ring that showed green on an edge with two findings, and put the panel on the side
the cards are not. Its declaration section is the honest home for what the chip was trying to
say.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 44 — the board reads at every distance, and a chip that did not earn its place

Three consequences had been sitting in `docs/evidence/design-doc.md` §2 marked "none of them captured
yet". This phase closed all three, and the most useful thing it produced was discovering
that one of them was wrong about its own premise.

#### The starters became systems, and the framing got worse

Widening the registry scenarios was the easy one — it is a file. Four scenarios, real
branching, coverage from 4 of 14 components to 12. Then the column step went from 240 to
288 so annotations had somewhere to live, and the row step went with it, and feed's default
framing dropped from 1.14 to 0.96.

Sixteen percent smaller at rest, for nothing. A chip is offset perpendicular to its edge but
its text always runs horizontally, so **x is the axis that buys room on both horizontal and
vertical edges**. The vertical half bought only the shrink. Reverted, framing restored,
which is the kind of thing you only notice by looking at it.

#### Detail arrives with distance

Three tiers at zoom 0.7 and 1.8, derived rather than chosen: the projection is square-on
with the focal length cancelling, so one world unit is exactly `zoom` pixels and 11 units of
type is 7.7px at 0.7. Below that a card keeps its colour, its icon, its meter and its name,
and drops everything that has to be read.

The name was contested. The first build dropped it and the board became twelve anonymous
boxes — countable, traceable, unreadable. Identity is the reason to zoom out.

Picking came free by gating `boardShowing`, which already meant "what the board is drawing".
That is the second time this phase that a thing was cheap because someone had named a seam
properly.

#### `fanout` and `share` are not one field

I wrote, in an artifact, that they were one coefficient wearing two names — the solver
multiplies them together, `share: 0.2` and `fanout: 0.2` produce identical load, so the
split is by intent rather than mechanism. The user read it and said: make them one.

Then I checked. `edgeReach` reads `share` and deliberately not `fanout`, and the source says
why: _"reach is the probability a request takes this path, and a request that fans out to
150 calls still took the path once."_ Reach gates the latency walk at `reach > 1 − q`.

One design, solved twice, same 0.005 in each field: **5 rps downstream either way, p99 of
49.09ms as a share against 94.11ms as a fan-out.** Branching against batching — two
different systems. Collapsing them makes batching inexpressible, and `ingest.write-path`'s
`fanout: 0.01` was the correct spelling all along, not the misuse I had called it.

A format change decided on my evidence, reversed by measuring the thing I had not measured.

#### The chip, and why it is not shipping

The first bullet asked the board to draw the document rather than only its status, and named
the test: a reader who cannot see the fan-out cannot see why the design fails. So I built the
chip — a pill per edge naming its declared fields, tier-aware, with placement that scored
candidate positions on overlap area to stay clear of cards.

It works. It is not shipping.

Twenty-nine edges in the corpus declare `fanout`; twenty-five are `1`. The rule already says
it better — _"One request, several calls, into something loaded"_, plus which lever is
cheaper. The effect is already drawn: the downstream meter, the edge's own rate. And
`checkout-fanout.yaml` carries a comment I wrote earlier the same day while widening the
starters:

> The fan-out is TOPOLOGICAL as well as numeric… Three branches out of `orders` can be seen.

**Step 1 was the fix.** I spent the afternoon building a second one without rereading the
first. The corpus told me and I did not look.

What the failure left behind is the useful part: **anything worth seeing on an edge already
raises a rule.** And by the end, one edge had seven surfaces — two discs, a chip, a hover
panel, a disc tooltip, an inspector panel, an Issues row — which is accretion, not design.

`Edge.label` turns out to already exist in the schema, authored and sparse, read in exactly
one place and drawn nowhere. `fetch line items` says more than `×3` ever will, and only
appears where somebody cared enough to name it.

#### The importers were laying everything in one row

Found by feeding the OTel importer a hand-built trace: eleven services, 320 spans. It parsed,
it derived fan-out from real call counts, and it drew a straight line of twelve nodes —
because neither importer wrote a `layout`, so `fallbackPosition` put them at `index × 240`.

That function describes itself as _"a safety net rather than a layout engine"_, fine _"for a
case that should stay rare, and visible enough to notice if it stops being rare."_ It had
stopped being rare and nobody had noticed, because nobody had imported anything in a while.
Both importers got a layered placement; the safety net is untouched.

#### Arranging

Align, distribute and arrange-by-flow on a multi-selection — which the inspector previously
answered by picking the first selected node and describing that one. Every button is a
`batch` of `move`s, so eleven nodes tidy in one undo. Both commands already existed;
invariant 8 meant an arrange needed no new mechanism at all.

Align-right aligns right **edges**, not positions. With equal-width cards the wrong version
is pixel-identical to align-left, which is exactly the sort of bug that ships.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 44 — the board reads at every distance, and a chip that did not earn its place

**Built 2026-08-28/29. Closed 2026-08-30.** Full breakdown in `docs/roadmaps/44-the-board-reads-at-every-distance.md`. Closes all three
consequences `docs/evidence/design-doc.md` §2 had marked _"none of them captured yet"_ — and the first of
them by disproving its own premise.

**Three tiers, derived rather than chosen.** `shape` / `reading` / `detail` at zoom 0.7 and
1.8, from the fact that the square-on projection makes one world unit exactly `zoom` pixels,
so 11 units of body type is 7.7px at 0.7. `ZOOM_RANGE` tightened to `{ 0.3, 2.5 }`, where the
floor is load-bearing twice over: `fitCamera` clamps, so the minimum zoom is also **the widest
design that can ever be framed**.

**The starters became systems** — four scenarios with real branching, coverage from 4 of 14
components to 12, every figure re-measured. The column step went 240 → 288; the row step was
widened too, dropped feed's framing from 1.14 to 0.96 for nothing, and was reverted. A chip
runs its text horizontally however its edge is angled, so **x is the axis that buys room on
both**.

**`fanout` and `share` stay two fields, and the measurement is the record.** An artifact
claimed they were one coefficient in two names, the user decided to merge them on that
evidence, and the evidence was wrong: `edgeReach` reads `share` and deliberately not `fanout`,
and reach gates the latency walk. One design solved twice with 0.005 in each field gives the
same 5 rps downstream and a p99 of **49.09ms against 94.11ms**. Branching against batching.
No format change.

**The chip was built and is not shipping**, which is the most useful thing this phase
produced. 25 of the corpus's 29 `fanout` declarations are `1`; the rule already states the
fact with its repair attached; the effect is already drawn; and widening the starters had
already fixed the complaint, as a comment written the same morning said out loud. The rule
that replaces the bullet: **anything worth seeing on an edge already raises a rule.**

**Both importers emitted no `layout`**, so every imported design was a single row — found by
live-testing OTel against eleven services and 320 spans. `design/auto-layout.ts` gives both a
layered placement; `fallbackPosition` stays exactly the safety net it describes itself as.

**Arranging on a multi-selection** — six alignments, two distributions, arrange-by-flow — each
a `batch` of `move`s, so eleven nodes tidy in one undo. Invariant 8 meant no new command.

**Left open, deliberately.** Edge routing needs a sidecar the format does not have: `layout`
is keyed by node id, and waypoints need either edge ids in the same record — which assumes one
id namespace — or a new field. `docs/reference/FORMAT.md` is public API. And whether a rule's verdict may
share an object with the document's own values stopped being a blocker once the chip was
dropped; the precedent, for whenever it is asked again, is that `node-badges.ts` already does
it and orders **by stability**.
