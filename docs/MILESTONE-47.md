# Milestone 47 — a palette you summon, and a component that says what it is

**Built 2026-09-04. Closed 2026-09-04.** Five commits. Two features that look like one
control: a second way to get a node onto the board, and the first surface anywhere that
shows what a component says about itself before you commit to it.

`ROADMAP.md` has locked drag-from-port as the primary affordance since Phase 3, "with `/`
as the keyboard route". The gesture is untouched — it is fast, contextual, and creates the
edge in the same motion. The keyboard route was never built, and the board bound two keys,
neither of them slash.

---

## 1. What shipped

| Commit    | Subject                                                     |
| --------- | ----------------------------------------------------------- |
| `7d24f08` | the command primitives, vendored and adapted in four places |
| `dccf88e` | a ghost button shows its pressed state                      |
| `e82d276` | place a component from a palette                            |
| `15e7287` | rank the insertion menu by what you have used               |
| `8461bbe` | a component's own words, at the foot of the palette         |

⌘⇧P opens it, or **Add node** in the board's context menu. `⏎` places at the camera focus
and dismisses, `⇧⏎` stars the row under the pointer, `⌥S` shows only
the starred, `Backspace` on an empty field leaves that scope, `Esc` closes.

---

## 2. The constraint, because it shaped every other decision

A `cmdk` row is `role="option"` inside a `role="listbox"`, and both roles are written AFTER
the caller's props are spread, so neither can be overridden. **A listbox may contain no
focusable element anywhere.** Three shapes were built and all three failed the story
suite's axe pass, each on a different rule:

| Shape                           | Rule it failed                                                        |
| ------------------------------- | --------------------------------------------------------------------- |
| a star `<button>` in the row    | `nested-interactive` — interactive controls must not be nested        |
| the button beside the row       | `aria-required-children` — element has children which are not allowed |
| `aria-hidden` + `tabIndex={-1}` | `nested-interactive` again — axe counts focusable, not tabbable       |

That last one is the part worth carrying forward. `tabindex="-1"` removes an element from
the tab order and **not** from `nested-interactive`: axe asks whether a descendant is
focusable, and a programmatically focusable button is. There is no way to hide a control
inside an option.

So starring became a key, and the star became a MARK — an `<svg>`, which is legal inside an
option, and which is what `CommandItem` itself renders for `data-checked`. The mark is
outlined and grey; the toggle that changes what is listed is filled and amber. **Solid is
the control, outline is the mark.**

---

## 3. Summoned, not docked — and the decision it reverses

The palette was a panel pinned to the board's bottom-left first, and rows were drag
sources: a drop landed exactly where you released it. That was an explicit product
decision, and it is reversed here.

A docked catalogue covers a corner of the thing it adds to, permanently, and a panel that
is always up is a panel you stop seeing. Summoned costs nothing at rest. A node lands at
the **camera focus** — the world point under the middle of the viewport — so it arrives
where the reader is already looking, and the dialog dismisses on the way.

**What that cost is stated rather than hidden: drop-at-the-pointer is gone.** A modal
cannot be dragged out of, so `palette-drag.ts` and the board's `dragover`/`drop` handler
went with the dock rather than being left as machinery nothing can reach. Placement by
pointer now exists only on the port-drag path, which is also the path that knows where the
edge should go. If it comes back, it comes back as a non-modal variant — the artifact that
scoped this records the shape.

---

## 4. The keys, and why they stopped being letters

The first spelling was `⌥Q` to favourite and `⌥F` to filter, and it was wrong twice over:
two keys one letter apart, with the obvious mnemonic for "favourite" sitting on the action
that is not it. `⌥F`/`⌥S` was no better — still two letters, still confusable.

The fix was to stop picking letters. The two things you can do to a highlighted row are
the key that already acts on one, and a modifier on it:

| Key  | Does     | Precedent                       |
| ---- | -------- | ------------------------------- |
| `⏎`  | place it | the list's primary action       |
| `⇧⏎` | star it  | a variant of the primary action |

Arrows were never available: `cmdk` binds `⌘↓`/`⌘↑` to first and last item and `⌥↓`/`⌥↑`
to jump between groups. `⌥S` — the one remaining letter, and now uncontested — shows only
the starred.

**Two traps, both worth knowing.**

`cmdk` handles `Enter` on its root and **does not check `shiftKey`** — it prevents the
default and selects whatever is highlighted, regardless of modifier. So `⇧⏎` is
bound on the INPUT, which is a descendant, and `stopPropagation` is what stops one
keystroke both starring a component and placing it.

And on macOS `⌥`+letter delivers a different `key`: `⌥S` is `"ß"`, `⌥Q` is `"œ"`, and
`⌥E`/`⌥I`/`⌥U`/`⌥N` are dead keys that begin an accent composition. Everything here reads
`event.code`, the same trap `keyboard-controls.ts` already records for `⌘⇧P`.

**There is no bare `Q` or `S`.** The dialog focuses its search field on open and never lets
go — the field is the only focusable thing in it, and choosing a row dismisses rather than
moving focus. An unmodified letter there is not a shortcut with a fallback, it is a
character somebody is typing.

---

## 5. `Starred`, not `Favourites`

Three reasons, in the order they matter:

1. **The word should name the mark.** There is no "favourite" glyph. The UI draws a star,
   so `Starred` + ★ is one concept with one name; `Favourites` + ★ makes a reader learn a
   mapping.
2. **No spelling fork.** This codebase is en-GB throughout, so it would have been
   `favourite` in every string, identifier and storage key, forever.
