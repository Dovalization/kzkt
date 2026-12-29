# The visual language

**Canonical for how KZKT looks and how its frame behaves.** It defers to the ADRs for what the
product is and why, and to `GLOSSARY.md` for the name of each domain term. Where this file and an
ADR do not agree, this file is correct about pixels and the ADR is correct about strategy.

---

## 1. Art direction — dark spatial vector, square-on camera

Dark canvas, grid background, flat group panels, a frame that collapses to a contextual bar.
Not isometric, not pixel art. Vector goes dense, prints, embeds in a doc and scales past
eighty nodes, which is what a team tool needs; isometric caps usable density around thirty
and reads as playful.

**The camera is square-on. Pan and zoom, never rotate or tilt.** The board plane is z = 0
viewed along the axis perpendicular to it, so scale is uniform and the grid does not
converge. `Camera` is `{ focusX, focusY, zoom }` — pitch and yaw are gone rather than
pinned, because a field nobody can change is state that misleads.

> **This reverses `docs/evidence/design-doc.md` §6, which now says that its camera decision is dead.** That section is dated
> 30 Jul and read "DECIDED: pitched, not flat top-down", with three consequences described
> as "all now live": a grid converging to a vanishing point, tilted group planes as literal
> elevated floors, and zoom as a dolly at constant focal length. The pitched camera went on
> 2026-08-03 — ADR-002 — and none of the three survives.
> The section was not updated at first, so the one document a newcomer would open for the visual
> direction described a camera the code had not had for a month. Corrected here; that
> section now points at this file and marks its camera decision as dead.

Two consequences worth knowing before proposing board work, both from the camera decision (ADR-002):

- **Extruded faces are not expressible.** From directly above there is no side to see.
- **Depth carries no information.** Every ground point shares one depth, so overlap resolves
  by draw order. The grid fades on distance from the camera focus, and its minor lines by
  screen spacing — reach for one of those before inventing a third cue keyed on depth.

**What the flat camera cost, and how it is paid back.** The strongest argument for a pitched
camera was that a system BEHAVING wants to be watched, and vector diagrams want to be read.
That argument still stands, so the motion is bought back deliberately — see §4.

---

## 2. The surfaces

| Surface          | What it is                 | Rule                                               |
| ---------------- | -------------------------- | -------------------------------------------------- |
| The board        | Pixi, world space          | Draws a resolved `BoardViewState` and nothing else |
| The frame        | React, shadcn `base-nova`  | Inspector, panels, issues, header                  |
| The bottom panel | Tabs over the board's foot | Overlays the canvas; never takes its height        |
| The inspector    | Right, over the board      | Overlays the canvas; never takes its width         |

**No HTML over the canvas**, with one exception and a test it has to pass. A per-node HTML
overlay was built and removed: anything anchored to a world position re-renders on every
camera change, so panning re-rendered N React subtrees per `pointermove` while the board was
redrawing a dirty set. A hover panel naming a Pixi-drawn mark qualifies because it breaks
none of the three things that killed the overlay — one element rather than N, anchored to a
SCREEN point captured on hover, and alive only while hovering, which is never while the
camera moves. `canvas/hover-panel.tsx` is the shape; the test is the rule.

A hover panel has no arrow. It opens a few units from the mark that raised it, and the mark is the only
thing near it, so an arrow would point at nothing new.

The panel takes its place from the box of the mark, not from the pointer. With an anchor at the
pointer, one disc entered from the left and from the right puts its panel in two places.

**The cursor changes over a control and nowhere else.** A slide handle shows the axis it moves
on. An end of an edge shows a grab, and a port dot shows a crosshair. A card keeps the default
cursor. A cursor that changes over each card says something about all of them.

**The narrowest supported width is 1,024 px.** The product owner set it on 2026-12-10. At that
width the header keeps its controls on screen, and the design title stays centred on the bar. A
title that is too long ends in an ellipsis before the controls. The browser tab and the hover
text show it in full. `src/stories/canvas/PageWidths.stories.tsx` checks the header at 1,024 px.

**Under 1,024 px, a notice says KZKT is made for a wider screen.** It is a toast with no timeout,
so it does not block the board and it stays until the visitor closes it. After that it stays closed
in this browser. That is a `localStorage` preference, not Design data. Under 768 px every toast
starts lower, under the button that opens the inspector, so that it covers no control.

Under 768 px the inspector is a sheet. A selection does not open the sheet, so a button on
the board opens it. Each part is one component that you can remove alone: `NarrowScreenNotice`
and `InspectorSheetButton`. `src/stories/canvas/PageWidths.stories.tsx` checks them at 800 px and
390 px.

**The traffic bar gives up words as it narrows, and stays on one row** _(decided 2026-12-13)_.
The bar is a container, and its own width decides. Below 1,096 px it drops "Slowest" and the
request name. Below 905 px it drops the p50. Below 818 px it drops the word "errors" and keeps
the red share. Below 777 px the gap between the pieces goes from 16 px to 8 px.

**In a retry storm, the bar says that the errors are those of the storm** _(decided 2026-12-28)_.
It gives "≈100% errors in a retry storm". The note gives the share before the storm starts. These
words take 99 px, so "Slowest" goes below 1,195 px and the p50 below 1,004 px. Below 917 px the bar
drops "in a retry storm" too. The words stay at 1,024 px, the narrowest supported width.

Each figure has a place of a fixed width, so a run of the traffic moves nothing. A request name
longer than 16 characters is cut with a mark. The note on the readings keeps the whole name and
the share of the requests that are answered, so no figure loses its meaning. A screen reader still reads
each word that the bar gives up. Each width is the narrowest
one-row width of the bar in the state before it, plus 4 px. The corpus scenarios at ×16 and
checkout at ×6 gave the measurements.

The controls of a sweep sit in the traffic strip, left of the slider: Play, which is Stop while a
run goes, and Loop. The slider is the progress of the run. A run stops when the strip closes.

**The traffic strip is a panel over the top of the board** _(decided 2026-12-19)_. The chip in the
traffic bar opens it. It holds the controls of a sweep, the factor with the rate under it, the slider, the base rate, the request classes, the entry point
and Details. It is as wide as the board's cell. It has one row when the strip is 90 rem wide or
more, and two rows when it is narrower. The strip decides this from its own width, not from the
window. It reports its height as `--traffic-strip-height`. The inspector and the scenario panel
start under it, so the strip never covers them. At 1024 px the open inspector keeps 422 px of
height. The strip does not move with the camera and is not anchored to a world point, so it
passes the test in `CLAUDE.md` for HTML over the canvas. Escape closes it when the focus is in
the strip or on the chip.

The left of the status bar is the place of the document, and its right is the version. The readings of the solver
stay in the traffic bar.

**Both panels overlay rather than resize.** A width or height change resizes the Pixi
surface and redraws every node, and until the surface catches up the grid stops where the
old edge was. A panel that never takes the space cannot leave a hole in it.

**The board holds still when the Issues list changes the panel height.** The list grows and
shrinks with the issues, and the traffic slider moves the issues. The board refits only
when the user opens, closes or collapses the panel, or picks another tab. A refit under a drag zooms the board while the hand is on it.

**The inspector scrolls, and a fade shows when more lies below.** The inspector keeps its
scrollbar, which is the drag handle for a mouse with a classic scrollbar. A fade of 24 px in the
panel's own colour covers the foot of its scroll region. The fade clears over the last 24 px of
scrolling. A browser without scroll timelines shows no fade.

### The node face — direction, decided 2026-09-03

Ten layouts were drawn on the board's own ground at true proportion, every one showing the
same saturated app server so that only the layout varied. The direction that came out is
**portrait, with the kind icon cresting the top edge**.

**The card is 192 × 192** _(built 2026-09-09; 120 → 144 → 192, and the middle step was
taken and reversed within a day)_. A card is CENTRED on its coordinate, so what has to land
on a grid line is the HALF. 60 is divided only by the finest rung of the ladder; 72 by two
of them; 168 was tried so the card could hold the name the crest displaced and gave 84,
which is the finest rung only — the same state 120 was in and the reason it was left. 96 IS
a rung, so at 192 both halves land at every snap step the board offers.

**What made 192 affordable is that the crest is SUNK rather than hung.** The drawn extent
gains the crest's RISE, not its diameter — so a 58-unit disc dipping 42 into the card adds
16, where the same disc dipping 24 added 34. The 192 card with a buried crest measures 237
against the 168 card with an exposed one at 231: the alignment cost six units of board
rather than the 24 it looked like it would, and no starter needed re-spacing for it.

It also fixed the drawing. A disc mostly outside the card reads as a balloon tied to it;
mostly inside, with the tip breaking the edge, it reads as part of the card — which is what
"cresting" means.

**The 24 the card gained at Phase 48 went to the NAME**, which moved inside the card when
the crest took the band above it. See the title strip below.

Four of the five starters were re-laid at 264 between rows, against a node that draws 237 tall,
which leaves 27. The fifth, `region-split`, has its two rows at 288, which leaves 51. They were at 240 for the 199-tall node before the face landed, and every
one of them fell to 9 — under the margin — the moment the card grew. `auto-layout` reserves
`getExtentSize()` and re-spaced itself; the authored YAML is hand-written and did not, and
`tests/board/clearance.test.ts` now pins the shipped corpus against the rule so the next extent
change cannot do that silently.

The footer of 2026-12-13 made the extent 232 tall, so the space between rows is now 32, and 56
for `region-split`.

**What the face carries.**

| Part              | Says                                    | Costs a figure slot |
| ----------------- | --------------------------------------- | ------------------- |
| Crest             | what kind of thing this is              | no                  |
| Title strip       | which one it is                         | no                  |
| Meter             | load against capacity, as a fill        | no                  |
| Status            | shares the row of the figure that IS it | no                  |
| Badges            | in a footer below the card              | no                  |
| Three figure rows | the mechanism                           | yes                 |

**Each component has its own mark.** The registry's `icon` field names a lucide icon. The
crest, the palette row and the Issues panel show that icon. A component whose `icon` names no
mark gets the mark of its archetype. `tests/shared/component-icons.test.ts` makes sure that no two
components in the corpus have the same mark.

The reading beside the meter gives the rate that the node works on against the rate that it can take
at today's mix of reads and writes. The first divided by the second is the utilisation, which is the
fill. A store that charges its writes shows less than its replicas times their rate. A rate limit
refuses requests before the node works on them, so a limited node shows what the limit lets in, as
"800 / 15k rps". Its row "Refused" says what the limit refuses.

**The title strip is where identity lives, and the label line above the card is gone**
_(2026-09-09)_. It held the type mark and the name; the crest took that band, so the name
moved inside the card and the type icon was deleted outright — the crest says what kind of
thing this is, and two type marks on one node is the restatement the error rows came out of
the body to avoid. The name is CENTRED under the crest, because a centred disc over a
left-aligned name reads as two things that failed to line up, and it carries six units of
air above and below inside the band: a strip whose text touches its own edges reads as a bar
with a word wedged in it.

The translucent plate behind the name went with the move. Its whole reason was that the name
was "the one piece of a node drawn OUTSIDE its card, on bare board", and there is no bare
board behind it now.

**A name has a width budget again**, which is what moving the label outside the card had
bought and this gives back. That is the price of the crest, stated rather than discovered.

The budget is `LABEL_WIDTH`, 168 units. It is the card's width less its inset on both sides. A name
that fits is one line. A longer name breaks at a space into two lines of the same 13 pixel type.

The title strip does not grow. Two lines of 14 units fill the 30 units under the crest. A single
word that is longer than a line gets a middle cut with an ellipsis. `Materialised timelines` is
the longest name that the registry and the starters ship, and it breaks into two lines.

`ROWS = 4` with row zero reserved for replicas, which `node-labels.ts` calls a fixed-slot
guarantee because `buildStepperLayout` pins its plates there. **That row stays**, now that the
crest has room of its own — three figures and the count, which is what the card already
shows and what every archetype actually declares.

**The count stays in row zero** _(decided 2026-09-07, after being moved and then unmoved the
same day)_. It went to the label line because the crest needed the body row it occupied; the
taller card gives the crest its own 24, so the move stopped being forced, and a move that
buys nothing is a move not to make. Row zero works, is tested, and gives `buildStepperLayout` the
fixed slot that keeps the plates hit-testable without a solve — and the row it would free is
one no archetype has a figure for.

What follows is the reasoning for the label line, and it is now the record of an argument
that CANNOT be reached for again: the label line is gone, and with it the slot the count
would have taken. A card that ever needs a fourth figure has to find it somewhere else.
Kept because it is the seventh placement the count has had, and because knowing why a door
closed is worth more than not knowing it was there.

**The count on the LABEL LINE, in the slot the type icon vacates.** This is a swap rather than an addition — `[icon] [name]` becomes
`[×6] [name]` — and it is the seventh placement the count has had. `buildStepperLayout` records
the six that failed, and the crest is what changes the verdict on the closest one: leading
the label line was called "correct, but it made the line three things long", and with the
icon on the card's edge the line is two things. It keeps every property the label line was
moved outside the card to buy — the pill sits at the card's own left edge, so there is no
third x and no ragged silhouette (which is what killed the left-margin pill), and nothing
sits to the right of the name, so a name still has no width budget and the ellipsising
machinery stays deleted.

The pill keeps its rounded shape, because that is what says this one value is editable when
every other is plain text, and the `−`/`+` plates stay hover-revealed as they are today.

**Status shares a row rather than taking one, where it has a row to share** _(built
2026-09-09)_. `saturated · 143%` is the status and the reason on one line — the status takes
the LABEL of the figure that is it, so a loud node says what it is in words and costs no
figure at all. `STATUS_ROWS` in `node-figures.ts` is the table, and it is total over
`NodeStatus` so a seventh status has to say which row it takes before it compiles.

It matters because the other two status channels are colour — the card's outline and the badge
disc. The meter's fill is neutral: its length says how full (`node-card.ts`). Hue alone is a three-luminance difference: against a
deuteranope response `healthy` is 157 and `saturated` is 154. The word is what makes the
state readable rather than merely present.

The row's mark and its value colour follow the same decision rather than re-deriving it: the
glyph resolves through `BY_STATUS` instead of `FIGURE_ICON`, so the row and the badge under
the same card cannot show two shapes for one state, and the value wears the status colour.
That colour rule replaced a predicate reading `row.label === "usage"` — the pairing written
a second time, in one place only, which coloured a saturated node's usage and said nothing
about a queueing node's backlog.

