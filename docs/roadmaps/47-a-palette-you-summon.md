# Phase 47 — a palette you summon, and a component's summary

**Status:** closed 2026-09-04. Five commits.

Two features that look like one control. The first is a second way to get a node onto the
board. The second is the first surface that shows a component's `summary`, `caveats` and
cited `capacity` before you place it.

## Why now

`ROADMAP.md` locked drag-from-port as the primary affordance at Phase 3, "with `/` as the
keyboard route". The gesture is untouched — it is fast, it is contextual, and it creates
the edge in one motion. The keyboard route was never built, and the board bound two keys,
neither of them slash.

## 1. What shipped

| Commit    | Subject                                                     |
| --------- | ----------------------------------------------------------- |
| `7d24f08` | the command primitives, vendored and adapted in four places |
| `dccf88e` | a ghost button shows its pressed state                      |
| `e82d276` | place a component from a palette                            |
| `15e7287` | rank the insertion menu by what you have used               |
| `8461bbe` | a component's own words, at the foot of the palette         |

⌘⇧P opens it, or **Add node** in the board's context menu. `⏎` places at the camera focus
and dismisses. `⇧⏎` stars the row under the pointer. `⌥S` shows only the starred.
`Backspace` on an empty field leaves that scope, and `Esc` closes.

## 2. The listbox constraint: no focusable element inside an option

A `cmdk` row is `role="option"` inside a `role="listbox"`. `cmdk` writes both roles after
it spreads the caller's props, so the caller cannot override either one. **A listbox must
contain no focusable element.**

We built three shapes. The story suite's axe pass refused all three, each on a different
rule:

| Shape                           | Rule it failed                                                        |
| ------------------------------- | --------------------------------------------------------------------- |
| a star `<button>` in the row    | `nested-interactive` — interactive controls must not be nested        |
| the button beside the row       | `aria-required-children` — element has children which are not allowed |
| `aria-hidden` + `tabIndex={-1}` | `nested-interactive` again — axe counts focusable, not tabbable       |

The third result is the one to remember. `tabindex="-1"` removes an element from the tab
order. It does not remove that element from `nested-interactive`. Axe asks whether a
descendant is focusable, not whether it is tabbable, and a button with `tabindex="-1"` is
still focusable. **You cannot hide a control inside an option.**

The star action therefore moved to a key. The star itself became a mark: an `<svg>`, which
is legal inside an option, and the element `CommandItem` already renders for
`data-checked`. The mark is a grey outline. The toggle that changes the list is a solid
amber star. **Solid is the control. Outline is the mark.**

## 3. Summoned, not docked — and the decision it reverses

The palette was a panel pinned to the board's bottom-left first, and each row was a drag
source, so a drop landed exactly where you released it. That was an explicit product
decision, and this phase reverses it.

A docked catalogue covers a corner of the thing it adds to, permanently, and a panel that
is always up is a panel you stop seeing. A summoned one costs nothing at rest. A node
lands at the **camera focus** — the world point under the middle of the viewport — so it
arrives where the reader already looks, and the dialog dismisses on the way.

**The cost is stated rather than hidden: drop-at-the-pointer is gone.** You cannot drag out
of a modal, so `palette-drag.ts` and the board's `dragover` and `drop` handlers went with
the dock. Machinery nothing can reach is worse than no machinery. Placement by pointer now
exists only on the port-drag path, which is also the path that knows where the edge should
go. If it returns, it returns as a non-modal variant.

## 4. The keys, and why they stopped being letters

The first spelling was `⌥Q` to favourite and `⌥F` to filter. It was wrong twice: two keys
one letter apart, and the obvious mnemonic for "favourite" sat on the action that is not
it. `⌥F` and `⌥S` was no better — still two letters, still confusable.

The repair was to stop picking letters. A highlighted row takes two actions, so use the key
that already acts on one, and a modifier on it:

| Key  | Does     | Precedent                       |
| ---- | -------- | ------------------------------- |
| `⏎`  | place it | the list's primary action       |
| `⇧⏎` | star it  | a variant of the primary action |

Arrows were never available. `cmdk` binds `⌘↓` and `⌘↑` to the first and last item, and
`⌥↓` and `⌥↑` jump between groups. `⌥S` is the one remaining letter, it is now uncontested,
and it shows only the starred.

**Two traps, both worth knowing.**

`cmdk` handles `Enter` on its root and **does not check `shiftKey`**. It prevents the
default and selects whatever is highlighted, whatever the modifier. So `⇧⏎` is bound on the
INPUT, which is a descendant, and `stopPropagation` is what stops one keystroke from both
starring a component and placing it.