3. **It freed the letter.** Under `Favourites`, `F` wanted to mean both favourite and
   filter. Under `Starred`, starring wants no letter at all and `S` is uncontested.

The `localStorage` key moved from `kzkt.palette.favourites` to `kzkt.palette.starred`.
Nothing is released, so that cost nothing; after a release it is a migration.

---

## 6. The brief

`summary`, `caveats` and a cited `capacity` have been in the registry for all nineteen
components since they were written, and were readable in **no surface at all**. You chose a
component by its name and found out what it does by placing it and reading the inspector.

It is a pane beside the list, always there, with nothing to press.

**Two shapes were built before that one, and each lost for a reason worth keeping.** First a
strip at the foot of the dialog: two lines standing — the sharpest caveat and the figures —
with the rest behind `⌥⏎`. That is the shape the scoping artifact picked, and it was wrong
twice. The strip takes height from the list it sits under, which is the space the palette
exists to show. And **a toggle makes a reader ask for something they wanted by default** —
the detail is not an advanced view, it is the reason to read a catalogue at all.

Ruling out vertical cost and ruling out a toggle leaves horizontal and always-on, which is
the pane. The dialog is `44rem` instead of `28rem` for it, taken knowingly: reading is what
the pane is for.

Inside it, the prose scrolls and **the figures do not**. A component with four caveats would
otherwise push its own numbers out of the pane, and the numbers are the half a reader came
to compare. The pane keeps its width with nothing highlighted, and `Command` keeps a fixed
height, so neither the box nor the column ever resizes under the cursor.

`⌥⏎` is gone with the toggle, and the key family is `⏎` place, `⇧⏎` star, `⌥S` starred.

The tier mark is `ConfidenceMark`, the same one the inspector uses, so a `rule_of_thumb`
throughput reads as one here too. The pane is `aria-live="polite"` and outside the listbox,
so what it holds is announced as the highlight moves without the row's own name being
rewritten under it.

## 7. The insertion menu ranks by what you have used

`accepts` is the registry's opinion about what connects to what: a good default, and a fixed
one. A count of your own insertions from this archetype is better the moment there is one,
and empty on a first run — which is exactly when `accepts` is the only thing worth having.

Keyed on the **source archetype** rather than the source node, and that is the whole of what
makes it useful: a node id is unique to one design, so counting against it would learn
nothing that transfers. "What usually follows a service" is a habit, and it is the same
habit in every design somebody opens.

It ranks and never filters, so **invariant 7 holds as it always did**. Used components are
lifted out of both lists rather than left to appear twice — a menu listing one component in
two places has told somebody there are two of them.

---

## 8. Six defects the tests could not see

Every one was found by opening the app and looking, which is the lesson `docs/MILESTONE-40.md`
already records. Each now has a test that fails without the fix.

**Every command row looked selected.** shadcn ships `data-selected:bg-muted` on
`CommandItem`. In Tailwind v4 the bare `data-selected:` variant matches on the **attribute
being present**, and `cmdk` writes `data-selected="false"` on every row it is not on — so
the highlight applied to all nineteen. The attribute was correct the whole time and the
paint was not, which is why the story asserts the computed colours DIFFER rather than
asserting the attribute. `bg-muted` became `bg-accent` at the same time: `--muted` is eight
points off `--popover` in every channel.

Tailwind's `aria-*` variants do not have this problem — they match on the value — which is
why `aria-pressed:bg-muted` on the ghost button is safe.

**Sixteen pixels of dead space on every row.** `CommandItem` always renders a `CheckIcon`,
shown only when the caller sets `data-checked`. Nothing here does, and it is `ml-auto`, so
it took the right end of all nineteen rows and pushed the star out of line with the toggle
above it.

**A width that was silently ignored.** `DialogContent` caps itself at `sm:max-w-sm`, so the
palette's `w-[28rem]` never applied above that breakpoint — it had been 24rem the whole
time. Invisible until the pane landed beside the list and squeezed every name to "API
Gat…". A width and a `sm:max-w` are both needed.

**A scrolling region no keyboard could reach.** The pane's prose scrolls and holds nothing
focusable, which axe refuses as `scrollable-region-focusable` — correctly: a region somebody
can only reach with a wheel is a region a keyboard cannot read. It carries `tabIndex={0}`
and a `role="group"` named after the component, since a focusable `div` with no role is an
anonymous stop in the tab order.

**Opening the palette focused the star.** Adding a title row above the field made the toggle
the first focusable element in the dialog, so everything typed went nowhere. Fixed, then
re-broken when the title was removed and `autoFocus` looked redundant: the input IS first
now, but the dialog's own initial focus lands a tick later, and every palette key is bound
to that field. It passed by hand and failed in the suite.

**A count that answered a question nobody asked.** The badge in the field read `19` with one
row on screen. It reads `cmdk`'s filtered count now.

---

## 9. What is open

- **Drop-at-the-pointer**, if the modal turns out to be the wrong trade. It needs a
  non-modal variant, not a re-introduction of the dock.
- **The pane is `hidden` below `md`.** A narrow viewport gets the list and no detail, rather
  than a squeezed list — the palette's own job wins. Nothing yet says so on screen.
- **A second toggle** would earn `aria-pressed` on the `outline` and `secondary` button
  variants; only `ghost` has it.
- **`ImportForm.stories.tsx` is flaky** — two failures in one run, green in the three
  after. Nothing in this phase touches it.