Only one of the six statuses has a partner figure: `saturated` pairs with usage. `queueing`
paired with the backlog until Phase 56 step 3. A full pool refuses requests now, so its badge
shows the share refused, as the badge of `shedding` does. The backlog stays in the inspector.
`shedding`, `down`, `idle` and `healthy` have nothing to pair with — and pairing an error rate
with a status would reverse a decision that deliberately moved errors out of the body. **Those
four are left to the badge row** _(decided 2026-09-07)_, which is where `down` and the `errors`
mark already draw, so the face keeps three figures on every card in every state. The cost is that the
card's own words go quiet exactly when the node is in the worst trouble, and the marks below
it are what speak instead.

**The body writes every loud status** _(2026-12-13)_, which removes the cost of 2026-09-07.
`saturated` and `shedding` take the label of the usage row, and the usage stays:
`saturated ≥100% 105%`, `shedding >90% 93%`. The word and the usage both wear the status colour.
The limit beside the word says where the state starts. It is a size down, in the dim level.

A loud status that no figure shows is `failing`, `thread pool full` or `down`. That status takes
the label of the replicas row, as the word alone, in the status colour: `thread pool full ×4`.
The pill still gives the count, and no figure gives way (`buildBodyRows`). The bold label then
says two things: the value that you can change, and the state of the node.

**The engine decides the word that a card writes.** It is the node status, the first value that
applies in one order: `down`, `never settles`, `saturated`, `shedding`, `rate limited`,
`thread pool full`, `failing`, `no traffic`, `healthy` (`node-status.ts` in the package). The
card, the badges, the inspector and `kzkt solve` read the same field, so they cannot disagree.

Every card whose status is not quiet has three marks in one colour: the status word, the
outline and a ring on the crest. A card is quiet when it writes no status word: its status is
`healthy` or `idle`. A quiet card has none of the three. The colour comes from one rule, `getRowStatusColour`, which
`getCardStatusColour` reads off the row that writes the status (`theme.ts`).

The colours are amber for `shedding`, `thread pool full` and `rate limited`, red for `failing`
and `saturated`, and violet for `down`. A selected card keeps the selection colour on its outline.

The ring shows at every zoom tier. At the shape tier the body is hidden, and the ring, the
outline and the badges show the status (`node-card.ts`, `CREST_RING`). At that tier a badge is
a plain disc, with no glyph.

**The footer** _(decided 2026-12-13)_. The badge row is in a footer, a band 24 tall below the
card. A card with no badge shows no footer, and the board draws it at 192, at its position. When
the first badge comes, the outline takes 180 ms to move down over the footer. When the last badge
goes, the footer stays open for 300 ms, then the outline takes 180 ms to close. The hold prevents
flicker on a card near a threshold when the traffic changes (`footer-hold.ts`).

The extent always includes the footer, open or shut. For this reason, routes, layout and
clearance do not move with the traffic. Three things move with the footer: the outline of the
card, its bottom port, and the end of an edge on its bottom side. The badges and the label of
that edge move with the end, because they go at the middle of the line as drawn. The stub of an edge on the
bottom side starts at the foot of the footer. Thus an open footer makes the end shorter, and no
turn moves (`getPlainStub`, `toDrawnAttachment`).

When the footer opens or shuts, the bottom port and the end of the edge move immediately. The
outline eases, and nothing else does. The pointer and the board read one set of open footers, and
the hold is part of that set. Thus the pointer always finds the bottom port where the board draws
it. For a maximum of 180 ms, the outline is not yet at the port (`getOpenFooterDrop`).

The apex of an edge is the middle of the part of its line that the eye sees between the two
cards. The board measures it on the line as drawn, which starts at the footer's foot when the
footer is open. It does not count the line in the rise of a crest or under the replica stack below a card. The
first badge of the edge and its label go there (`getEdgeApexPoint`).

The badge row has no words, and holds discs. A word in the badge row ran into an edge that leaves the
bottom port of the card. The discs in a group are at one fixed pitch and do not touch. Before,
they overlapped, and two badges with the same glyph, a failing status and its errors, read as
one badge "××".

An edge has a row of badges too. The first badge sits at the apex of the edge. Each other badge
sits one pitch further back toward the source, so no badge covers the arrowhead
(`getEdgeBadgeCentre`).

The apex belongs to the first badge and the label. On a selected edge, the handle that slides the segment holding the apex sits one clearance past it, toward the target. The badge row runs the other way, so the handle never covers a badge. The clearance is half a badge plus the handle's hit radius, so the two hit areas do not touch at any zoom (`getSegmentHandles`). A segment too short for both keeps its handle in the middle.

**The figures, by kind.** A figure that resolves to nothing draws no row, which `buildBodyRows`
already does, so an unsharded store shows two figures rather than a dash. The card shows the
count of replicas, then the first three figures of its kind that resolve
(`src/board/node-figures.ts`, `FIGURES`). A component whose replicas nobody sets, such as a client
or an external API, has no count. Its figures start in the first row, and the card keeps its size.

| Kind          | Figures, in order                                        |
| ------------- | -------------------------------------------------------- |
| service       | usage · held · p99 · waiting, or waits on at a full pool |
| proxy         | usage · p99 · waiting                                    |
| cache         | hit rate · usage · p99                                   |
| datastore     | skew, only when sharded and uneven · usage · held · p99  |
| queue, stream | usage · backlog · p99                                    |
| client        | p99 only — no capacity, so no meter                      |

`held` and `p99` of a service never show together: `held` takes the place of `p99` for a
component whose ceiling is slots. A datastore keeps its `p99` beside `held`, because its caller
waits that time. `skew` leads when it shows, because adding replicas does not fix it.

**At a full pool, "waits on" takes the place of "waiting"** _(Phase 56 step 3, 2026-12-07)_. It
names the node at the end of the waited-on call, which holds the most threads. The time is in
the p99 row and in the inspector. A full pool refuses requests while the node it waits on can
read healthy, so the name tells the user where to look. A name longer than 10 characters is cut
in the middle, as a long node name is: "Order…dger". 10 characters fit beside the label, measured
on the board, and the hover panel gives the full name.

**Four category hues for five categories, not fifteen and not seven.** Kind colour only works if it is never
mistaken for health, so the category hues sit at lower chroma than any fault mark and none
of them is green, amber, orange or red. External, networking, compute, storage, messaging. Fifteen
component hues is not a palette; category is what predicts behaviour, which is what a glance
should answer.

**The four hues are palette E** _(decided 2026-12-17)_:

| Category   | Token                          | Value        | OKLCH              |
| ---------- | ------------------------------ | ------------ | ------------------ |
| Compute    | `--canvas-category-compute`    | `#0968a2`    | 0.499, 0.121, 244° |
| Storage    | `--canvas-category-storage`    | `#9b91ba`    | 0.680, 0.061, 296° |
| Messaging  | `--canvas-category-messaging`  | `#4cbea5`    | 0.730, 0.110, 176° |
| Networking | `--canvas-category-networking` | `#747474`    | 0.559, 0, no hue   |
| External   | `--canvas-category-external`   | Networking's | Networking's       |

Networking is a grey with no hue. A grey crest is a kind, and it is not an absence. §3
keeps grey for absence on an edge, and a crest is never absent.

External uses the grey of Networking, and its token reads the token of Networking. The icon
tells the two apart. A cyan crest was built and dropped _(decided 2026-12-19)_: cyan is
reserved for flow lines and the selection, and a fifth hue would lower the margin below 0.90.

**The margin method.** A pair of colours has a score, which is the smallest of three ratios.
The first ratio is the OKLab distance ×100 in normal vision, divided by 15. The other two are
the same distance after a deuteranopia simulation and after a protanopia simulation (Machado
2009), each divided by 8. A score of 1 or more clears each floor.

The margin of a palette is its smallest score. The pairs are the six pairs of category hues, and each category hue against
each status mark. The status marks are down, saturated, shedding, warning and the selection
cyan.

| Palette  | Margin | Weakest pair (normal, deuteranopia, protanopia) |
| -------- | ------ | ----------------------------------------------- |
| Before E | 0.26   | storage and traffic: 7.9, 2.1, 3.9              |
| E        | 0.90   | compute and traffic: 13.5, 13.8, 10.3           |

E does not clear each floor. Two pairs are at 0.90 in normal vision: compute and traffic, and
storage and traffic, each 13.5 against a floor of 15. The shape on the crest is the same for
each category, so the hue is the only mark that separates them.

`--status-idle` is the text colour of the frame, and the margin above does not count it. With
it, E's margin is 0.76: storage and idle are 11.4 apart in normal vision. Each hue is at least
27 from the node fill in normal vision.

**Four category hues, keyed on `ComponentDefinition.category`, which has five values** — which tightened from a
free `z.string()` to an enum on 2026-09-09 and cost no registry edit, because all nineteen
components already declared exactly these four. A typo'd category used to become a component
with no colour and no complaint; it is a load error a contributor sees now. It caught two
invalid test fixtures on its first run, one of them a deliberately-broken component that was
broken in a second, accidental way that masked the defect it exists to test.

**What the crest costs the renderer**, all three named rather than discovered:

- **Picking.** The crest is drawn ink outside `getCardBounds`. A 58-unit mark is the most
  obvious thing on the card to aim at, so it has to be hittable. One rectangle grown upward
  covers it. A crest needs no `Hovered` kind of its own.

  **The top ports follow the outline of the card** _(decided 2026-12-14)_. Where the crest
  bulges above the top edge, a top port sits on the rim of the crest. Elsewhere it sits on the
  edge. The rise is 16 units at the middle of the side and about 3 units at 24 units either side.
  At 48 units it is zero. The dot is the anchor, so an edge that arrives from above ends where
  it meets the card.

  Before, the middle three ports sat on the straight edge under the crest. The dot covered the
  top of the kind icon. Now a resting dot stays 6.5 units clear of the icon at every zoom tier.
  A hovered dot is twice as large and can touch the icon at 24 units from the middle. The
  product owner accepted that brief overlap.

  **The dot wins.** A press on a top dot starts an edge, also where it lies over the crest. This
  holds when the card shows its dots, selected or hovered, at zoom 0.64 and at zoom 1.0. The
  picker checks ports first. A press on the crest away from the dot selects the card. A drag that
  starts there moves the card, selected or not.

  The line of a pull starts at the port on that side nearest the held end. It can start up to 48
  units beside the dot. Only the geometry of `getPointOnSide` and `getPointAtOffset` knows the
  rise. Routing, bends and arrowheads take the anchor as a point. The file stores a side and a
  slot, so no file changes.

  Superseded. On 2026-09-07 the crest won, and the top dots were decorative under it. On
  2026-12-13 the dot won. On 2026-12-14 the dots moved onto the rim.

- **Framing.** `fitToDesign` unions node bounds, so a top-row node would sit closer to the
  viewport edge than it looks. One term in the bounds, not a new mechanism.
- **Row spacing.** `buildLayeredLayout` already reserves the DRAWN extent rather than the card, so
  it re-spaced itself when the extent grew. The AUTHORED starter layouts are hand-written
  numbers and did not — see above.
- **`facing`.** Recorded here and in `scope-board-ux.md` as a real cost, and measured as
  none: the threshold moving 199 → 237 flips **0 of 30 edges** across the corpus. The
  figures the note carried (175 → ~184) predated the 144-tall card. Left on the record
  because the reasoning was right and the conclusion was not — the discontinuity is real,
  and no board in the corpus sits on it.

**What is still open**: whether the figure lookup keys on component id falling back to
archetype rather than on archetype alone — today `storage.sql`, `storage.search`,
`storage.vector` and `storage.nosql` all read the same three, where a search index would
rather lead with staleness and cold storage with restore time. And whether a WORD may be a
figure's value is half answered: at a full pool, the `waits on` row shows the name of a node
(above). A word for a breaker or an autoscaler is still open. Both are lookup changes rather
than engine changes.

### A value with parts gets one field for each part

When a value has parts, the frame gives each part its own control. A user never types a separator that a format needs. The product owner made this binding on 2026-12-11.

A commit message is a subject and a body, and git joins them with a blank line. `commit-form.tsx` shows an `Input` for the subject and a `Textarea` for the body. `buildCommitMessage` in `src/git-provider/commit-message.ts` adds the blank line, and nothing else knows about it. The first version had one box for the whole message. There, the blank line was invisible, and one keystroke deleted it.

The rule applies to each value with an internal format, not only to commit messages. Keep the parts separate while the user edits them. Join them in the one function that needs a single string.

The same rule covers an address and a list. An owner and a repository are two fields, not one `owner/repo` box. A list of names is one entry for each name, not a box of names with commas between them: `owners-field.tsx` takes one owner at a time, and shows each one as its own item. The product owner restated the rule on 2026-12-12.

### A table that is edited in place

Use it for several things of one kind, when each thing has the same three or more fields and
a person edits them in place. The requests of a workload are the first one. For one thing, or
for things with different fields, use labelled fields.

- The column names are 12 px and muted. The lines are `--border`, with a line between the cells.
- A field in a cell has no frame. Its focus ring is inside the cell.
- A row takes `bg-accent/40` under the pointer.
- The bin of a row is always visible, at its right, in a cell of its own.
- When the rows are of two kinds, each kind is a section with its own table: a title, its total
  at the right, and the column names, all on one tint that is lighter than the title bar. A row
  does not change its section.
- One filled button under the table adds a row. Where the kinds differ, it opens a menu that
  says what each kind does.

### Marks that say where a figure came from

A provenance mark sits beside a figure's label. A ruler means measured. A sigma means derived. A dashed circle means assumed. A ruler is an observation and a sigma is a calculation, so the pair must read as a pair. Each mark must stay clear at `size-3.5`, and none may look like an archetype mark. A mark that looked like a component would read as a second node on the field.

Each setting of a node that is a figure has one ⋯ beside its label, also when it has no long help text. A press opens it, because it holds a control. It shows the rest of the help text, and under it the source of the figure: measured, stated or the default. The label keeps the provenance mark and loses the source word. When their figure has a source, these fields have the same ⋯: component, replicas, rate limit, base rate, and an edge's direction and call. The product owner chose this place for every source on 2026-12-17.