On macOS, `⌥` plus a letter delivers a different `key`. `⌥S` is `"ß"`, `⌥Q` is `"œ"`, and
`⌥E`, `⌥I`, `⌥U` and `⌥N` are dead keys that start an accent composition. Everything here
reads `event.code`, which is the trap `keyboard-controls.ts` already records for `⌘⇧P`.

**There is no bare `Q` or `S`.** The dialog focuses its search field on open and never
releases it. The field is the only focusable thing in the dialog, and choosing a row
dismisses rather than moves focus. An unmodified letter there is not a shortcut with a
fallback. It is a character somebody is typing.

## 5. `Starred`, not `Favourites`

Three reasons, in the order they matter:

1. **The word names the mark.** There is no "favourite" glyph. The interface draws a star,
   so `Starred` and ★ are one concept with one name. `Favourites` and ★ makes a reader
   learn a mapping.
2. **No spelling fork.** This codebase is en-GB throughout, so it would have been
   `favourite` in every string, identifier and storage key, forever.
3. **It freed the letter.** Under `Favourites`, `F` wanted to mean both favourite and
   filter. Under `Starred`, starring wants no letter at all, and `S` is uncontested.

The `localStorage` key moved from `kzkt.palette.favourites` to `kzkt.palette.starred`.
Nothing is released, so that cost nothing. After a release it is a migration.

## 6. The brief: three registry fields that were readable nowhere

`summary`, `caveats` and a cited `capacity` have been in the registry for all nineteen
components since somebody wrote them, and no surface showed them. You chose a component by
its name. You learnt what it does by placing it and reading the inspector.

**The palette does not show them. The inspector does.**

We built four shapes inside the palette first, and each one lost to a rule the next had to
keep:

| Shape                               | Lost to                                                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| a strip at the foot, `⌥⏎` to expand | it took height from the nineteen rows the palette exists to show — and **a toggle makes a reader ask for something they wanted by default** |
| a column inside the dialog          | fixed both, and cost `44rem` — a document window for a control whose job is to place a node in two seconds                                  |
| the same column at 50/50            | better proportions, same objection                                                                                                          |
| a card floating beside the dialog   | costs the palette nothing and reads as a second surface with no home                                                                        |

All four share one factor: a paragraph of prose beside a two-second picker. A fifth
arrangement was not the repair.

**The inspector already is the surface for "what is this thing".** It has the room, it has
the reader's attention when they care, and it states a figure the one way `Reading` states
figures. So the palette says which catalogue entry it points at — `previewedComponent` on
the interaction store — and `inspector/component-panel.tsx` says what one IS. That branch
wins over the selection while the palette is open, because the palette is a dialog over
everything, and the selection behind it is not what the reader looks at.

The sidebar opens for it too. `SelectionDrivenSidebar` opened on a selection. It opens on a
SUBJECT now, and a highlighted catalogue entry is one. A panel that stayed shut through the
palette would put a component's caveats behind a control nobody opens mid-flow.

`PalettePreview` draws nothing. It exists because `useCommandState` only works inside
`Command`, and it clears the field on unmount, so closing the palette hands the panel back
to whatever was selected behind it.

The tier mark is `ConfidenceMark`, the same one the node panel uses, so a `rule_of_thumb`
throughput reads as one in both places. The pane is `aria-live="polite"` and sits outside
the listbox, so a screen reader announces what it holds as the highlight moves, and nothing
rewrites the row's own name under it.

`⌥⏎` went with the toggle. The key family is `⏎` to place, `⇧⏎` to star, `⌥S` for starred.

## 7. The insertion menu ranks by what you have used

`accepts` is the registry's opinion about what connects to what: a good default, and a
fixed one. A count of your own insertions from this archetype is better the moment there is
one, and it is empty on a first run — which is exactly when `accepts` is the only thing
worth having.

It keys on the **source archetype** rather than the source node, and that is the whole of
what makes it useful. A node id is unique to one design, so a count against it learns
nothing that transfers. "What usually follows a service" is a habit, and it is the same
habit in every design somebody opens.

It ranks and never filters, so **invariant 7 holds as it always did**. Used components lift
out of both lists rather than appear twice. A menu that lists one component in two places
has told somebody there are two of them.

## 8. Six defects the tests could not see

Somebody found every one by opening the app and looking, which is the lesson
`docs/roadmaps/40-propose-from-the-canvas.md` already records. Each one now has a test that fails without the fix.

