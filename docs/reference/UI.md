# The visual language

**Canonical for how KZKT looks and how its frame behaves.** The ADRs and `ROADMAP.md` are
canonical for what the product is and why; this is canonical for the surface. Where this and an
ADR disagree, this one is right about pixels and the ADR is right about strategy.

It exists because the direction was real and filed in four places at once: an art-direction
section inside the system design doc, the live rules in `CLAUDE.md`, the palette in
`globals.css` and `colours.ts`, and a per-feature decision in whichever milestone made it.
That is survivable until one of them goes stale — which is exactly what happened, see §1.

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

Two consequences worth knowing before proposing board work, both from `CLAUDE.md`:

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
| The frame        | React, shadcn `base-nova`  | Inspector, panels, findings, header                |
| The bottom panel | Tabs over the board's foot | Overlays the canvas; never takes its height        |
| The inspector    | Right, over the board      | Overlays the canvas; never takes its width         |

**No HTML over the canvas**, with one exception and a test it has to pass. A per-node HTML
overlay was built and removed: anything anchored to a world position re-renders on every
camera change, so panning re-rendered N React subtrees per `pointermove` while the board was
redrawing a dirty set. A hover panel naming a Pixi-drawn mark qualifies because it breaks
none of the three things that killed the overlay — one element rather than N, anchored to a
SCREEN point captured on hover, and alive only while hovering, which is never while the
camera moves. `canvas/hover-panel.tsx` is the shape; the test is the rule.

**The narrowest supported width is 1,024 px.** The product owner set it on 2026-12-10. At that
width the header keeps its controls on screen, and the design title stays centred on the bar. A
title that is too long ends in an ellipsis before the controls. The browser tab and the hover
text show it in full. `tests/journeys/t1-a-design-with-no-account.spec.ts` checks the header at
1,024 px.

**Both panels overlay rather than resize.** A width or height change resizes the Pixi
surface and redraws every node, and until the surface catches up the grid stops where the
old edge was. A panel that never takes the space cannot leave a hole in it.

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
`tests/clearance.test.ts` now pins the shipped corpus against the rule so the next extent
change cannot do that silently.

**What the face carries.**

| Part              | Says                                    | Costs a figure slot |
| ----------------- | --------------------------------------- | ------------------- |
| Crest             | what kind of thing this is              | no                  |
| Title strip       | which one it is                         | no                  |
| Meter             | load against capacity, as a fill        | no                  |
| Status            | shares the row of the figure that IS it | no                  |
| Finding marks     | below the card, as now                  | no                  |
| Three figure rows | the mechanism                           | yes                 |

The reading beside the meter gives the offered rate against the rate that the node can take at
today's mix of reads and writes. That is the capacity that the fill uses. A store that charges its
writes shows less than its replicas times their rate.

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
figure at all. `STATUS_SHARES` in `node-figures.ts` is the table, and it is total over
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

**The badge row writes the status word** _(2026-12-12)_. This makes the cost of 2026-09-07
smaller. The status badge draws its word beside its disc, for example "failing" or "pool
exhausted", so a red card at a low usage says why. The body keeps its three figures. A
status that the body writes, `saturated` in the usage row, gets no word in the badge row, so
the card says it one time (`toBadgeRowShape`).

The discs in a group are at one fixed pitch and do not touch. Before, they overlapped, and two
marks with the same glyph, a failing status and its errors, read as one mark "××". The
widest row, a finding and the errors before a full pool's word, stays inside the width of
the card. The word is hidden at the zoom where the figures are hidden
(`node-frame.ts`, `STATUS_WORD`).

**The figures, by kind.** A figure that resolves to nothing draws no row, which `buildBodyRows`
already does, so an unsharded store shows two figures rather than a dash. The card shows the
count of replicas, then the first three figures of its kind that resolve
(`src/board/node-figures.ts`, `FIGURES`).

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
with an ellipsis: that is what fits beside the label, measured on the board.