**ⓘ: information only, opens on hover, focus or tap. ⋯: holds a choice, opens on a press.** A field with no source keeps a plain ⓘ. A reading that has a cause has no ⓘ. Its name has a dotted line under it, and the name opens the panel in the same way as an ⓘ.

One more mark shows a figure that rests on judgement. It is the wave glyph, for "about equal". The tiers `rule-of-thumb` and `estimate` share it, because a reader asks only whether to trust the number. The tooltip names the tier. The tiers `benchmarked` and `vendor-claim` have no mark. This way a mark always carries information.

### A panel beside the inspector

These rules hold for every panel that opens from the inspector. The list is the type, the status,
Utilisation, p99, Errors, Cost, the rows of Resilience, the help of each field and the owners. The
call and the figures of an edge are in it too. The rules replace the press that held a panel open, which the product owner removed
on 2026-12-24.

- **A hover opens it.** The panel opens when the pointer rests for 300 ms on the name, or on the
  field and its label. A press does not keep the panel open and does not close it.
- **It stays while the pointer is on its way.** The panel stays open while the pointer is on the
  name, on the panel, or on the way between them. It closes 300 ms after the pointer leaves them
  all. While the pointer moves toward an open panel, no other name opens its panel.
- **The controls in it work.** Links, the source choices and "More" work as usual. A press on the
  link of a node closes the panel. A control that has the focus keeps the panel open.
- **The keyboard opens it.** A keyboard focus opens the panel, and Escape closes it. Tab moves on
  from the name. A field that the keyboard focused keeps its panel open while the user types. A
  field that a press focused lets the panel close when the pointer leaves.
- **A name that only explains has no dotted line.** Utilisation, Cost, p99, Errors, the status and
  the type explain only, so their names have no dotted line and no hand cursor. A name that leads
  to a node, an edge or a group keeps its dotted line.
- **One place.** The panel stands 8 px left of the inspector. Its title bar is level with the middle
  of the row that opened it. It moves only to stay on the board, and never covers the upper bar,
  the traffic strip or the bottom panel. `placeBesideTheInspector` in `beside-the-inspector.ts` is
  the rule, and every panel uses it.

### A destructive action has one step

A dialog for an action that cannot be undone has one step. The subject, the warning and the consequences sit above the field. A second step would make the reading auditable, but nothing here is recoverable by an administrator, so the step would buy nothing.

The dialog asks for a typed phrase only when nothing can recover the work. A confirm button under the pointer does not stop a person who acts without reading. A phrase on every action teaches people to type past it. The match is exact. It is not trimmed and it is not case-folded, because "almost typed it" is no evidence that the person read the row.

### A group shows its kind with an outline

The outline says what crossing the edge means. The glyph says which tag. Every group panel has the same neutral fill.

A boundary is what a crossing means in the real system, and there are three. A group with no boundary has a solid outline. Crossing its edge means nothing.

A network boundary has a dashed outline. In the real system, crossing it is a network hop that crosses a security line. A failure domain has a doubled outline, two thin lines. In the real system, its contents fail together.

The board does not model any of these meanings. It prices a hop only through the `networkMs` of an edge, and an edge with no `networkMs` costs nothing. It does not model correlated failure. The outline marks a boundary that the design states.

Each suggested tag names one boundary and one glyph. The tag `trust-zone` is a network boundary with a shield. The tag `external` marks a service that the design calls and does not run, such as a payment provider. It is also a network boundary, with a globe.

The tag `deployment` is a failure domain with a server. The tag `logical` has no boundary and no glyph. A tag that a user types freely draws nothing.

A group with several tags takes the outline of its strongest boundary, in the order network, failure domain, none. It shows one glyph for each tag, in the order trust zone, external, deployment. A group nested in a tagged group takes no kind from it.

The kind is a boundary and not a hue. The hues of the board are spent on status and on category, so a third meaning in colour reads as one of those two. A dashed line is also the convention in threat modelling for a trust boundary.

The board draws these from `groupKindsById`, which `getGroupKindsById` in `src/board/group-kinds.ts` resolves from the tags. The renderer never reads `tags`. The dash length, the glyph size and the clear gap between the two lines are screen pixels. So the outline keeps its shape at every zoom tier. The glyph follows the name, which is drawn at every tier.

To add a tag, add it to `SUGGESTED_GROUP_TAGS`. The compiler then asks for a row in `GROUP_KIND_LOOK`, which names its boundary and its glyph. Put the tag in the precedence list beside it. If the glyph is new, add its drawing to `type-icons.ts`. Add one panel to the story `GroupKinds`.

A new outline appears only with a new kind of boundary. For that, add a row to `GROUP_BOUNDARY_OUTLINE` and to its precedence list. A test checks that the tables, the lists and the tags agree.

### An edge's controls come with selection, with no sub-mode

Click an edge and it offers everything at once: a disc on each end to grab that end, and a
bar across every straight segment to slide it. One gesture, and the same one that shows the
inspector.

**There was a sub-mode here and it is gone.** The route opened on a double-click or Enter and
closed on Escape, with selection buying the two ends and the segments waiting to be asked for —
which is Excalidraw's line editor exactly. draw.io, Lucidchart and Visio all put a handle on
every segment and let selection alone keep them away; Excalidraw is the outlier, and following
the outlier was the mistake. The argument for it was noise, and the argument was better than
the thing it bought: a dozen bars on one line does read as a control panel, but the entry
gesture was undiscoverable, and a user who clicks an edge and sees two discs has no way to
learn that a second click means more. A control nobody finds is worth less than a busy line.

**The noise is accepted rather than solved.** A long route shows a bar per segment once selected.
It is one edge at a time — selecting another deselects the first — and `getSegmentHandles` already
drops the segments with no room for a bar, so the count tracks what there is space to draw.

---

## 3. Colour and type

`globals.css` is the whole palette and **a token that is another token's value is written as
one**: there is one red (`--destructive`, which `--status-saturated` reads), one amber, one
dim grey, one bright canvas cyan. `src/shared/lib/colours.ts` maps a MEANING to a token, and
`TEXT_TONE` / `BACKGROUND_TONE` / `BORDER_TONE` / `RING_TONE` map a token to the class that
paints it — plain `Record<Tone, string>`, so a token added to `Tone` fails to compile until
all four paint it.

**The board's one colour rule: warm means something is wrong, and nothing else does.** Any
amber or red anywhere is worth walking toward, and a working board carries none. Green was
tried for "healthy" and removed — a mark on everything marks nothing, and it spent the one
channel that should mean "look here" on the case that never needs looking at.

The corollary bites on every new mark: **grey is for absence, warm is for fault.** An edge
carrying no traffic is drawn grey and static, not red — it is not a fault the model found,
and painting it warm would be the UI making a claim the solver never made.

**Two faces carry the type.** IBM Plex Sans carries the words that a person wrote. JetBrains Mono
carries all that the system makes: each figure, and all of the board. `src/app/fonts.ts` declares
the two faces and no other face. The product owner chose the two faces on 2026-12-21.

- IBM Plex Sans is nine files in `src/app/typefaces/ibm-plex-sans/`, three for each of the weights
  400, 500 and 600. IBM publishes them, and nobody changed them. The licence of Plex keeps the name
  "Plex" for such files. Thus do not make a subset of one.
- The sans is three families in `--font-sans`, in this order: Latin-1, signs and complete. A page
  preloads the Latin-1 files, 65 KB.
- A browser fetches a file of the other two families only when a page shows a glyph of that file,
  in the weight that the glyph uses. The signs have `→`, `≤`, `≥` and `≈`, about 8 KB for a weight.
  The complete files have all the glyphs, which include Greek and Cyrillic.
- A build needs no network for a face. From 2026-12-21 to 2026-12-22 the sans came from Google
  Fonts at build time, and a build failed when that request failed. The product owner reversed that
  on 2026-12-22.
- JetBrains Mono is a file in `src/app/typefaces/jetbrains-mono/`, and its README says how it was
  made. The latin file that Google serves has no `≤` and no `≥`, and this file has them.
- The mono is set at 110%: its em is 909 units, not 1000, so each glyph is 1.1 times larger. At
  110% its x-height is 0.605 em, which is the x-height of the mono before it. The scale is in the
  file and not in a `size-adjust`, because Storybook cannot load a font call that has a "%" in it.
- The mono keeps its ligatures in all text that it sets, on the board too. The `calt` feature
  changes some pairs of characters, for example `!=`, into one sign. The product owner chose to
  keep them on 2026-12-21.
- Next writes the fallback face of the sans. The fallback face of the mono in `globals.css` uses
  the metrics that Next gives to its Google Fonts family, times 1000 / 909.

---

## 4. Motion

Motion is the compensation for the flat camera, and it is spent on flow rather than on
decoration:

- **Flow dashes along edges**, travelling source → target. Speed is constant; it carried the
  rate once and could not — past a fraction of a period per frame the pattern aliases
  backwards.
- **Edge width is the rate**, on a log ramp. Width has no aliasing cliff, which is why the
  rate lives there and not in speed.
- **The colour of the dashes is how the calls fare.** The line and the arrowhead keep their colour.
  - The dashes are red when 1% or more of the calls on the edge fail. This is the figure that the
    inspector shows as "Errors", after the retries, and the 1% that makes a node "Failing".
  - The dashes are amber when the caller retries and fewer than 1% of the calls fail.
  - One line of dashes has one colour, for all request classes together. The hover panel has one row
    for reads and one for writes, so it shows which of them fails.
  - An asynchronous edge follows the same rule. An edge that carries nothing has no dashes.
  - The colour is never the only sign. The hover panel gives the share in words, and a node that
    loses 1% of its requests has "Failing" and a × on its card. A fallback or an asynchronous call can
    hide the failure from the caller. Then only the hover panel and the inspector say it in words.
- **The node face is the instrument** — meter, status in words, the replicas and up to three
  figures, no click to reveal them.

**Rendering has two modes**: dirty-set and render-on-demand while editing, ticker while
simulating.

---

## 5. References

Four things are worth recording per reference, because the entries that aged well recorded
all four: what it is, the SPECIFIC thing to take, what deliberately not to take, and the
licence position if anything more than direction might be borrowed.

### Blender — modes, and the best keyboard grammar here

**Take: the shortcut grammar, which is the reason to look at Blender at all.** It is not a
long list of bindings, it is a small grammar that composes, and every part of it applies to a
board you point at:

- **Verb key, target by pointer.** `G` grabs whatever is under the cursor. No select, then
  hunt for a menu — the key says the action and the mouse says the subject.
- **Modal, with the viewport live.** The operation starts on the keypress and the scene
  updates as you move. Click confirms, Escape or right-click cancels and puts everything
  back. A reconnect and a segment-slide already work this way here; that is not a coincidence.
- **Constrain mid-gesture.** `X`, `Y`, `Z` during a move lock it to an axis, after it has
  begun. Sliding a segment is already axis-locked by its geometry; a node drag is not, and could
  be.
- **Type the number mid-gesture.** `G`, `2`, `4`, Enter moves exactly 24. On a grid-snapped
  canvas with a `snapStep` this is nearly free and removes the "drag until the readout says
  what I wanted" dance.
- **The same verb everywhere.** `G` means grab in every editor and every mode, so learning
  one context teaches the others.
- **The status bar names the current verbs**, so the modal state is legible rather than
  remembered.

**Not taken: the mode concept itself.** In Blender, the same selection means different things in
Object Mode and Edit Mode, and the header says which mode is active. KZKT had two modes, Layout
and Edit, and removed them on 2026-12-13. A KZKT mode only stopped the drag, so it was a preference
and not a mode (§6).

**Do not take: the assumption that the user will train.** Blender is a tool people spend
months in, and it can afford bindings nobody would guess. KZKT is opened by an engineer who
has a question about a system and wants it answered today, so the rule here is stricter than
Blender's: **every shortcut must also be reachable by pointing at something visible.** The
keyboard is the fast path, never the only path.

**Licence:** GPL. Direction only; no code.

### Blender's node editor — the nearest match to our edge model

Worth its own entry, because it is a node graph edited by direct manipulation and it has
answered several of the questions this board has been asking.

**Already arrived at independently, which is worth knowing:** dragging a link off a socket
and dropping it on empty space opens a search for the node to connect — the link-drag-search.
That is what a loose end dropped on empty board does here. Landing on the same answer from a
different direction is the best evidence available that it is the right one.

**Take: a node dropped onto a link splices into it.** Drag a component over an existing
connection and it is inserted, with the link rewired through it. This board has the gesture
now: `planSpliceNode` (`src/board/interaction/place-node.ts`) turns `A → B` into `A → N → B`
in one undo, and story N3 in §7 holds it. The case is common — putting a cache between
a service and its store is an edit somebody makes constantly.

**Take: cutting links as a gesture.** A knife drag across several links severs them. Deleting
edges one at a time is the current answer and it is worse for exactly the case that matters —
pulling a subsystem out.

**Consider, and note that this board chose otherwise: reroute nodes.** In Blender a bend is an
OBJECT on the link — a reroute node you can select, move and delete like anything else.
`EdgeRoute.via` is a list of coordinates in a sidecar instead. The coordinate model keeps the
semantic graph clean, which is invariant 5 doing its job: delete `routes` and every edge still
draws. The object model would make a bend selectable, deletable and undoable with no new
vocabulary. The trade is real and was not consciously made, so it is recorded here rather than
discovered again.

**Do not take: sockets that refuse.** Blender's are typed and coloured, and an incompatible
link is rejected. Invariant 7 is the opposite and deliberately so — `accepts` RANKS and never
forbids, so a questionable topology gets a rule issue rather than a hard stop. The COLOUR is
takeable; the refusal is not.

**Licence:** GPL. Direction only; no code.

### VS Code — the frame

**Take:** the frame is largely this already, and deliberately. A bottom panel with tabs
(Problems / Output ↔ Issues / History), a status bar carrying the branch and the error and
warning counts, a palette on `Cmd+Shift+P`, which lists components. The Problems panel's grouping by subject
with a severity glyph and a jump to the source is exactly what the issues list does.

**Take next:** the way a panel is a _place_ rather than a mode — you can leave Problems open
while you work — and the peek widget, which shows a thing in context without navigating away.