**Every command row looked selected.** shadcn ships `data-selected:bg-muted` on
`CommandItem`. In Tailwind v4 the bare `data-selected:` variant matches on the **attribute
being present**, and `cmdk` writes `data-selected="false"` on every row it is not on, so
the highlight applied to all nineteen. The attribute was correct the whole time and the
paint was not, which is why the story asserts that the computed colours DIFFER rather than
asserting the attribute. `bg-muted` became `bg-accent` at the same time: `--muted` is eight
points off `--popover` in every channel.

Tailwind's `aria-*` variants do not have this problem, because they match on the value.
That is why `aria-pressed:bg-muted` on the ghost button is safe.

**Sixteen pixels of dead space on every row.** `CommandItem` always renders a `CheckIcon`
and shows it only when the caller sets `data-checked`. Nothing here does, and the icon is
`ml-auto`, so it took the right end of all nineteen rows and pushed the star out of line
with the toggle above it.

**A width that was silently ignored.** `DialogContent` caps itself at `sm:max-w-sm`, so the
palette's `w-[28rem]` never applied above that breakpoint. It had been 24rem the whole
time. The defect was invisible until the pane landed beside the list and squeezed every
name to "API Gat…". A width and a `sm:max-w` are both necessary.

**A scrolling region no keyboard could reach.** The pane's prose scrolls and holds nothing
focusable, which axe refuses as `scrollable-region-focusable` — correctly, because a region
somebody can reach only with a wheel is a region a keyboard cannot read. It carries
`tabIndex={0}` and a `role="group"` named after the component, since a focusable `div` with
no role is an anonymous stop in the tab order.

**Opening the palette focused the star.** A title row above the field made the toggle the
first focusable element in the dialog, so everything typed went nowhere. We fixed it, then
broke it again when the title went and `autoFocus` looked redundant. The input IS first
now, but the dialog's own initial focus lands a tick later, and every palette key binds to
that field. It passed by hand and failed in the suite.

**A count that answered a question nobody asked.** The badge in the field read `19` with
one row on screen. It reads `cmdk`'s filtered count now.

## 9. Placement mode: nothing is written until the click

Choosing a row ARMS placement rather than places anything. The component rides the cursor
as a ghost, the arrows nudge it, a click commits it and Escape abandons it — and **nothing
reaches the document until that click.** That is a rule the board did not have. A port drag
used to create its node the instant you let go, wherever you let go.

`Gesture` gains `placing`, the one kind that **outlives the pointer**. Every other kind is
held between a down and an up. Its `at` is a WORLD point of its own rather than a function
of the cursor, which is what makes the arrows possible at all: the pointer writes it on
move, an arrow offsets it, and both write the same field. It also means a pan slides the
board under a stationary ghost, so you can aim, bring the target into view, and commit.

**One gesture, three shapes.** An edge pulled out of a port and released over empty board
does not die. The gesture stands, the dangling line stays drawn, and the palette opens
ranked by that port's `accepts`, with what you have inserted from this archetype before.
Choosing an answer carries the edge along, so positioning the node drags the connection
with it, and the click writes the node and the edge as ONE batch. Half an insertion is not
a state anybody can reach, and one `⌘Z` takes both back.

Dismissing the palette abandons the edge that opened it, and that rule lives on the store
setter rather than in the dialog's `onOpenChange`. The palette closes three ways and only
two of them reach that callback. `placing` is untouched, because choosing a row sets that
gesture and THEN closes the palette. It is the one dismissal that is not an abandonment.

`InsertionMenu` is gone. Its two jobs were ranking by `accepts` and ranking by what you
have used, and the palette already did the second.

**`accepts` still ranks and never forbids.** The armed palette lists everything in two
groups, `Suggested` and `Everything else`, and both are selectable. A questionable topology
gets a rule finding, which is what invariant 7 has always said, rather than a row you
cannot click.

The headings say WHICH and the field says what FOR. They named the source component at
first — `Usually after App Server` — which made the pair long twice over and unbalanced
against its other half. The placeholder carries it now, once, where a reader already looks:
**Search to follow App Server**.

The ghost is the REAL node face at half alpha, because it is one more `RenderableNode`. The
card, the type icon, the label and the replica stack all draw from that list, so the ghost
shows the 192×120 footprint you commit to. `edgePath` routes the pending edge, which is the
same function every committed edge uses. It was a straight line for as long as it existed
only between a down and an up, and a preview shaped unlike the thing it previews is a
preview that lies about where the edge will go. It carries the ghost's alpha in
`--canvas-label-dim` rather than the canvas blue, and no flow dashes: nothing flows down a
connection that does not exist.