**Four category hues, not fifteen and not seven.** Kind colour only works if it is never
mistaken for health, so the category hues sit at lower chroma than any status mark and none
of them is green, amber, orange or red. Compute, storage, async, traffic-and-edge. Fifteen
component hues is not a palette; category is what predicts behaviour, which is what a glance
should answer. `--status-down` is the one to watch, since violet and the storage mauve are
the closest pair.

**Four category hues, keyed on `ComponentDefinition.category`** — which tightened from a
free `z.string()` to an enum on 2026-09-09 and cost no registry edit, because all nineteen
components already declared exactly these four. A typo'd category used to become a component
with no colour and no complaint; it is a load error a contributor sees now. It caught two
invalid test fixtures on its first run, one of them a deliberately-broken component that was
broken in a second, accidental way that masked the defect it exists to test.

**What the crest costs the renderer**, all three named rather than discovered:

- **Picking.** The crest is drawn ink outside `getCardBounds`, and a 58-unit mark is the most
  obvious thing on the card to aim at — so it has to be hittable. It does NOT need a union
  hit area: one rectangle grown upward covers it, because a crest needs no `Hovered` kind of
  its own. What it does do is **cover the top port anchor**, which sits at the middle of the
  top edge; with two edges on that side the slots at ±24 are still under it, and the picker
  checks ports first. **Accepted: the crest wins and the top dots are decorative under it**
  _(decided 2026-09-07)_, against moving the crest off centre or pushing the top slots
  outside it. The honest cost is the one `CLAUDE.md`'s arrowhead entry names — a target the
  eye cannot find is a target that does not exist — so the top side is a worse place to aim
  than the other three.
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

---

## 4. Motion

Motion is the compensation for the flat camera, and it is spent on flow rather than on
decoration:

- **Dash trains along edges**, travelling source → target. Speed is constant; it carried the
  rate once and could not — past a fraction of a period per frame the pattern aliases
  backwards.
- **Edge width is the rate**, on a log ramp. Width has no aliasing cliff, which is why the
  rate lives there and not in speed.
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

**Take: the mode concept itself.** The same selection means different things in Object Mode
and Edit Mode, and the header says which you are in. Sub-modes inside a mode — vertex, edge,
face — rather than a flat list of tools.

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
in one undo, and `PLACEMENT.md` N3 holds the story. The case is common — putting a cache between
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
forbids, so a questionable topology gets a rule finding rather than a hard stop. The COLOUR is
takeable; the refusal is not.

**Licence:** GPL. Direction only; no code.

### VS Code — the frame

**Take:** the frame is largely this already, and deliberately. A bottom panel with tabs
(Problems / Output ↔ Issues / History), a status bar carrying the branch and the error and
warning counts, a palette on `Cmd+Shift+P`, which lists components. The Problems panel's grouping by subject
with a severity glyph and a jump to the source is exactly what the findings list does.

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
nagging `docs/evidence/design-doc.md` rules out — a finding states a fact and offers a repair, and says
nothing when there is nothing wrong.

**Licence:** commercial. Direction only.

### Factorio — readable flow, and manual override of a router

**Take:** throughput legible from the drawing itself. Belts show their contents and their
backpressure, so a bottleneck is visible before any number is read — the same instinct as
the dash trains and width-by-rate here. The alt-mode overlay, which stamps every machine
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

**Two modes, and the simulation runs in both.** Inspired by Blender, where the same selection
means something different depending on the mode you are in, and the header always says which.

| Mode       | What a click is for                           | What recedes           |
| ---------- | --------------------------------------------- | ---------------------- |
| **Layout** | Arranging: place, connect, move, group, route | The inspector's fields |
| **Edit**   | Tuning: the numbers on a node or an edge      | The placement controls |

The test a mode has to pass is that **the same click means something different in each**. A
mode that only moves focus between panels is a preference wearing a costume, and would be
better as a preference. Layout and Edit pass it: in one a click picks up a thing, in the
other it picks a field, and the board becomes an index into the panel.

### Two things that were proposed and are not here

**Simulation is not a mode.** It was the third of the original three and it dissolved rather
than being rejected: the simulation controls are present in every mode, so "focused on the
simulation controls" is not a state anybody is in or out of. A mode whose distinguishing
feature is available in all the others is not distinguishing anything.