**Do not take:** the four-panel default. A diagram tool that opens with the board at half
size has buried its own subject.

**Licence:** MIT (code), but nothing is being copied — this is interaction vocabulary.

### SimCity — data views over one map

**Take:** the overlay idea. The same city re-coloured by one variable — pollution, land
value, traffic — is the strongest version of what this board's status colours do informally.
A KZKT equivalent is a view switch: colour the board by utilisation, by p99, by cost, by
error rate, one at a time, with the legend saying which. Also the speed control (pause / 1×
/ 2× / 3×) as a first-class object rather than a hidden setting.

**Do not take:** the advisors. Anthropomorphised critics who interrupt are precisely the
nagging `docs/evidence/design-doc.md` rules out — an issue states a fact and offers a repair, and says
nothing when there is nothing wrong.

**Licence:** commercial. Direction only.

### Factorio — readable flow, and manual override of a router

**Take:** throughput legible from the drawing itself. Belts show their contents and their
backpressure, so a bottleneck is visible before any number is read — the same instinct as
the flow dashes and width-by-rate here. The alt-mode overlay, which stamps every machine
with what it makes, is the "show me the numbers" toggle done well. Blueprints are the
reusable sub-design, which is what groups could grow into.

**Take specifically:** belt and rail laying, where a drag proposes a route automatically and
the player can override any segment of it. That is exactly the auto-route-plus-hand-tuning
model the edges landed on, arrived at independently.

**Do not take:** the reliance on out-of-game knowledge. Factorio's ratios live on a wiki;
KZKT's have to be on the card.

**Licence:** commercial. Direction only.

### Upload Labs — a node graph of a running system

_(Steam app 3606890.)_ A sci-fi management sim about building and optimising a computer's
system: the player connects nodes output-to-input to control resource flow and data
pipelines, where the nodes are window-like panels standing for components and processes.

**Take:** it is the closest reference here to what KZKT already is — the same
output-to-input graph over the same subject, running rather than static. Two things worth
watching specifically. Its nodes are WINDOWS rather than icons, carrying their own readouts
on the face, which is the bet the node card already makes here and the opposite of the
icon-plus-label diagram convention. And its whole loop is optimisation under a flow
constraint, which is the loop this tool is for.

**Do not take:** the incremental-game framing. Numbers that go up because time passed are the
opposite of a model whose numbers only move when the design or the load does — and a systems
tool that felt like an idle game would undercut the one claim it makes.

**Licence:** commercial. Direction only.

---

## 6. Modes — Layout and Edit

Removed 2026-12-13: the board has one mode. The text of the two modes is in
[`scope-board-modes.md`](../evidence/scope-board-modes.md). The rule for the controls of an edge
moved to the end of §2.

---

## 7. Placement — what the board should do when you place things

This section was the document `docs/reference/PLACEMENT.md`. It moved here on 2026-12-13, and its
text did not change. The story ids (N1 to N9, E1 to E17 and L1 to L10) and the section numbers
did not change. In this section, §N means Placement §N.

_Written 2026-09-07, before the repairs in `docs/evidence/scope-edge-placement.md`._

**Scope: layout only.** Where a card sits, which face a line leaves by, where it bends,
what moves when you move something. Nothing here is about the simulation — not a number,
not a status, not an issue. A story that needs the solver to be right is in the wrong
file.

**The user these are written for** runs the system they are drawing. They arrive with a
picture already in their head and are trying to get it onto the board; they are not
exploring, and they are not being taught. The board's job is to hold the picture with as
little argument as possible.

Stories are numbered so a commit can name one. Where today's board does not do what a
story says, §9 says so — the stories are the intent, not a description.

### Placement §1. The five principles the stories share

- **P1 — The board changes what I changed.** After an edit, anything that moved that I did
  not touch is a thing I have to explain to myself. One or two is a puzzle. Every time is
  a board I stop trusting.
- **P2 — The board chooses once, and then it is a promise.** If I put an end somewhere on
  purpose, it stays there until I move it. If I did not, the board chooses for me — and
  then holds that choice, rather than re-deciding it every time something near it moves.

  _(Rewritten 2026-09-08, and the old wording is the interesting half: "an absence is not
  a promise… the board must go on choosing as the layout changes, rather than freezing the
  first guess." Measured, going on choosing is what makes a board change what you did not
  change — 16 side flips on a hand-built board against zero when every end is fixed. That
  is P1's complaint exactly, so the tension below is now settled in P1's favour.
  `docs/evidence/scope-board-ux.md` §4.)_

- **P3 — Nothing invisible decides behaviour.** If two edges respond differently to the
  same edit, I can see which is which without clicking either.
- **P4 — Every automatic choice can be overridden, and every override can be undone**, both
  in one gesture, both findable without being told.
- **P5 — Continuous in, continuous out.** Moving a card a little changes the drawing a
  little. A gesture that crosses no boundary I can see should not produce a jump I cannot
  miss.

P1 and P2 were in tension on purpose, and the tension WAS the subject: P2 said a thing I
fixed must not move, P1 said the board must not surprise me, and they were reconciled by
making the fixed side VISIBLE (P3) — an end that stays put is only a surprise while I
cannot tell it is held.

**The tension is mostly gone, because the second clause of P2 was the half causing it.** A
board that re-chose its sides surprised P1 every time a neighbour moved; a board that
chooses once surprises nobody, and there is no longer a mixture of two kinds of edge
behaving oppositely for P3 to have to disambiguate. What P3 still has to answer is
narrower and it is about the PATH, not the sides: a bend somebody placed is kept where a
generated corridor is not, and only one of those is a promise. The edge panel's `route`
row says which, and the end handles say which sides were chosen deliberately.

### Placement §2. Placing a node

**N1. As someone building a board, I drop a component where I want it, and it stays
where I dropped it.**

- It lands on the grid, at the position under the pointer, without being nudged into a
  slot the board preferred.
- No other card moves.
- Undo removes it and nothing else.

**N2. I grow the next node straight out of the one I am on, without fixing twice.**

- Pulling from a port and letting go on empty board asks what to put there, and puts it
  where I let go.
- Clicking a port — no drag — puts it a sensible distance out on that side, because I have
  already said which side by clicking that dot.
- It lands where an arrange would have put it, so a board built entirely of clicks is
  already in the shape an arrange would produce rather than one it would immediately move.
- **Settled 2026-09-08 by measurement: the grow paths keep their fixed side**, and that is the
  stated exception. Dropping it was the other option and the numbers refuse it — `facing`
  answers left or right whenever two cards are a card's width apart horizontally, whatever
  the vertical gap, so a node grown by pulling from a TOP or BOTTOM port would leave by
  another side on 80% of the places a hand could drop it. That is not "usually". A left or
  right pull loses 17%, all of it directly above or below the source. The CLICK path needs no
  exception: `getLandingSpot` places on the side clicked and `facing` reads all four back
  unchanged. `scope-board-ux.md` §4, `testbeds/pull-versus-facing.ts`.
- The exception is narrow, and it was already written that way. The pull is an instruction
  only while the drop AGREES with it: pull right, drop left, and the drop wins — which is
  this story's own first bullet, "puts it where I let go".
- Either way the new node arrives connected, and the edge leaves by the side I pulled from.

**N3. I drop a component onto an existing line and it splices in.**

- `A → B` becomes `A → N → B`, in one undo.
- The line keeps flowing the way it did: the node is entered from the side the line
  arrived by and left from the side it was heading.
- Neither `A` nor `B` moves.
- `A`'s end and `B`'s end keep what they had. A pin on either card stays on the hop that
  still touches that card. The bend on `A → B` does not survive. Its corridor ended at `B`,
  and the near hop now ends at `N`. _(2026-09-10, ADR-039. P6 in `scope-edge-model.md`.)_

**N4. Cards do not overlap. The board prevents it and does not tidy afterwards.**

- While I am carrying a card — one I picked up off the board, or one I am placing from the
  palette — it draws as a ghost, above everything, so I can see both where it is going and
  what is underneath it.
- Over free space the ghost reads as placeable; over an occupied spot it reads as not,
  before I let go rather than after.
- Letting go on an occupied spot does not place the card **and does not end the gesture**. I
  am still carrying it. The board says, in a sentence, why it refused, and I carry on and
  put the card down where there is room.
- Nothing else moves to make space. The board never rearranges the cards I did not touch in
  order to accept a drop (P1).
- **The test is a minimum CLEARANCE, measured on what is DRAWN.** `CARD_SIZE` in
  `src/board/node-geometry.ts` gives the size of a card. A node uses more space than its card:
  the icon on its top edge, and the marks below it (UI.md §2). Two nodes must not overlap, and
  must not come closer than **one grid step** (`MIN_CLEARANCE` in `src/board/clearance.ts`),
  drawn extent to drawn extent. Cards that touch are as bad as cards that overlap: a board where
  two cards are one unit apart looks like a mistake.
- The margin is one grid step. The layout keeps the same space between drawn extents
  (`ROW_GAP` in `src/board/auto-layout.ts`), so an arranged board passes the rule. An earlier
  draft of this story set the margin at 12 units. §11 item 1 and the code say one grid step.
  The code holds the figures, so they do not go stale here.
- Escape puts the card back where it came from and writes nothing.
- The move is written when the card LANDS, so undo takes back one placement rather than the
  path I dragged along.

**N4d. A splice makes room, and it is the one gesture that may.**

- A third card between two arranged ones needs one drawn extent and two margins of vertical
  room. An arranged board has one margin (`withSpliceRoom` in `src/board/clearance.ts` holds
  the figure). So a splice cannot obey N4 by finding a gap: there is never one.
- So the two cards the line joins move apart far enough for the new one to sit between them,
  and they stay moved.
- **This is a named exception to P1 and the only one** _(decided 2026-09-07)_. It is
  defensible because I acted on the relationship between exactly those two cards — I dropped
  a component on the line joining them — so they are not cards I did not touch. Every other
  gesture still moves only what I moved.
- The alternative was landing the node beside the line instead of between the cards, which
  keeps P1 whole and gives me a shape I did not ask for; or exempting the splice from the
  clearance rule, which makes the one gesture most likely to crowd a board the one gesture
  that may.

**N4a. A carried selection behaves as one card.**

- If any card in it would land on something, the drop is refused for all of them, together,
  with the same explanation.
- The selection keeps its shape exactly: the cards in it do not move relative to each other,
  at any snap step.

**N4b. A refusal explains itself where it happened.**

- I do not go looking for the reason and I do not have to dismiss it. It appears at the
  refusal, says what is in the way, and goes on its own.
- It never takes focus and never interrupts the gesture — I am still holding the card while
  I read it.

**N4c. A design that ARRIVES overlapping still opens, and I can still work on it.**

- A file, an import, or a design last edited by something else draws exactly as it is. The
  rule governs what a gesture may do, never what a document may contain — invariant 6, and
  the board must never refuse to draw a design it was handed.
- **The rule judges what my drag CHANGED, not the whole board.** A drop is refused when it
  creates a violation that was not there; a pair that was already too close can still be
  moved, including to somewhere still too close, as long as I am not making some other pair
  worse. Otherwise the two cards of an existing overlap would be frozen — every position I
  tried would still have them too close, and the rule would strand the design instead of
  helping me fix it.
- Cleaning one up is an arrange, which I ask for.

### Placement §3. Moving nodes

**N5. When I drag a card, the lines follow it and nothing else on the board moves.**

- Edges attached to the card are redrawn. Edges attached to two cards I did not touch keep
  the shape they had.
- This is the story P1 exists for, and it is the one most worth holding: the cost of
  breaking it is that I stop being able to predict any edit.

**N6. When I drag a card slowly, the lines move slowly with it.**

- A one-step drag changes the drawing by about one step. No line switches to a different
  face of a card between two frames unless the cards genuinely changed their relationship
  — one passing above another, or clear of it.
- When a face does change, it changes once and stays changed. Dragging back and forth
  across the same spot does not flicker.

**N7. When I nudge a card with the keyboard, it behaves exactly as dragging it does.**

- Same grid, same effect on the lines, same undo granularity.

**N8. Moving a card re-attaches its OWN edges, and touches nobody else's.**

- The board chooses again for its own ends on the card I moved, and it writes the new
  sides down. Those sides then hold when the other card moves (E2). A pin on that card stays
  where I put it. I chose that port, and the board did not.
- The far end of each of those edges keeps its side and its port. That card did not move.
- A bend I placed stays where it is (E9). When both cards move together by the same amount,
  the bend moves with them. When they move by different amounts, it stays where it is.
- Align, distribute and the room a splice makes move cards the same way. _(2026-09-10, F9 in
  the Phase 52 record. Before, they skipped this rule.)_

_(Restated 2026-09-10, ADR-039. The story said "the ends on the card I moved go back to
automatic" and "a bend goes with them". That was correct while every end was the board's.
The story became wrong when a dot could name a port. A drag then removed the one thing on the board
that the user did on purpose.)_

_(Reversed 2026-09-08. It read "a side I fixed survives the move (P2)", which was right
while a fixed side meant somebody had chosen it. E2's inversion made fixed the default,
so nothing aged one out: after a dozen card moves, half of every end on five of six boards
was held to a side the cards had left, and the lines went the long way round to reach it —
70% more line drawn. Three repairs were measured. Releasing every REVERSED side recovers the
length by giving back three quarters of the flips, which is floating with extra steps.
Releasing the moved card's own ends matches or beats a fully floating board on five of six
starters and cannot flip an edge on a card nobody touched, because it never looks at one.
`docs/evidence/testbeds/stale-sides.ts`)_

**N9. When I arrange a selection, I get a clean layout and no leftovers.**

- The board lays out the nodes again. For each edge between them, it chooses the sides for the
  new layout and writes them down. My pins and bends on those edges go, because they were about
  the layout that the arrange replaced. _(2026-09-10, F8. Before, the arrange removed the route,
  and the edge then floated.)_
- An edge with one end outside the selection keeps that end, port and all. The board chooses
  the side on the end that moved, and the bend goes. No end keeps a side that the old layout chose.
- If the new layout puts a card on a card outside the selection, the board moves the whole
  block to the nearest clear place. No card outside the selection moves. If no clear place is
  near, the arrange does nothing and says why. _(2026-09-10, F5 in the Phase 52 record.)_

### Placement §4. Drawing an edge