The arrows also nudge the SELECTION, which turns out to be the same gesture one step later.
`nodeDragCommands` is shared, so a node pushed by the keyboard and one dragged to the same
place land on coordinates that agree, and a burst of presses coalesces into one undo.

**Up was down for a round.** `projection.ts` maps world `y` to `centerY - …`, so the
board's axis runs the maths way, and a screen-space habit writes both keys inverted.
`tests/placement-gesture.test.ts` asserts it through the projector rather than against a
constant. What it pins is that a press of up moves the node up the screen.

## Still open

- **Drop-at-the-pointer**, if the modal turns out to be the wrong trade. It needs a
  non-modal variant, not a return of the dock.
- **The palette and the inspector can overlap on a narrow viewport.** The dialog is centred
  and the panel is a right sidebar, so on a wide screen they do not meet. Nobody has looked
  below `md`.
- **Sticky placement.** A modifier on the commit click would keep the mode armed for the
  next one, the way Figma and Illustrator do. Left out deliberately: nobody knows yet
  whether five nodes in a row is the common case or the imagined one, and it is cheap to
  add later and hard to remove once learnt.
- **A second toggle** would earn `aria-pressed` on the `outline` and `secondary` button
  variants. Only `ghost` has it.
- **`ImportForm.stories.tsx` is flaky** — two failures in one run, green in the three
  after. Nothing in this phase touches it.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 47 — a palette you summon, and a component's summary

Two features that look like one control. ⌘⇧P opens a catalogue over the middle of the board;
beside the list, always, is what the highlighted component says about itself.

The second one is the part I did not expect to be building. `summary`, `caveats` and a cited
`capacity` have been in the registry for all nineteen components since they were written —
authored prose, a "does NOT" list per component, throughput and latency and cost with a
confidence tier on each — and they were readable in **no surface at all**. You chose a
component by its name, placed it, and read the inspector to find out what you had done.

#### The constraint that decided everything

I wanted a star you could click on each row. You cannot have one, and the reason is worth
writing down because it took three attempts to believe.

A `cmdk` row is `role="option"` inside a `role="listbox"`, and both roles are written after
the caller's props are spread, so neither can be overridden. **A listbox may contain no
focusable element anywhere.** A button inside the row fails `nested-interactive`. Beside the
row, inside the list, it fails `aria-required-children` — "element has children which are not
allowed: button". And `aria-hidden` with `tabIndex={-1}` fails `nested-interactive` again,
because axe asks whether a descendant is FOCUSABLE and a `tabindex="-1"` button still is.
Each attempt was built, each was refused by the story suite's axe pass, and the third is the
one I would have shipped by hand: it looks hidden, it is not.

So starring became a key and the star became a mark — an `<svg>`, which is legal in an
option. The mark on a row is an outlined grey star; the toggle that changes what is listed is
a filled amber one. Solid is the control, outline is the mark.

#### Letters were the wrong kind of key

The first spelling was ⌥Q to favourite and ⌥F to filter. Then ⌥F to favourite and ⌥S to
filter. Both were two keys one letter apart, and the first had the obvious mnemonic for
"favourite" sitting on the action that is not it.

The fix was to stop picking letters. The things you do to a highlighted row are the key that
already acts on one, plus a modifier: ⏎ places, ⇧⏎ stars. Arrows were never available —
`cmdk` binds ⌘↓/⌘↑ to first and last and ⌥↓/⌥↑ to jump groups. ⌥S, the one remaining letter
and now uncontested, shows only the starred.

Two traps came with it. `cmdk` handles `Enter` on its root and does not check `shiftKey`, so
⇧⏎ is bound on the input — a descendant — and `stopPropagation` is what stops one keystroke
both starring a component and placing it. And on macOS ⌥+letter delivers a different `key`:
⌥S is "ß", ⌥Q is "œ", and ⌥E/⌥I/⌥U/⌥N are dead keys that begin an accent composition.
Everything reads `event.code`.

There is no bare Q or S either. The dialog focuses its search field on open and never lets
go, so an unmodified letter there is not a shortcut with a fallback — it is a character
somebody is typing.

#### Two shapes for the brief, and the objection that killed the first

The brief was a strip at the foot of the dialog first: two lines standing — the sharpest
caveat and the figures — with the rest behind ⌥⏎. That is what the scoping artifact chose,
and it was wrong on both counts it was chosen for. The strip takes height from the list the
palette exists to show. And **a toggle makes a reader ask for something they wanted by
default**: the detail is not an advanced view, it is the reason to read a catalogue.

Ruling out vertical cost and ruling out a toggle leaves horizontal and always-on. The dialog
is 44rem instead of 28rem, the pane sits beside the list, and there is no key for it. Inside
it the prose scrolls and the figures do not — a component with four caveats would otherwise
push its own numbers out of the pane, and the numbers are the half you came to compare.