**Nothing auto-pauses.** The first sketch had Layout and Edit pausing the running
simulation, on Blender's model where playback stops when you enter Edit Mode. It is dropped,
and the reason is worth keeping: this product's whole claim is that you change something and
watch what happens. The solve is pure and instant, so a design edited while the traffic runs
answers immediately — pausing on the way in would take away the feedback that is the point of
having a board at all.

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

The naming hazard this section used to guard against goes with it: there is now one thing
called a mode, at one scale.

### Where the switch lives, and its keys

**A segmented control at the far left of the traffic bar** — the row directly above the
board, which is where Blender puts its mode selector: first in reading order, before
everything it governs. Two segments both visible, rather than a dropdown that hides one of
two behind a click. `SegmentedControl` already exists and already argues in its own docstring
why it is a radio group rather than a toggle group.

**`1` selects Layout and `2` selects Edit.** Direct selection rather than one key that
toggles: it is Blender's own vocabulary for picking a sub-mode, it survives a third mode if
one ever appears, and a toggle has a state the user has to track where a direct key does
not. The digits are printed on the segments, which is the half that makes a key learnable —
Blender's dropdown does the same job.

**Not `Tab`, and that is a constraint rather than a preference.** In a browser `Tab` is focus
traversal; taking it breaks keyboard navigation, and the story suite runs axe at
`test: "error"`. Blender is not in a browser and can afford it.

### Both modes have the palette, and using it opens Layout

A mode must not gate a capability — that is the same shape as the "configure before you can
run" step this project rules out, and somebody in Edit who wants one more node should not
have to know about modes to get it.

Arming a component moves you to Layout rather than placing it from Edit, which keeps the
invariant rather than breaking it: by the time a ghost is following the pointer you ARE
arranging, so the click that puts it down means what Layout says a click means. The cost is
one jarring moment — a pinned inspector un-pins — and that is worth less than a shortcut
that does nothing in half the app.

### Asking for something Layout owns moves you there

The palette establishes it: **a mode must not gate a capability.** Arming a component
from Edit moves you to Layout and carries it, rather than refusing.

Route-editing was the second thing to follow this rule and it learned it the hard way.
Pressing Enter on a selected edge in Edit set the route open and drew nothing, because
the controls it opens are geometry — a silent no-op, which is the one answer a key must
never give. The fix was to switch to Layout first; the sub-mode has since gone entirely,
so what is left is the lesson rather than a second example.

The general rule: **Edit takes away gestures, never capabilities.** A drag that would
move something is refused, because that is what Edit is for. A request for a Layout tool
is granted by going there — the mode is a consequence of what you are doing, not a gate
on what you can do.

### Edit keeps the board, live and fully lit

Dimming it fails the same test that killed the auto-pause. Edit is where somebody changes a
service time and wants to see what happens, and the board is where "what happens" is visible:
the card's figures, the edge widths, a finding appearing. A dimmed board hides the feedback
that makes the edit worth making.

What changes instead is what earns Edit its keep: **the board is read-only as GEOMETRY and
live as an INSTRUMENT.** Nodes do not drag, edges do not reconnect or reroute, and the
inspector is pinned open rather than following the selection. A click picks a subject to
tune instead of picking a thing up — the sharp difference the mode test demands — and it
ends the standing annoyance of nudging a node when you meant to click it.

Layout is the exact mirror: geometry live, inspector receding to selection-driven, palette
prominent. Panning, zooming and the replica stepper work in both, because looking is not
arranging and a replica count is a value rather than a position.

### Not yet decided

- Whether Layout should also freeze the things Edit owns, mirroring the other way. Today it
  does not: every field the inspector shows is editable in both, and only geometry is gated.
  The asymmetry may be right — a number is a smaller commitment than a position — but it has
  not been argued.
- Whether a mode belongs to the user or the document. It is stored nowhere today: the board
  opens in Layout on each load, and only the two panel states persist (`localStorage`). The
  reading is that a mode is a way of working rather than a property of a design.