**E1. I pull a line from a card and drop it on another, and I get the connection I drew.**

- While I hold it, the line shows me exactly what I will get: the path it will take and
  the point it will attach to — not an approximation, and not a straight line to my
  cursor.
- Letting go leaves the line where the preview had it.

**E2. Dropping on a card's FACE means "connect these two, you choose where — once".**

- That end is the board's. The board chooses the side and the port from the position of the
  other card, and writes the side down. It chooses again when the card under that end moves
  (N8). It does not choose again when the other card moves, or when a neighbour arrives.
  _(Restated 2026-09-10, ADR-039.)_
- _(Reversed 2026-09-08. It used to mean the board went on choosing for ever. Measured on
  the one hand-built board here, all-floating flips a side 16 times over a full sweep and
  all-fixed flips none, while the worst card cutting during a drag goes DOWN. draw.io is
  the precedent: a connection dropped on a shape's connection point is fixed, and most end
  up fixed. `docs/evidence/scope-board-ux.md` §4)_

**E3. Dropping on a specific DOT means "connect them HERE, not wherever you would have".**

- That end is yours. It attaches at that dot and stays there through every edit: a card
  move, an arrange outside it, or a new neighbour. It stays until I grab that end again.
  The board never chooses a pin again. _(2026-09-10, ADR-039. Before, a move of its own card
  released it.)_
- The pin beats the port that the board prefers for that end. A pin is the one thing on
  the board that a move does not change. A neighbour cannot take it (P1 in `scope-edge-model.md`).
- The other end is untouched: dropping precisely at one end is not a statement about the
  other.
- The dot is a big enough target that I hit the one I am looking at, at the zoom I am
  working at.
- While I drag an end, one card shows its dots: the card under the pointer, or else the
  nearest one in reach. It keeps them until the pointer leaves its reach by a margin. Dots
  on each card in reach do not show where the edge goes, and they compete with the line that
  does.

**E4. Dropping on empty board asks me what to put there.**

- The line stays drawn while I choose, so I can see what I am answering.
- Cancelling leaves the board exactly as it was — no node, no edge, no route.

**E5. Drawing a new edge does not rearrange the edges that were already there.**

- Adding a line to a busy side may make room for it. It may not move other lines to
  attachment points I would not have chosen, and it may not change the shape of a line
  between two cards I did not touch.
- This is the sharpest instance of P1, because I am looking at the line I just drew and
  not at the ones behind it.
- One thing it can do, and does. When the new edge sorts before an edge already on that
  side, the stub of the old edge grows by one lane. Its first corner then moves by 12 units.
  The port holds still. The corner does not. The corner move is the price of the stub
  nesting. Without the nesting, a fan of edges reads as a comb. The corner move is the one
  item in `scope-edge-model.md` §2 that stays as it is. _(Stated 2026-09-10. P7.)_

**E6. I can connect two cards more than once, and tell the two lines apart.**

- Two edges between the same pair are drawn as two, on distinct attachment points, without
  overlapping for any part of their length.

### Placement §5. Re-pointing an end

**E7. I pick up an end and put it somewhere else, and only that end moves.**

- The other end stays exactly where it is, on the side it was on.
- A drop on a dot makes that end mine (E3). A drop on a face gives it to the board (E2). The
  board then chooses for the card it landed on. No choice made for the old card survives.
- The other end stays where it is in the preview and after the release. The board does not
  compute its port again while the far end is in the air. _(2026-09-10. P10.)_
- Dropping it back where it came from changes nothing at all — an abandoned gesture writes
  nothing.

**E8. An end in the air behaves the same whether the edge is new or already exists.**

- Same dots offered, same preview, same rule about what a drop means. I should not have to
  know which gesture I am in.

### Placement §6. Shaping a line

**E9. I push a stretch of line out of the way, and it stays where I put it.**

- The segment moves along its own axis; the corners either side follow.
- The rest of the line is unchanged.
- Where I fixed the side of an end, its port sits at the slot nearest that end's own bend.
  The line then does not turn back on itself. A slot that I fixed still wins. _(2026-12-14.
  The port leaned toward the far card before.)_
- The shape survives everything, and that includes a move of the two cards. When I move one
  card, the bend stays where it is and the line still goes through it. When I move both
  cards together, the bend moves with them. Three actions remove it. I straighten the line
  from its menu, I arrange a selection that includes it, or I splice a card onto it (N3). _(Reversed 2026-09-10, ADR-039. The
  story said "survives everything except the two cards moving", which was the Phase 45 rule.
  A bend that disappears on a move is the surprise that the model must remove. draw.io keeps
  its bends too.)_

**E10. A bend I placed is not affected by anything else on the board.**

- Not by another edge being drawn, not by an edge on the same side, not by a node
  somewhere else being moved. My bend is where I left it. A card move does not remove it
  (E9).

**E11. Every stretch of line long enough to grab, I can grab.**

- And a line too short to offer anything still offers one thing, so a selected edge is
  never a dead end.
- Unless there is no line: two cards close enough that the departing and arriving stubs
  meet have nothing between them, and `via` cannot move an anchor. The floor is one
  handle on the shortest real stretch, not a handle where there is no stretch — offering
  one there drew a spur, which is a dead end that also lies.

### Placement §7. Getting back to automatic

**E12. I can hand any edge back to the board, whole, in one action.**

- Sides and bends together. After it, the edge behaves exactly like one I never touched.
- The board chooses both sides for where the cards are now, and writes them down, as it does
  for a new edge. My pins and the bend go. _(2026-09-10, F8 in the Phase 52 record. Before,
  the reset removed the route, and the edge then floated.)_

**E13. I can see which edges I have fixed and which I have not.**

- Without clicking them, without a menu, and without having to remember what I did five
  minutes ago (P3).
- The mark is quiet: this is a thing I look for when I want it, not something that
  decorates every board I open.
- The mark shows a pin: a square handle, where the board's end has a round one. The board's
  own ends have no mark. The mark is rare because pins are rare, not because it is faint.
  _(2026-09-10, ADR-039. Before, the mark showed a fixed side. After ADR-037 that was every
  end, so the mark showed everything.)_

**E14. Undo takes back exactly one thing I did.**

- A connection and the side it fixed are one action, not two.
- A move and the bend it invalidated are one action.
- Nothing I did not do appears in the timeline.

### Placement §8. Crowding

**E15. A side that is carrying a lot of edges says so, and stays usable.**

- The attachment points stay far enough apart that I can see them as separate and hit the
  one I mean.
- When a side genuinely runs out of room, the board tells me by how it draws — it does not
  keep compressing until the dots merge into a smudge.

**The first clause is met and the second is untested, which are different things**
_(measured 2026-09-09, `testbeds/side-capacity.ts`)_. The card going to 192 at Phase 50 took
a side's span from 96 units to 144, so it now holds **7 edges at full pitch** where it held
5, compresses from 8, and does not let the dots touch until 11. Measured across every board we have — the five
starters as authored and auto-laid, and the hand-built board — **the busiest side anywhere
carries 4.**

So the dots are far enough apart everywhere, by a factor of two. The compression is still
silent, and nothing has ever reached it. That is the state to leave it in rather than build
a mark for a case no board produces: ADR-014's rule is that an escape hatch waits until the
corpus needs one, and this is the same argument about a warning.

**E16. Lines that run alongside each other are drawn as more than one line.**

- Two edges taking the same corridor are offset so both are readable, rather than one
  being drawn on top of the other.

**E17. A line does not cross a card when a route exists that does not.**

- And when no such route exists, it takes the least-damaging one rather than an absurd
  detour.

### Placement §9. Where today's board disagrees

Measured in `docs/evidence/scope-edge-placement.md`, and in `scope-node-placement.md`
where the row says `node`; the section is in brackets.

| Story                               | Today                                                                                                                                                                              |     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| N2                                  | fixed 2026-12-08 (Phase 59, ADR-044). A pull, a double-click and "Add node" land the card where they point when there is room. When there is no room, the carry starts there (A31) | ✓   |
| E1–E3, E5, E7, E9, E10, E13, N3, N8 | built 2026-09-10 (Phase 52, ADR-039). The browser check and the work after it found nine more, and all nine are fixed. `docs/roadmaps/52-yours-or-the-boards.md` has each one      | ✓   |
| E2, E12, N9                         | fixed 2026-09-10. Reset route, arrange and a move write the board's sides, so an edge with no entry settles when one of its cards moves (F8)                                       | ✓   |
| N4, N9                              | fixed 2026-09-10. Arrange moves the laid-out block to the nearest clear place, or refuses and says why (F5)                                                                        | ✓   |
| N8                                  | fixed 2026-09-10. Align, distribute and the room a splice makes move cards through the move rule (F9)                                                                              | ✓   |
| E5                                  | fixed 2026-09-09 — a side has five ports that never move, and an edge takes the one nearest its midpoint; 2,466 straight-to-jogged → 4                                             | ✓   |
| E10                                 | the bend survives now (`2e4199c`); a 12-unit jog per neighbour remains where the slot moves and the corner does not [§2.4]                                                         | ~   |
| E9                                  | fixed 2026-09-07 (`e5f4908`) — a bend off a top or bottom port was trimmed, never drawn [§2.4]                                                                                     | ✓   |
| E9, E11                             | fixed 2026-09-08 (`0ac6a90`) — a stub is never a handle, and a straight run is one segment [board-ux §4]                                                                           | ✓   |
| E11                                 | narrowed with it: the floor stops where the two stubs MEET, and an edge that short now offers nothing [board-ux §4]                                                                | ~   |
| E10, N2                             | decided 2026-09-08 — a DECLARED route is an occupant, a generated one is not; costs 1.1% of grow spots [board-ux §4]                                                               | ~   |
| N6                                  | flips are one-way and legitimate; 0 of 112 reverse [§2.1] — the wobble is open                                                                                                     | ~   |
| E13                                 | fixed 2026-09-08 (`137ea90`) — a selected edge's fixed ends are drawn differently from its floating ones                                                                           | ✓   |
| E2                                  | rewritten 2026-09-08 — the board chooses ONCE and then holds, and the edge default is fixed [board-ux §4]                                                                          | ✓   |
| N9                                  | fixed 2026-09-07 (`6d1de2f`) — the inside end gives up its fixed side, the outside keeps it                                                                                        | ✓   |
| E15                                 | first clause holds on every board we have — worst side is 4 against a wall at 8; the second is unreached rather than met [Phase 50]                                                | ~   |
| N4                                  | fixed 2026-09-08 — a card carried off the board is refused at the gesture and stays in hand, the same as one from the palette [board-ux §3]                                        | ✓   |
| N2                                  | fixed 2026-09-07 (`a88f44d`) — the reach and the layout's pitch are one `snapUp`                                                                                                   | ✓   |
| N4                                  | fixed 2026-09-07 (`bcb9c19`) — grown extents clear each other                                                                                                                      | ✓   |
| N9                                  | fixed 2026-09-07 (`c7ecc1a`) — two starters re-laid at 240; all five at 264 for the 192 card [Phase 50]                                                                            | ✓   |
| E13                                 | answered narrower 2026-09-08 — on SELECTED edges only, since with fixed as the default a board-wide mark marks everything [board-ux §4]                                            | ✓   |
| N4a                                 | fixed 2026-09-08 — normalise once at grab, then a snapped delta; a refusal takes the whole selection [board-ux §3]                                                                 | ✓   |
| N5                                  | at most one untouched edge redrawn per nudge [§2.2]                                                                                                                                | ~   |
| E1, E3, E7, E8, E14, N8             |                                                                                                                                                                                    | ✓   |

The two ✓ marks of the first week of September 2026 were wrong. E1 was broken for seven commits (`2ebea47`). E7's
drop-on-a-dot fixed nothing on 104 of 109 dots (`041979e`).

### Placement §10. What these stories deliberately do not say

- **Nothing about the auto-layout's taste.** Whether `arrange` produces a good picture is a
  separate question from whether placement behaves predictably. N9 only says what it must
  not leave behind.
- **Nothing about the numbers.** No story here changes if every figure on the board is
  wrong, and none is satisfied by a figure being right.
- **Nothing about which components may connect to which.** Invariant 7: `accepts` ranks the
  menu and never blocks a connection, and no story here asks for a refusal.
- **No shortcuts, no chrome, no colours.** `docs/reference/UI.md` owns the visual language; these are
  about behaviour that would survive a re-skin.

### Placement §11. The decisions these stories take

Named because they are choices rather than descriptions, and a story is the wrong place to
hide one.

1. **N4 forbids overlap at the GESTURE, and a refused drop keeps the card in hand**
   _(decided 2026-09-07)_. Three alternatives were on the table: a card that stops against
   its neighbour like a wall, a card that slides to the nearest free cell after release, and
   a drop that returns the card to where the drag began. All three either end the gesture or
   move the card after it was let go. Carrying is the only one where the card is always
   exactly where it was put AND a long drag never ends in nothing — and it makes moving a
   card and placing one from the palette the same act, which is one behaviour to learn
   rather than two.

   The consequence to know before building it: a move is written continuously today, as the
   card is dragged, and this needs it written once, when the card lands. The board already
   draws from a provisional design while an edge end is in the air, so the mechanism is
   there.

   **Built 2026-09-08, and the mechanism was not the one named above.**
   `withPendingEnd` carries an edge set and routes, never positions, so it could not
   carry a carried card's provisional change — which IS a position. What the carry pushes is
   a whole provisional `Design`, and every reader that takes positions from one follows it
   without being told a gesture is running: the edges on the carried card, the group panels,
   the labels, the highlights. Drawing the carry above everything came free with it, because
   `LayoutHint.layer` is a sidecar field and `placedNodes` already sorts by it for the
   painter and the picker at once.

   **The margin is one grid step and it is measured on the drawn extent**, which is the half
   that ties this to the face redesign. Measuring the CARD would be simpler and would leave the board still looking
   overlapped — at the gap the grow gesture uses today, one node's marks already sit on the
   card below it. Measuring what is drawn also settles two open things at once: it deletes
   the shared click band (node audit §4) by construction, since two cards can no longer be
   close enough to share one, and it makes the crest's overhang a thing the rule already
   accounts for rather than a new case.

   **One GRID step, not whichever step the user selected** _(clarified 2026-09-08, after
   the first build read it the other way)_. Under the selected step the rule turns on the
   board's own output: the grow gesture reaches 240 down at step 48 and 288 at step 96,
   leaving 41 and 89 of clearance against margins of 48 and 96, so growing UPWARD refuses at
   both. N4 is about cards not LOOKING overlapped, and the eye does not know what snap step
   somebody picked — a coarse step is a placement convenience, not a claim that cards must
   sit further apart.

   **What the margin costs is that arrange has to satisfy it too**, and today it does not:
   the layout computes exactly 24 and `movesTo` then snaps the positions, which pulls the row
   pitch from 199 down to 192 and the clearance to 17 — at every step on the ladder. So the
   snap has to happen INSIDE the layout, before it commits to a pitch. That was already the
   node audit's second recommendation; the margin is what makes it a prerequisite rather than
   a tidy-up.

   And it is not retroactive. Two shipped starters are authored with their drawn extents
   overlapping by 7 units, which is N4c doing its job on our own corpus: they open, they
   draw, and an arrange is what cleans them up. **The rule therefore judges the violations a
   drag CREATES rather than the state of the whole board** _(decided 2026-09-07)_ — the
   alternative, an absolute test, freezes both cards of any pre-existing overlap, because
   every position they could be dropped in still has them too close.