#### What the tests could not see

Six, every one found by opening the app. Two are worth repeating.

**Every row in the list was painted as the highlighted one.** shadcn ships
`data-selected:bg-muted` on `CommandItem`. In Tailwind v4 the bare `data-selected:` variant
matches on the ATTRIBUTE BEING PRESENT, and `cmdk` writes `data-selected="false"` on every
row it is not on. The attribute was right the whole time and the paint was not — which is
why the story now asserts that the computed colours DIFFER rather than asserting the
attribute. Tailwind's `aria-*` variants match on the value, which is why `aria-pressed` on
the ghost button is safe. Same file, opposite rule.

**The dialog had been 24rem for the whole session.** `DialogContent` caps itself at
`sm:max-w-sm`, so `w-[28rem]` never applied. Invisible until the pane landed beside the list
and squeezed every component name to "API Gat…".

The others: sixteen pixels of dead space on every row from an always-rendered `CheckIcon`
nothing sets `data-checked` on; a palette that focused the star instead of the field, twice,
the second time because `autoFocus` looked redundant after the title came out; a count badge
reading 19 with one row on screen; and a story of mine that sampled a colour mid-`transition`
and compared it with itself.

Then a decision reversed on the record. The palette was docked to the board's corner first,
rows as drag sources, so a drop landed where you released it. A modal cannot be dragged out
of — so drop-at-the-pointer is gone, and the board's drop handler went with the dock rather
than being left as machinery nothing can reach.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 47 — a palette you summon, and a component's summary

**Built 2026-09-04. Closed 2026-09-04.** Full breakdown in `docs/roadmaps/47-a-palette-you-summon.md`. Five commits.
⌘⇧P opens a centred catalogue over the board; `⏎` places at the camera focus, `⇧⏎` stars the row
under the pointer, `⌥S` shows only the starred. Beside the list, always, is the first surface
anywhere that shows a component's `summary`, `caveats` and cited `capacity` — three fields that
have been in the registry for all nineteen components since they were written and were readable
nowhere.

**The insertion menu also learns.** A count of what has been inserted from each SOURCE ARCHETYPE
ranks above `accepts`, which is the registry's opinion about what connects to what — a good
default, and a fixed one. It ranks and never filters, so invariant 7 holds as it always did.

**One decision is reversed, and named rather than buried.** The palette was docked to the board's
corner first, with rows as drag sources, so a drop landed where you released it. Summoned costs
nothing at rest and a docked catalogue covers a corner permanently — but a modal cannot be dragged
out of, so **drop-at-the-pointer is gone** and the board's drop handler went with the dock.
Placement by pointer now exists only on the port-drag path, which is also the path that knows
where the edge should go.

**The shape was argued down twice by things that could not be argued with.** A star you can click
is impossible: a `cmdk` row is `role="option"` inside a `role="listbox"`, and three placements —
inside the row, beside it, and `aria-hidden` with `tabIndex={-1}` — each failed a different axe
rule. `tabindex="-1"` removes an element from the tab order and NOT from `nested-interactive`,
which is the part worth remembering. And the brief was a strip at the foot of the dialog with the
rest behind a key, until the two objections that killed it: the strip takes height from the list
the palette exists to show, and **a toggle makes a reader ask for something they wanted by
default.**

Six defects were found by opening the app, none of which a passing suite could see —
including shadcn's own `data-selected:` variant, which matches on the attribute BEING PRESENT
while `cmdk` writes `data-selected="false"` on every unselected row, so every row in the list was
painted as the highlighted one.

## The git-native arc — discovered 2026-08-19

The next major direction, scoped in one discovery session the day Phase 18 closed.
**`docs/evidence/git-native.md` is the record** — decisions, reasoning, rejected options, and a
provisional nine-slice sequence. The one-paragraph version:

Designs become files in the user's own GitHub/GitLab repo, and the forge's branches,
PRs and permissions are THE branches, PRs and permissions. The engine ships open
source as a CLI so `kzkt check` gates PRs in the user's CI with no server involved —
findings as CI is the wedge. Multiplayer, Redis, Postgres, Prisma and the magic link
are all deleted along the way: one concurrency model (git's), one durable home for a
design (its repo), a thin KV layer for tokens and caches. Deployment arrives at the
end of the arc as GitOps delegation — design change and manifest patch in one PR,
Argo/Flux converges — which is automatic deployment with zero credential custody.

Slices become numbered phases as each is scoped into a milestone doc.