2. **E2 and E3 make the FACE mean "no opinion" and the DOT mean "here"** _(decided
   2026-09-07)_. That is a behaviour change: today the source side is fixed on every edge
   dragged out, fixed or not. Two alternatives were weighed. Keeping the source side is
   defensible — the side you pulled from is a thing you chose — but it is measured as the
   worst of the three configurations [§3], and it makes E2 unreachable, since there would
   be no way to say "you choose" about the source end. Fixing nothing from a drag at all
   would leave the board never surprising anybody, and would make the dots it draws mean
   nothing.

   One rule, both ends, both gestures: a drop on a dot attaches there and stays; a drop on
   a face hands that end to the router and leaves it there.

   **Superseded the next day, and by measurement rather than by argument** _(2026-09-08)_.
   The half that survives is the dot: a release on one is a statement and beats what the
   router would have chosen. The half that goes is the face meaning "you choose, for ever".
   Every edge now starts FIXED at both ends, at the sides the router would have given it
   anyway — so connecting moves no line, and the line then holds. On the one hand-built
   board here, all-floating flips a side 16 times over a full sweep against zero for
   all-fixed, and the worst card cutting during a drag goes DOWN. The authored starters say
   the opposite about cutting and are the wrong instrument, which §3 of
   `docs/evidence/scope-edge-placement.md` says of itself. This does not reverse the
   measurement above it: what was dominated was fixing the side you PULLED from, chosen
   before the drop point was known. These sides are read after the release, off the
   resolved layout.

3. ~~**N8 keeps fixed sides through a move and discards bends.**~~ — **settled 2026-09-08 by
   measurement, and the other way.** A move now releases the ends of the card that moved and
   keeps the far ones. The alternative it beat was not the original — keeping everything
   became untenable once fixed was the default — but releasing every side that had
   REVERSED, which recovers the same line length by reintroducing three quarters of the
   flips. This one reintroduces none, because it never looks at a card nobody touched.
   _Superseded 2026-09-10 by ADR-039. The board chooses again for its own ends on the moved
   card. A pin stays, and a bend stays._
4. **E13 asks for a visible mark on a fixed end.** The alternative was to make fixing so
   rare that it needs no mark. **Measured 2026-09-08 and the alternative loses:** a candidate
   was drawn and pointed at `placement-testbed`, the one board here somebody built by hand,
   and one of its seven edges is fixed at both ends. A drawn board runs four times the
   corpus's density, so the mark has a subject — and two marks on a seven-edge board is quiet
   by arithmetic rather than by styling, which is the case for building it. What is still
   open is what it looks like: the first candidate was a two-pixel tick in the card's own
   outline colour, and it was quiet enough that its own author read two screenshots as
   identical. Legible to somebody looking for it is the bar.
   `docs/evidence/scope-board-ux.md` §4

5. **N6 asks for hysteresis on the side choice, and the E2 inversion set it to infinity**
   _(2026-09-08)_. The cost this entry warned about — two boards with cards in identical
   positions drawing an edge differently, depending on how each got there — is no longer
   hypothetical. It is what a fixed side IS, and every edge has two. So the open question
   is not whether to have hysteresis but where to set it, and today it is set at never.

   **The price of never, measured:** after a dozen card moves, half or more of every end on
   five of six boards is held to a side that disagrees with where the cards now are.
   `docs/evidence/testbeds/stale-sides.ts` produces it. Releasing a side the moment it stops
   being natural is not the repair — that is the floating behaviour the inversion removed,
   flip for flip. What would work is recording WHO chose a side and ageing out only the
   board's own picks, which restores the distinction the inversion destroyed: absence used
   to mean "the board chose". `docs/evidence/scope-board-ux.md` §4b
   _Superseded 2026-09-10 by ADR-039. The distinction is back at no schema cost. A dot
   writes a `slot` and a face never does, so `slot` records who chose._

### Placement §12. Labels on an edge

This section replaces the rule "a label sits ON the line". That rule came from the code of
`src/render/edge-labels.ts` and never had a section here. It failed on a short edge. The label
was wider than the edge, so its plate hid the whole line and the cards cut off both ends of the
text. It also failed on a vertical edge, where the line went through the text.

A label is the text that a person typed on an edge, or the network time of the edge. Each edge has
up to two. The rules below say where the board draws them.

1. **L1. The line stays visible.** A label never sits on a line. The board draws it beside the
   line, and the line is whole from one card to the other. The one exception is in L3: on a
   vertical run, a plate can cover the short part of its own line just above its badge slot.
2. **L2. A label never covers another line, another label, a badge on an edge, the open footer
   of a card, or the text of a card.** A spot is clear when none of them is under the plate of the label. A badge on an edge
   is a disc that shows an issue or the mode of the edge. L10 says how far a plate can go onto
   the frame of a card. No label and no icon goes in the part of the screen that the bottom
   panel covers, because the panel hides it.
3. **L3. A label sits at the badge slot of its edge, the apex where the first badge goes.** On
   a horizontal run it goes centred above the slot, or below it under a card, then slides until
   one end is over it. On a vertical run it sits centred on the slot, on the line, then goes right
   of the line, then left of it. A badge in the slot puts the plate just above the badge, so a
   label moves up when its edge gets a badge. With no clear spot at the slot, the board uses the
   middle of the longest run. It does this only when something on the board blocks the slot. A
   slot under the bottom panel, or off the screen, has no label, and the label does not move.
4. **L4. The plate sits beside the run, at a fixed gap.** On a horizontal run the label sits
   above the line, or below it if that spot is not clear. On a vertical run it sits to the
   right of the line, then to the left. The near edge of the plate is the gap from the line. A
   badge on the run lifts the plate: the gap is then the radius of the disc plus 3 pixels.
5. **L5. The plate fits the run along its length.** Beside a horizontal run, the plate is
   never wider than the run. Beside a vertical run, the plate is never taller than the run and
   never wider than 200 pixels, the reveal width. If no spot is free at that width, the board
   tries a plate half as wide. A label that is too long wraps onto two lines, never three, and
   the board does not shorten it.
6. **L6. A label that does not fit becomes an icon on its line.** The icon is a disc like the
   other badges on an edge, with the Lucide `quote` mark in it, for all the text of the edge. L2
   and L3 place it: first at the middle of the longest run, then along the run. It is never
   on a card, a badge, a plate or another line. The pointer on the icon opens the edge panel with
   the complete label.
7. **L7. A selected edge shows its label.** The board draws the label above the cards at the
   first spot, up to 200 pixels wide, and it can cover other badges. If no spot is free for the
   icon, the board also draws the label when the pointer is on the edge.
8. **L8. Two labels on one edge keep together.** They sit on the same side of the same run, or
   in one icon. One plate is above the other, and the first label of the edge is the first in
   the stack.
9. **L9. Order decides between edges.** A placed label or icon counts as a plate for the next
   edge, in the order of the edges in the design. The same design always gives the same board.
10. **L10. A plate can go a little onto a card.** It can go past each end of its run by 12 world
    units, the padding between a card frame and its text (`BODY_INSET`). The plate is above the
    cards, and it never reaches a title, a figure, a badge or a footer. A shut footer does not
    count, because the board does not draw it. Thus a label can move when a footer opens. At a
    badge, a plate goes onto a card only when no spot there is clear of all cards.

The text of a label is always complete in the edge panel, whatever the board draws.

`src/board/edge-label-placement.ts` holds the rules and is pure. `src/render/edge-labels.ts`
measures the text and draws the answer.

---

## 8. The rules of the frame

The product owner decided these ten rules on 2026-12-17. They apply to the frame: the header,
the bars, the panels, the menus and the dialogs. §2 and §3 stay canonical for the board. Where a
rule names the board, it says so.

### 8.1 The type scale

The frame uses five sizes:

| Size  | Weight | Role                             |
| ----- | ------ | -------------------------------- |
| 12 px | 400    | Meta text and helper text        |
| 14 px | 400    | Body text, labels and readings   |
| 16 px | 600    | Section, panel and dialog titles |
| 20 px | 600    | The name in the inspector        |
| 24 px | 600    | Page titles                      |

A page title is larger than a dialog title, so a dialog never reads as a page. A dialog title is 16 px since 2026-12-23. Before, it was 20 px.

The frame uses the weights 400, 500 and 600, and no other weight. The board keeps mono 700 for a
node's name. Figures, units, comparison signs, maths symbols, formulas and code are mono, and words
are sans. A branch name is sans, and in a sentence it has the weight 500 and the foreground colour.
A commit id is mono, and in a sentence it is 0.88 of the text size, on an `--accent` background. A
comparison uses the sign `≤` or `≥`, never `<=` or `>=`, and the sans has neither sign. A label is
never mono: "Slowest" and "errors" are labels, and the figures beside them are mono. One component,
`SectionHeading`, draws each section head. A unit that is a word, such as "requests" or
"utilisation", is sans. A unit's symbol, such as "ms" or "%", is mono.

No group heading is smaller than the items under it. A group label in a list, a select, a menu or
the component palette is 14 px, weight 600, in the foreground colour, with 14 px above it and 4 px
below it. Each primitive in `components/ui` draws its own labels to this rule. In the palette, the
components are in the muted colour, and the highlighted component is in the foreground colour.

### 8.2 Three levels of text colour

The frame has three levels of text, and each level has a role:

- **Foreground** for a title, a value and a reading.
- **Muted** for a label.
- **Subtle** for helper text, a unit and a timestamp.

The gap between two levels is visible. Subtle clears 4.5:1 on each ground, `--accent` included.
The gap comes from a brighter muted level, not from a darker subtle level. The board's dim label
reads the muted level, so it moves with it.

### 8.3 No green in the frame

The frame follows the board's rule in §3: green is not a colour for "good". A node that holds
shows in grey. A met objective is in the foreground colour, with a check icon. The legend's
"Healthy" row has a neutral grey dot.

There are two exceptions:

- **The file marks of git, A, M and D.** They keep the colours of a diff. Each other tool shows them
  in these colours, so a person reads them that way.
- **The fix preview.** A figure that the fix makes better is green, and one that it makes worse is
  red. The same green says "Issue cleared". The preview compares two designs, so the colour says which
  way a figure goes, and not that the design is good. The cost has no colour, because it
  goes up with the capacity that a fix adds.

### 8.4 Warm colour only for a fault

Amber and red show one of three things:

- a fault that the model found,
- an action that failed,
- an action that loses data.

A state that is a fact is neutral, with an icon. "Only in this browser" and "No remote" are facts.
A status hue and a category hue never share a value, and they stay apart. Violet stays the colour
of `down` (§2), and the storage category hue moves away from it.

### 8.5 One unit vocabulary

The frame writes a unit as the "On screen" column of `GLOSSARY.md` writes it: rps, ms and %. The
frame does not write "req/s". The unit is a suffix inside the field, on each field. A person types
a percent wherever the frame shows a percent. The design file keeps a share from 0 to 1, and the
field converts it.

### 8.6 The order of the inspector

The inspector shows three groups, in this order:

1. **Now:** the status, then Resilience. The status is a section on the margins of the
   inspector, with no frame. Resilience under it is a section with two rows: "If traffic grows"
   and "If it goes down". Its rows need no ask (ADR-052).
   - The first line of the status has the icon of the status at 18 px and the status word at
     16 px, 600. At its right is the utilisation, at 16 px in the mono face.
   - The second line never wraps. At the left is the way out, at 14 px and quiet. A thin line
     goes from the status icon to it. At the right is the name of the figure above it, dotted:
     "Utilisation" opens the formula of utilisation.
   - The way out is one thing. It is the cause, when there is one. Else it is what the status
     says by itself: "refuses above 800 rps", "refuses above its limits", "refuses above 90%" or
     "no replicas running". Else it is the issues of the node, as "2 issues" with the icon of the
     worst severity, dotted. That name opens the issues with their fixes. Else it is "over its
     capacity" for a saturated node, and "no issues" for the other nodes.
   - A scenario hides its issues. There the line has no words, because "no issues" can be
     false there.
   - A node with no traffic and a node that is down have nothing to measure. Their bar and their
     figures fold away in 200 ms, and at once with reduced motion. The part that folds takes no
     focus. The way out then gives the reason:
     - No traffic: one caller that sends nothing, as a link: "Load balancer sends nothing". More
       than one caller is a count: "2 callers send nothing". A node that no edge reaches reads
       "nothing calls it". A source with nothing in the workload reads "no traffic in the
       workload". The corner gives the capacity, with the name "Capacity".
     - Down: "no replicas running". The corner gives "100%", with the name "Errors", while
       traffic comes to the node. With no traffic, the corner is empty.
   - A status with no corner keeps the cell of the corner, so the word and the way out stay in one
     column.
   - Under the two lines, the meter of the board goes from edge to edge: "2.0k / 9.0k rps". A
     client and a third-party API have no meter. Their corner gives the traffic that they send, or
     the traffic that comes to them: "Sends" or "Offered".
   - The figures follow the meter in one row, label 12 px above the number. "Hit rate", "In
     flight", "Backlog" or "Skew" come first where the kind has one, then "p50", "p99" and
     "Errors". Each block has a fixed width, and the last block ends at the right margin. The row
     has no "Offered", because the meter gives it.
   - The status word opens the panel of the status. For a full pool, that panel also has "What
     its threads can serve", with its formula. When the way out gives a cause or a silent caller,
     the panel ends with the issues of the node, as "2 issues", which opens them. When the way out
     gives the issues, the panel does not give them again.
   - Each row of Resilience is 32 px high. The label is at the left, quiet. The answer is at the
     right, in words: "thread pool full at 2.25×", "no limit up to 16×", "at its limit now", "4
     nodes go down" or "nothing else goes down". The count of nodes is red. The whole row is the
     target, and it has no chevron, because a press does not open the panel. A hover or a focus on
     the row opens its panel.
   - The accessible name of a row starts with the words that it shows: "If traffic grows: at its
     limit now, thread pool full at 4.25×". A user who says the visible words aloud finds the row.
   - A screen reader hears when a run starts and when it ends: "Updating headroom", then the answer.
     These live regions stay in the inspector under every form of its header.
   - The headroom comes from the design's own traffic, and the slider does not change it. A node
     that gives way at the traffic of now reads "at its limit now", and its panel keeps the factor.
   - A node that is down or has no traffic has no Resilience section. A component with no
     capacity of its own has none either.
   - The cause explains the word that the board shows, and only when the figure does not say it.
     `src/board/node-cause.ts` decides it.
     - "Failing" is the status of a node with 1% errors or more and no limit of its own. Its figure is the
       error rate, and its icon is the red mark for errors. Its cause is where the errors come
       from: "from Event store", "from 2 calls", "from here and 2 calls" or "from its own error
       rate".
     - "Thread pool full" has the node that the full pool waits on: "waits on Order ledger".
     - "Shedding" and "Saturated" have a cause only when one shard is at its limit and an even key
       would leave room: "one hot shard is full".
     - "Rate limited" and "Down" have no cause. Their way out gives the limit, or that no
       replicas run.
   - A node can have two causes at once. The status word decides which one shows: a full pool shows
     its own cause, although a call also fails.
   - A call is the cause from half of all the errors. When no source has half, the line gives the
     number of calls. The name goes one step: a node that passes on the errors of the next one is
     the cause.
   - The name of the node is a link, as in the panels. It is 24 px high to press, and its focus ring
     is on the text. A name that does not fit ends with "…", and a hover or a focus shows it whole.
   - The rows share their columns. The figures align on the right and use tabular numerals, so
     they end on one line. The figure column is at least as wide as "4.25×", so a caption does
     not move when a figure changes. The captions start on one line. A caption that is too long
     ends with "…".
   - The icon of the status is the badge of the status on the board, in the colour of the
     status. A healthy node has no badge, so it keeps the Activity icon. The other icons and all
     labels are neutral.
   - Each row is a button. Its name for a screen reader gives the full words. A hover or a
     keyboard focus opens its panel, and Escape closes it. The panel stands where every panel beside
     the inspector stands (see "A panel beside the inspector" below).
   - Every panel is 384 px wide. Its heading is the answer, after the icon of the row. Under the
     heading, each row has a label on the left and a figure on the right, in the mono face.
     - The panel of the status is a card. Its title bar has the status icon and word, in the
       tint of the status. The node's load bar is under the title bar, from edge to edge, and its
       tick shows where the node starts to shed. Then come the "Utilisation" row, and "Errors"
       for a failing node. One sentence says what the status means for this node.
     - The cause follows as a sentence, with its node inline as a link: "Waits on Payments",
       "From Event store". No row gives the thresholds, because the bar shows them. A pool that is
       full adds "What its threads can serve", with its formula.
     - A component with no ceiling has no bar. A node that is down has one line: "It answers no
       requests, so there is no utilisation to show."
     - The Headroom panel has the heading "Headroom 2.5×". Its rows are "Holds at", "What
       happens" and "Traffic". When a limit stops the node before its utilisation is full, the
       footer says so: "The thread pool is full first, at 43% utilisation." The footer
       has a lightbulb icon, and only this panel has a footer. Past the top rung, the heading is
       "Headroom ≥16×". The traffic is the traffic at the top rung, and the footer is "Tested up
       to 16× and it reached no limit." A node that fails at today's traffic has the heading "No
       headroom", in the tone of its status, and no traffic row. A node that is down has the
       heading "No headroom" and one line: "No request gets a response, so there is no headroom
       to measure."
     - The "If it goes down" panel has the heading "If it goes down, 3 nodes go down". The count and
       "nodes" are red together. The rows give the worst five nodes first, with where each one
       ends: a status, or "100% errors". A status that was not healthy before also gives the
       status that it had. After five rows, "and 2 more" counts the rest. Under the "Whole
       design" heading, "Errors" and "p99 of requests with a response" give the values where the design
       ends, each only when it changed. When no node goes down, the heading is "Nothing else goes
       down".
     - While an answer is at work, a panel has its heading and no loading words.
   - The Headroom figure is the first factor where the node gives way. It takes a colour only when
     the failure is already here, so "2.5×" and "≥16×" are neutral. The headroom line of the
     traffic strip's panel follows the same rule. The pins on the track of the strip keep the tone
     of their status, because a pin marks the point of the failure. The caption names the limit that it reaches, and only the
     cause: "thread pool full", "rate limit", "capacity" or "refuses above 90%", with the figure of
     its component. A node with no
     replicas gives "no replicas running". The caption is the same when
     the node reaches the limit at a higher traffic and when it reaches it today. The name for a
     screen reader gives the figure and the caption, for example "Headroom 2.5×, thread pool
     full". Each caption fits on one line beside the widest status, "Thread pool full". No line
     under the card repeats the reason, and the panel of the status gives the utilisation.
   - A node that holds at the top rung has the figure "≥16×" and the caption "no limit reached". The
     ladder stops at 16×, so the figure says "at least" and not "more than". Its name for a screen
     reader says the sign in words: "Headroom at least 16×, no limit reached". The traffic strip also
     shows "≥16×". The caption is the same when the node fails because of
     another node: the ladder reached none of its own limits.
   - A node that gives way at today's traffic keeps the Headroom row. Its figure is "≤1×", in the
     tone of the status that the node is in now. The ladder fails at its first rung, 1×, so the
     node gives way at 1× or below. The caption is the same limit as above, for example "refuses
     above 90%". The name for a screen reader says the sign in words: "Headroom at most 1×,
     refuses above 90%". A figure below 1× never shows.
   - A node that is down has no headroom to measure. Its Headroom figure is a muted "—", as its
     utilisation is, and the caption stays "no replicas running". The name for a screen reader is
     "Headroom, nothing to measure, no replicas running".
   - The "If it goes down" figure is the number of nodes that go down. Its caption is "nodes go down
     with it", or "node goes down with it" for one node, so the number shows once. The name for a
     screen reader keeps the full sentence, for example "If it goes down, 3 nodes go down with it".
     When no other node goes down, the row says "Nothing else goes down" across the figure and the
     caption, in the size and colour of a caption.
   - A working row shows no loading words. The sweep goes across the figure and the caption. The
     loading words are its name and its hover text. In the sweep, a short bar crosses a thin
     track and then rests. The bar is a quarter of the track. It shows after a delay of 150 ms,
     and it then takes 150 ms to fade in. With reduced motion the bar stays still and dim. The
     sweep comes from Carbon, and `THIRD-PARTY-NOTICES.md` gives its licence.
   - After an edit, and on the first load, the Headroom and "If it goes down" rows both show the
     sweep. They show it until the ladder settles and the blast radius answers. Then the two
     answers show together. The card shows no partial range. A selection or the traffic slider
     runs only the blast radius, so the Headroom row keeps its figure.
   - When the header is compact, it has the name and then one line. That line has the status icon
     and word at 14 px, 600, and two readings at its right. Each reading has its label at 12 px and its value
     at 14 px in the mono face. The word opens the same panel as in the whole form. The bar is the
     lower edge of the header: 4 px high, from edge to edge, with no words. With nothing to
     measure, there is no bar. Headroom and "If it goes down" stay in Resilience, under the header.
   - Fleet ends with what the fleet costs now, "Cost", after its fields. A fleet that autoscales
     also shows "Running", the replicas that run now, before "Cost". A client and a third-party API
     have no Fleet, so they show no cost.
   - Three figures show only when they say something. "In flight" is for a component whose limit
     is its connections: "16k/50k". "Skew" is for a store with an uneven key. "Backlog" is for a
     queue or a stream that holds one message or more.
   - A component whose limit is its connections has no "p50" and no "p99", as on the board. Its
     latency is the life of a connection. In the compact header, "In flight" takes the place of
     "p99". A store keeps both, because its caller waits that time.
   - Two readings stay when the header is compact: "p99" and "Errors". A queue and a stream keep "In
     queue" in the place of "p99". "Errors" has the colour of a failure from 1%, as on the board.
   - The header keeps its form while something in it is edited: a name, a label, or a control
     whose panel or menu is open. It also keeps its form while a control in it has the focus of the
     keyboard. A change of form draws the field again, and the edit would lose its text, or the
     keyboard its place. When the focus leaves, the header takes the form of the scroll.
   - "Errors" includes what the node refuses, so no row gives the shed share as well. Two figures of
     one failure read as two problems.
   - A figure with a cause opens its panel from its name, as every panel beside the inspector opens.
     Its name has no dotted line under it. A healthy node opens no panel from its readings.
     - Utilisation: its formula, then what the node was offered, what it served, what its rate
       limit refused and what the node refused. Then each edge that brought the load, with its share.
   - A formula has two lines. The first line is the formula in words: "threads / (mean own work +
     mean call wait)". The second line is the same with the figures and the result: "512 / (14.1ms +
     211ms) = 2.3k rps". The figures must give the result as the panel prints it. Where the rounding
     of the app does not, each figure gets one more digit. A time is a mean, and its name says so.
   - A term can rest on a soft figure of the registry. Then a footer with the wavy mark says so:
     "Capacity per replica is a rule of thumb: good for comparing designs, not for sizing one."
     With no such term, the panel has no footer.
     - p99: the node's own work, its queue and the longest wait on a call. The queue is a cause from
       a tenth of the p99. A wait on a call is one too, when the node that it goes to is at a limit.
     - Errors: the share of each source, from 1% errors. The node's own error rate is one of them,
       however small: "Fails here 0.05%". A share under 0.1% has two decimals. One request can fail
       in two places. Where the shares then add up to more than the figure, the panel says so.
     - Cost: the replicas that run and the replicas that the design states, when a scaler added
       some.
   - "Served" counts the requests that the node let in. Some of them can fail later, in a call. So
     it shows only beside what the node refused.
2. **What you can change:** Fleet, then Performance. The ⋯ menu changes the component.
   - Fleet holds the settings of the whole node: Replicas, then how the node splits its keys
     (Shards or Partitions, Key skew, Sharding strategy), then "Rate limit".
   - Fleet has the "Autoscales" switch at the right end of its heading line. When the switch is
     off, Replicas is one field. When it is on, Replicas has two fields, "min" and "max", and
     "Scales to hold" follows with the unit "% util". When it is empty, it shows the default "70"
     beside the unit.
   - Performance holds the figures of one replica, then "Own error rate". The subtitle
     "per replica" follows the heading on its line, at 14 px, 400 and muted. A screen reader hears
     "Performance, per replica".
   - The registry gives the section of each setting: the `scope` of the solver field that it
     feeds, or the `scope` of the setting itself (SCHEMA.md). The layout keeps no list of its own.
   - A client and a third-party API have no Fleet, because their count of replicas changes no
     figure. A third-party API has one section, Performance, with no subtitle. "Rate limit"
     closes it.
3. **Context:** the notes and "In production". The owners are on the line under the name, and
   the caveats are in the component's panel, which that line opens.

The status stays at the top when the form under it scrolls. The node's name above it is 20 px, 600.

The name, the component and the owners have the ground of the token `--muted`. The title bars of
the panels and the dialogs have the same ground. No divider is between them and the status. The
compact header keeps that ground when the form scrolls.

**The name is a button in the header.** A pencil shows at its right end on hover
and on keyboard focus. The pencil keeps its room when it does not show, so nothing moves. At rest
the name has no background and no ring. They show only while the name is edited. A click or Enter changes the button to a field of the same size, with the
name selected. Enter or a blur keeps the name, and Escape cancels the edit. An empty name shows
the title of the component. One edit is one undo.

The compact header has the same button. When the board places a node, the field opens with the
focus, and the board keeps Escape, Delete and undo until the user types.

**The line under the name names the component.** It shows the component's icon, then its name at
14 px, 500, in the foreground colour, with a dotted underline. The category is not on the line. The
Guessed tag follows the name. Every node has this line, a client and a third-party API too.

- The name is a button. A keyboard focus opens the component's panel immediately. After 300 ms, a
  pointer that stays on the name opens it. The panel opens beside the inspector, level with the
  line, as the help of a setting does. The pointer can move into it.
- Tab goes from the name into the panel, through its controls, and then on past the name.
  Shift+Tab from the first control goes back to the name. Escape in the panel goes back to the
  name, and Escape on the name closes the panel.
- The panel says what the component is, and nothing about this node.
- The owners are at the right end of the line, after the Users icon: the first owner and a count
  of the others, as "checkout +2". With no owner, the line shows a quiet "Add owner". Owners from
  a group show the group's icon and a dashed underline. A press opens the owners' chips under the
  line, with "from" and the group's name for inherited owners. A press on "Add owner" opens the
  field for a name, with the focus in it. The node has no Owners section.
- On a crowded line, the owners are cut first, with "…". The component's name and the Guessed tag
  stay whole.

**A component has one panel.** The palette shows it in the inspector for the row that it
highlights, and the line under a node's name opens it. It says what the component is, and every
figure in it is the registry's:

- The component's icon, its name and its category are on one line. The icon is in the primary
  colour, and the category is at the right end.
- The summary follows, with no heading. Beside a node's header, it shows its first paragraph, and
  "More" opens the rest in place. The focus then goes to the new text, so the panel stays open.
- "Defaults" has the subtitle "per replica" and one row of four figures: Capacity, p50, p99 and
  Cost. A figure that rests on judgement has the ≋ mark after its label. A third-party API has no
  subtitle, because its replicas are not the team's.
- "Caveats" lists each caveat with a quiet bullet.
- "For example" and the products of the registry are last, at 12 px.
- In the palette an overlay covers the inspector, so the pointer cannot reach the panel. The whole
  summary shows, and one line under the defaults says what ≋ marks.

**The ⋯ menu is the right-click menu of the selection.** A ⋯ button at the right end of the name's
line opens it, in both forms of a node's header and in an edge's header. Its name is "More
actions". The board's right-click menu and this menu read one list of actions, so the two cannot
differ. For an edge, the menu has "Reverse direction", "Reset route" when the edge has a route,
and "Delete".

- "Change component…" is the first item, for one selected node. It opens the component palette
  with the heading "Change {name} to…". The row of the current component shows "now", and the
  palette opens with that row highlighted.
- The foot of the palette says what a change keeps: the name and the connections. Settings that
  the new component does not have go, and undo puts them back. A choice of the current component
  changes nothing.

**A guessed component has a tag.** When an import guessed the component, a "Guessed" tag follows
the component's name under the node's name. The manifest import is the one import that guesses a
component. The tag opens a panel with "The import guessed this component from the manifest." and
two buttons:

- Accept keeps the component and removes the tag. It is one undo.
- Change component opens the palette to change this node, as the ⋯ menu does.

**The settings stand on a grid.** A node's settings stand on a grid of three equal columns, with
a gap of 12 px, as the fields of an edge do. The label of a field is above the field.

- A number takes one column. A pair of times, a list, or a rate limit for each request class takes
  two columns and starts a row.
- In each section, the settings go in this order: how much, how long, how it fails. In "how much",
  the numbers come first and the lists follow them.
- Each group has a heading of 16 px, 600, with 8 px under it. A label is 12 px.
- A unit is in the field, at its right end. Figures are mono, and words are sans. A long unit is
  short in the field: "conn" for connections and "req" for requests. A screen reader hears the
  full word, and the help gives it.
- A label that ends in "per replica" does not show those words, as "Concurrency" and "Capacity".
  Its help starts with "Per replica.", and the name of the field keeps the full label.
- A mark for the source of a figure is 4 px after the last word of the label, at 12 px. The mark
  never stands on a line alone.
- The p50 and the p99 of one time share two columns. The label gives the unit, for example
  "Service time (ms)", and each field shows "p50" or "p99" where the unit is.
- A time with no pair takes one column. Its label has no quantile, as "Added latency", and the
  unit is in the field. The help and the name of the field keep "Added latency (p50)".
- A time whose registry default is 60000 ms or more shows in seconds, as "Response time (s)".
  The design file keeps milliseconds, so 1500 ms shows 1.5. The help starts with "In seconds.",
  and the range and the step of the registry apply in seconds. "In production" then shows its
  p50 and p99 in seconds too, so the dashboard and the setting use one unit.
- A rate limit for each request class is a list in two columns: one field for each class, two
  to a row. The name of the class is above its field, at 12 px.
- Notes have no heading. The label "Notes" is above the field, at 12 px. The line "Saved with the
  design. The model does not read them." is under the field.
- No help shows under a field, and no ⋯ is beside a label.

**The panel of a line.** The help and the source of a setting are in a panel beside the
inspector. The panel is on the side of the board, level with the line. It is 384 px wide, as the
panels of the card are.

- A keyboard focus on a field opens the panel with no delay. A pointer that stays on the line for 300 ms
  opens it. The pointer can go from the line into the panel, and the panel stays open.
- The panel has the full name of the setting, its help, and "Where it comes from", with the
  sources as buttons: Measured, Stated and Default. A Default button that is not in force gives
  the default figure under the buttons. A figure that rests on a soft default of the registry
  also gives how good that default is.
- Tab from a field that has a source goes to the source in force, in the panel. The arrow keys
  move between the sources, and Enter or Space chooses one. The next Tab goes to the next field,
  and Shift+Tab goes back to the field. Escape in the panel goes back to the field and the panel
  stays open. Escape in the field closes the panel. The shortcuts of the legend give Tab and
  Esc.
- A screen reader reads the help and the source as the description of the field. Nothing on
  the inspector moves when a panel opens.

**The header of an edge.** The title is the two ends. The line under the title has the call, then
the label.

- The call is a pill with a small chevron, and it has no icon for the kind. The pill opens a list
  of "Sync", "Async" and "Awaited". Each item has one line that tells what it means. The arrow
  keys move in the list.
- When an import chose the call, the pill shows the mark of the import. The list then ends with
  the source and a "Confirm" item. A choice of a call also confirms it.
- The user edits the label in place, as the name of a node. A Lucide `quote` icon is on the
  left of the label when there is a label. The icon does not move during an edit. With no
  label, the line shows "Add a label" with no icon. An empty label goes from the design.
- A long label ends with "…". Its tooltip and its name give the full text.
- When another edge joins the same ends, the words that tell the two edges apart are between the
  call and the label, such as "1 of 2".
- Tab goes to the call and then to the label.

**The readings of an edge.** They follow the rules of a node: the status with its cause, then how
much, how long and how it fails.

- The status is a section, as on a node, with the same sizes, the same line to the way out and the
  same panel. It always shows, so the readings move only by the line of a cause or by a fold.
  - "Failing" starts at 1% errors. Its cause is the largest reason: "from Event store", "timed out
    at 250ms", or "breaker open 40% of the time" when the design gives the breaker's open share.
  - "Retrying" starts where the board draws an edge as retrying, at 1.05×. Its figure is the
    amplification, and its cause is the calls that go to the node: "1.16× calls to Order ledger".
  - An edge that fails and retries reads "Failing", because a lost call is worse than a retried one.
  - An edge that carries nothing folds as a node with no traffic does. Its way out names its
    caller: "Checkout API sends nothing". Its corner is empty.
  - As on a node, the panel of the status ends with the issues when the way out gives a cause or
    the silent caller.
  - "Healthy" has no figure and no cause. Its way out is "no issues", or the issues on the edge.
- "Carries" and its rate are in the corner. The bar under the two lines gives the reads and the
  writes, each as wide as its share. R is at the left end and W at the right end. One kind is in
  the centre.
- The figures under the bar are "Wait p50", "Wait p99" and "Errors". The panel of the wait has the
  same name. An async edge that nobody waits on reads "Wait: none" at the left. A
  call to a node that responds to nothing reads "Wait: no response", because the wait that the solver
  gives there is for no response. The compact header says the same.
- A reading with a cause has a dotted name, as on a node.
  - Carries: the retries, the rate with them, the amplification and the responses that come later than
    the timeout. The name has its dotted line only when there are some.
  - Wait p99: the p99 of the node at the other end, the network, the attempts and the
    timeout. A fan-out of more than one adds the wait for the slowest of the calls, as "Slowest of 2
    calls". With retries the solver gives no such term, and the row is "Calls at once". When the caller waits longest on this call, the panel says so and names the request
    classes. The name then has its dotted line on a healthy edge too.
  - Errors: the calls that fail at the node, the calls that time out and the calls that the breaker
    refuses. The three add up to the figure.
- The header folds on scroll, as the header of a node. It keeps the two names, then the status with
  "Wait p99" and "Errors". The bar of what the edge carries is its lower edge. When the names
  are too long, each one is cut at its own end. The call and the label fold away, and a label in
  edit keeps its draft.
- "Answers later than 60ms" is a share of the answers. "Timed out at 60ms", in the panel of Errors, is
  a share of the calls, after their retries. A call that the node refuses gets no answer, so it is in
  the second only as "Fails at". The first can then be 100% while the second is 45%.

**The route of an edge.** The Route row is under Network and Direction, only where the user drew
the route: a bend, or a port that the user chose. It reads "drawn by you, 2 bends", or "drawn by
you" when only a port is the user's. Reset gives the route back to the board, and the row goes. A
side alone is what the board chose, so it gets no row.

**The fields of an edge.** The fields stand on a grid of three equal columns, with a gap of
12 px. The label of a field is above the field, at 12 px, and the mark of its source is after
the label, as on a node. Each field in a column starts at the same
position, from the top of the form to the bottom. The help of a field opens beside the inspector,
level with the field. An edge has five groups under its readings:

1. With no heading: Network, in one column. When an import chose the direction, Direction takes
   the two columns after it. Its label has the mark of the import, its field is a Reverse button,
   and its panel confirms the direction. Otherwise, the form has no Direction, and "Reverse
   direction" is in the ⋯ menu.
2. Request classes. Each class is a row with a check box. The check box sets whether the edge
   carries the class. A click on the row selects the class. The fields of the selected class show
   under its name: Fan-out, Share and Timeout, then Attempts and Retry budget.
   - With two or more classes, a link stands to the right of each label. The link shows whether
     the class uses the value that it shares with the other classes.
   - One link covers Attempts and Retry budget. It stands between the two labels, with a dim line
     on each side. When it has the pointer or the focus, the two fields show a border.
   - With one class, the fields have no links. When that class mixes reads and writes, a Carries
     line holds a check box for each.
   - The unit of Retry budget is "%". Its help says that it is a percent of the base load.
3. When it fails: "Breaker open" in one column, in percent of the time, and Fallback in two
   columns.
4. Notes, with no heading, as on a node: free text that stays with the design. The model does not
   read it.
5. Caveats.

An empty field shows its placeholder, such as "none", and no unit.

### 8.7 Names, not identifiers

The frame shows titles and labels. An id shows only where a person copies it: in a tooltip, or
with a "copy id" control. A rule id is not in an issue row. The Why panel maps each term of the
engine to its title in the app. The engine and the CLI output keep their own labels.

### 8.8 Case and symbols

- Each label and each heading is in sentence case. A status word at the start of a line, for
  example "Failing" on a card, keeps its capital.
- A metric name is as `GLOSSARY.md` writes it: p50 and p99.
- Each factor uses the sign ×, never the letter x.
- On screen, an arrow between two names or two values is the Lucide `ArrowRight` icon. It is
  never the character "→". The `ArrowTo` component draws it, and a screen reader hears "to".
- Plain text keeps the character "→". Examples are a commit message, the CLI output, an
  `aria-label`, a title and an exported file. The text that Pixi draws on the board also keeps it.
- A key shows the glyph of the platform: ⌘ and ⇧ on a Mac, Ctrl and Shift on other systems.
- The text does not use capitals for stress. A caveat says "does not".

### 8.9 One hierarchy of buttons

Each surface has one filled primary button. A secondary button has an outline. A tertiary button
is a ghost. The frame uses no native control, and it uses one tab component. On the menu, the
primary button is "New design".

"New design" opens a window over the start page, and nothing exists before "Create". The window
has the title, with a drawn name and the dice, and the places where the design can be kept.
`/designs/new` is the start page with this window open.

### 8.10 One name for each thing

The "On screen" column of `GLOSSARY.md` wins over each other name. A thing that the frame shows
has a row there before the frame shows it.

### 8.11 A scenario row shows its system

A row in the list of scenarios shows the system that the scenario opens with. It draws one disc for
each node of the starter, in the order that the starter lists them. A disc has the colour of the
category and the mark of the type, as the crest of a card has on the board. Under the discs, the
row gives the number of nodes.

A scenario with no starter shows one disc, the client, and the sentence "Starts with only the
client: you build the rest." The discs are a picture. A screen reader reads the names of the
components in one sentence and skips the discs.

### 8.12 A figure with no value

A figure with no value, or with no room for its words, shows a muted "—". Its full words are its
name for a screen reader and its hover text. A "0" that means "nothing" never shows.

A node that gets traffic and answers none of it has no answered requests. Its utilisation, p50, p99,
call wait and queue time then have no value. The card on the board, the Now row of the health
card and the inspector show a muted "—" for each. The name of the Now row is "Down, no utilisation
to show". Offered, Errors and the Cost in Fleet keep their figures.

A node that gets no traffic keeps its
figures too. A fleet with a scaler at zero replicas keeps its figures, because the scaler runs a
replica that answers.

### 8.13 Two kinds of menu

A menu chooses one of several, or it does something. `ChooseMenu` and `ActionMenu` in
`src/components/ui` are the two kinds, and every menu of the frame is one of them. The two
kinds share the popup, the entry, the sizes and the grounds:

- The popup is as wide as its content. It is not narrower than its trigger, and not wider than
  288 px. It opens under its trigger, and its left edge is on the left edge of the trigger.
- An entry has a name at 14 px and at most one line under it, at 12 px and quiet. The line is
  the description of the entry, not a part of its name. An entry is 32 px high, or 48 px with a
  line. There are 2 px between two entries, so that two grounds do not touch.
- The pointer and the keyboard give an entry half of the accent ground. After a key, the entry
  also has a thin ring. A pointer move removes the ring.
- Escape, a press outside or a choice closes the menu, and the focus goes back to the trigger.
- A line between two entries separates two groups.
- A note can come last, behind a line, at 12 px and quiet. It is the description of the menu.

Each kind also has one part that the other does not have:

- `ChooseMenu` shows the current entry. Its ground is the accent ground, and its name is in
  `--current-choice`, the cyan of a selected node. When the pointer or the keyboard is on the
  current entry, a thin ring shows it. What the model does not count goes in the note, and never
  under an entry.
- `ActionMenu` has an icon on all of its entries or on none, and the keys at the right. The one
  action that deletes comes last, behind a line, in red. `ActionContextMenu` is the same menu,
  opened by a right click on an area.

Tabs and the segmented control are not lists, but they show the current one in the same colour.
The line under the active tab is in `--current-choice`. The chosen segment has a 1 px frame in
that colour, inside its edge. The name stays in the colour of the text. The focus ring stays
outside the segment, so that a focused segment and a chosen segment look different. The tabs of
the legend have the shape of the segmented control, and they use the same classes.

Two lists keep their own shape. "Add a component" is a window with a search field, and the icon
of each entry is the component. The branch list is in the repository panel, and each row has a
second button that deletes the branch. Both lists use the sizes, the grounds and the sign of the
current entry. "Where it comes from" and the places for a new design are not menus, but they show
their current one with the same sign.

Rule `BD006` in `scripts/check-code-style.ts` refuses an import of the Base UI menu, select and
context menu parts outside `src/components/ui`. Thus a third kind of menu cannot start in a
feature.
