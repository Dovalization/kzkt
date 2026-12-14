# Phase 18 — Issues and Timeline, in a panel at the bottom

The findings list stops being a popover hanging off a header button and becomes an **Issues** tab
in a panel along the bottom of the board, beside **Timeline**. Rows group by the thing they are
about, state their claim in one line, and name the rule that made it.

## Status

**Closed 2026-08-19.** All five steps shipped. `pnpm check`, `pnpm test` (1378) and
`pnpm test:stories` (198) are green, and `FindingsSummary` is gone from the codebase.

Thirteen layouts were drawn and compared at true size before this one was picked; the artifact is
the record of what was rejected and why. The short version is that **nearly every complaint about
the findings panel was a consequence of 384 pixels**, not of its layout: wrapping titles, a clamped
teaser, a subject count fighting the title for the line, a rule id truncating the message, and an
explanation running off the bottom of a floating panel. Eleven of the thirteen were arrangements of
those constraints. Two removed the constraint instead.

## What this is not

It does not reverse the decision that moved findings **out** of the sidebar (`findings-summary.tsx`
records it). That argument was that the sidebar is selection-driven while findings are a claim about
the whole design. A bottom panel is also a claim about the whole design, so the reasoning carries
over intact rather than being contradicted.

It is not a change to what a finding IS. `Finding` keeps its four fields, `collectFindings` is
untouched, and no rule is rewritten. This is where findings are shown.

## Settled at scoping, so the gate does not reopen them

**It is called Issues.** Not Problems, not Findings. The tab is the only place the word appears.

**Grouped by subject, not by rule and not by severity.** A row is filed under the edge or node it
is about, because that is where you would go to act on it. `edgeLabel` already returns
`checkout → search-store` and `nodeLabel` already falls back label → registry name → truncated id;
both are used as-is and neither gains a caller-side variant.

**A finding on several subjects is listed under each, unmarked.** This is what the editor does when
one lint rule fires in three files. Nothing cross-references the copies and nothing needs to:
pressing any of them selects every subject, which the board then lights up. The consequence is that
the panel is no longer a straight ranking, and the header count has to be explicit about what it
counts — see the open question below.

**Reversed on 2026-12-12: the panel lists a finding on several subjects one time.** The product
owner chose this after a first look at a production build. On the checkout starter, the tab said
"ISSUES 1" above two red rows, because the one finding of `retry.without-timeout` names two calls.
A reviewer counts the rows, so the count looked wrong. The answer at the gate said that the two
numbers answer different questions. That is true, but a reviewer cannot see it.

Now the panel groups findings by their set of subjects. A finding that names several subjects is
one row, under a heading that names all of them. The tab, the status bar and the rows give one
number. Grouping by subject stays: two findings on the same subjects are one group.

**No scope count on a row.** "2 edges" was broader than the group it sat under, where the editor's
`[Ln 34, Col 1]` is narrower than its file. Under a subject heading the subject IS the location and
an edge is the atom; there is nothing left to name.

**Nothing is right-aligned.** Every element is left-anchored and the panel's slack becomes
whitespace. `margin-left: auto` reads as alignment at 384px and as abandonment at board width —
it stranded both the subject count and the rule id during exploration.

**The rule id sits in parentheses after the claim**, dim and monospaced, the way `ts(2304)` follows
`Cannot find name 'r'.` It is real provenance: `sync.no-timeout-into-saturated` is a file in
`registry/rules` with an `explain` in it. For a tool whose claim is auditability, saying which rule
spoke is not decoration.

**Hovering the rule id opens the explanation.** This is where the 900-character paragraph goes:
attached to the rule that wrote it, on request, over a panel with room. The row stays one line
permanently. Mechanically this is the fifth reader of `canvas/hover-panel.tsx` — a transient panel
anchored to a mark, alive only while hovering — so it passes the `CLAUDE.md` exception on the same
terms as the other four.

The rule id opens a `Popover`, not a `Tooltip`, so that keyboard and touch users reach `explain`. Hover gives the
quick look, a press pins the panel so the pointer can travel into it and scroll, and the trigger is a button.

**The wrench shares the severity icon's slot.** At rest the slot says how bad this is; with the
pointer on the row it says what can be done. Same 16px, so nothing shifts and a rule with no `fix`
simply keeps showing its severity — no reserved gutter and no second shape.

**The wrench is 14px, cropped to its ink.** The lucide wrench does not fill its viewBox — the path
lives inside `x 3.62..21.47, y 2.53..20.38` of 24 — so a `viewBox="2.17 1.08 20.75 20.75"` is what
makes a stated size mean the size you see. Five rounds of enlarging it failed because scaling grew
the dead margin at the same rate.

> This generalises past this icon. Lucide glyphs carry different internal margins, so `size-4` on
> two icons is genuinely not the same visual size — which is very likely what the per-call-site icon
> overrides removed during the 2026-08-19 QA pass were correcting for. Where two icons must match
> optically, crop to ink rather than override the size.

## The panel, drawn

```
┌─ board ──────────────────────────────────────────────────────┐
│                                                               │
└───────────────────────────────────────────────────────────────┘
  ISSUES ④   TIMELINE                                       ─  ✕
 ▾ ▤ checkout → ◫ search-store  ②
    ⊗ Waiting indefinitely on something saturated (sync.no-timeout-into-saturated)
    ⊗ Retry storm (solve.retry-storm)
 ▾ ▤ api → ⚡ session-cache  ①
    ⚠ Writes routed through a cache (cache.on-write-path)
```

A group heading carries a type icon per endpoint — the same `typeIconFor` the board draws with — the
name from `edgeLabel`/`nodeLabel`, and a count badge immediately after it. A row is the icon slot,
the finding's `title`, and the rule id.

## Steps

### Step 0 — the grid learns a tabbed panel

`.workspace` is `grid-template-rows: auto minmax(0, 1fr) auto` today and `.history-timeline` owns
row 3. Row 3 becomes the panel; the timeline becomes something the panel renders.

- A `BottomPanel` in `components/canvas/`, owning the tab list, the active tab and the
  collapsed/closed state.
- `HistoryTimeline` renders inside it unchanged apart from losing its own `.history-timeline` chrome
  (the `border-t`, the background and the "Timeline" eyebrow, which the tab now says).

**Acceptance.** The board still shrinks to fit rather than scrolling, with the panel expanded,
collapsed and closed. `workspace.tsx` mounts one component where it mounted `HistoryTimeline`.

### Step 1 — the Issues tab

- `IssuesPanel`, grouping `useFindings()` by subject. A finding with several subjects appears under
  each.
- Group headings from `edgeLabel`/`nodeLabel` plus `typeIconFor`, with a count badge.
- Rows: severity icon (`SEVERITY_COLOUR` through the shared tones, as `findings-summary` now does),
  `title`, and the rule id in parentheses.
- Pressing a row sets the selection to that finding's subjects — the behaviour
  `findings-summary.tsx`'s `show` already has, minus the expansion.

**Acceptance.** A story per state: several groups, one group, a fix-less finding, and the empty case
(the tab shows a zero badge and the body says so — it does not vanish, unlike the popover, because a
tab that disappears is a tab you cannot find).

### Step 2 — the explanation, on the rule id

- `HoverPanel` anchored to the rule id, carrying `message` then `explain`.
- Long `explain` values scroll inside the panel rather than growing it.

**Acceptance.** Axe passes with the panel open. A story renders it open.

### Step 3 — the fix, in the severity slot

- The wrench appears on row hover in place of the severity icon, at 14px with the cropped viewBox.
- Pressing it does what `FixPreview` does today.
- A rule with no `fix` never grows one.

**Acceptance.** A story for hover, and one for the fix-less row. The severity icons stay in a column
across a mixed list.

### Step 4 — the popover goes

- `FindingsSummary` is deleted from `traffic-bar.tsx`. The count lives on the tab.
- A new finding raises the tab's badge; it does not steal focus.

**Acceptance.** `pnpm check`, `pnpm test`, `pnpm test:stories` green. No story or test still reaches
`FindingsSummary`.

## Answered at the gate

- **What the header count counts — findings, and the groups count rows.** _(Reversed on
  2026-12-12: each finding is one row, so the two counts agree. See "A finding on several
  subjects" above.)_ The discrepancy is
  real and is left visible rather than papered over, because the two badges answer different
  questions: the tab answers "how many things are wrong" and a group answers "how many are filed
  here". A multi-subject finding makes the second sum higher than the first, which is what an
  editor does when one lint rule fires in three files. `bottom-panel.tsx` says so where the badge
  is computed.
- **Whether the panel remembers its tab — within the session, and nowhere else.** Plain React
  state, no write. Arrival is Timeline, which is what the workspace has always shown, so opening
  a design does not suddenly land somewhere new; after that it is the ordinary courtesy of a tab
  strip. Reloading into the arrival state is the more predictable of the two behaviours and costs
  nothing to explain.
- **Whether a new finding pulls you to the Issues tab — no.** The badge changes and nothing else.
  This was the phase where "advisory must not nag" was easiest to violate by accident, and the
  restraint is now the documented behaviour rather than an omission.
- **Keyboard and touch reach the explanation because it is a `Popover`, not a tooltip.** That is
  the whole difference: `openOnHover` gives the quick look, pressing it PINS the panel so the
  pointer can travel in and scroll, and Escape or a click outside dismiss. The trigger is a
  button, so Tab and Enter do what the pointer does. Axe then caught the half that was still
  unreachable — `scrollable-region-focusable` on the `explain` region, which a keyboard reader
  could open and not scroll. It carries `tabIndex={0}` now, and the catch is the argument for
  running axe at `error` rather than as a backlog.
- **Whether the timeline being one tab of two is acceptable — yes, and the risk was priced
  wrong.** Timeline is the arrival tab, so nothing that was visible on arrival stopped being
  visible on arrival. What actually changed is that it can now be hidden, by picking the other
  tab or collapsing the panel, which is a thing you do rather than a thing done to you.

## What the build turned up that the scope did not

**A stated icon size is not a rendered size.** The wrench read small beside the severity icons at
13, 15 and 18 pixels, through four rounds of "still too small", and measuring proved it already
had more ink than the icon it was compared against. Lucide's wrench path fills
`x 3.62..21.47, y 2.53..20.38` of a 24-unit viewBox — about 14% dead margin on every side, scaled
at the same rate as the glyph, so every increase bought margin along with ink. Cropping the
viewBox to the ink fixed it, and the correct size then went DOWN, to 14. `issues-panel.tsx`
carries the note; anything that has to match another icon optically wants the same treatment.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 18 — Issues and Timeline, in a panel at the bottom

This phase began as something else. The ask was a UI and UX audit — inconsistencies in size,
weight, spacing and padding, missing feedback states, and colour tokens too close to their
neighbours to be worth being separate. What it found was that the token layer was already
disciplined, with no hardcoded colour outside `globals.css`, and that the incohesion was in
identifiable clusters rather than sprayed across fifty-two components. So the sweep was mostly
collapse and normalise, and it is worth recording before Phase 18 proper, because the largest
finding is what Phase 18 turned out to be.

#### The sweep

Sixteen near-duplicate token values became aliases of the token they were within a rounding error
of, and the semantic names all survived — `--canvas-field` still exists, it is just
`var(--background)` now, so the canvas keeps a vocabulary of its own without keeping a second
palette. Two reds became one. The type scale lost its last off-scale value, which was a
`text-[0.8rem]` on the button's `sm` size overriding the `text-sm` its own base already set.

Three things stopped being copied. The focus ring, which existed in four recipes across the app,
became `@utility focus-ring` — one line at each of the eleven bare controls that had none. The
four board hover panels, which had drifted apart in padding, weight and border treatment, became
one shell; the virtual-anchor closure they each held a copy of went with them. And pending became
a state the `Button` has rather than a thing each caller improvises: both faces stay in the DOM
with the inactive one hidden, so the box cannot resize when the label changes from `Save` to
`Saving…`.

Five failures that reached only `console.warn` now reach the reader, and the two irreversible
one-click actions — revoking a collaborator, deleting a traffic segment that silently invalidates
every `Edge.carries` naming it — now ask first.

#### The story that failed somewhere else entirely

Making pending and error branches storyable meant the Storybook stubs had to be able to hold an
answer rather than only give one. The first version held it with a promise that never settled,
which is the obvious implementation and is wrong: Storybook renders the stories in a file into one
root, React queues transitions, and a story that ended while still holding queued every later
story's transition behind its own. The symptom was a failure in a different story that had nothing
to do with it.

The fix is that the hold RESOLVES on release. `stub-control.ts` is a module rather than a boolean
entirely because of this, and `preview.tsx` resets it globally so a story cannot leak its hold into
the next file either.

176 stories became 198, and axe runs over all of them at `error`.

#### The panel

The findings list was the audit's largest finding, and none of it was about colour or spacing.
Thirteen layouts were drawn and compared at true size before one was picked, and what the exercise
established is worth more than the choice: **nearly every complaint about that panel was a
consequence of 384 pixels.** Wrapping titles, a clamped teaser, a subject count fighting the title
for its line, a rule id truncating the message it followed, an explanation running off the bottom
of a floating surface — eleven of the thirteen were rearrangements of those constraints. Two
removed the constraint.

So the findings left the popover for a tab in a panel along the bottom of the board, beside the
timeline, which had owned `grid-row: 3` since Phase 4 and was already half the arrangement. A row
is one line at board width and was three or four at 384. The rule id sits in parentheses after the
claim the way `ts(2304)` follows its message, and hovering it opens the 900-character `explain`
that had never had anywhere to live.

It does not reverse the decision that moved findings out of the sidebar. That argument was that
the sidebar is selection-driven while findings are a claim about the whole design — and a bottom
panel is also a claim about the whole design, so the reasoning carries over rather than being
contradicted.

#### Three things the build found

**A stated icon size is not a rendered size.** The fix wrench shares the severity icon's slot, and
it read small beside it at 13 pixels, then at 15, then at 18. Measuring proved it already had more
ink than the icon it was losing to. Lucide's wrench path fills `x 3.62..21.47, y 2.53..20.38` of a
24-unit viewBox — roughly 14% dead margin on every side, scaled at the same rate as the glyph, so
every increase bought margin along with ink. Cropping the viewBox to the ink fixed it and the
correct size then went _down_, to 14.

**Axe caught the half that was still unreachable.** The explanation is a `Popover` rather than one
of the board's hover panels precisely so it can be pinned, tabbed to and dismissed — the four
existing hover panels are decorative in the sense that nothing is lost by missing them, and this
one carries the teaching. That reasoning still missed `scrollable-region-focusable`: a keyboard
reader could open the panel and not scroll past the fold of the one thing it exists to show. This
is the argument for running axe at `error` rather than as a backlog.

**And the lint rule caught the re-render.** The first `IssuesPanel` subscribed to the whole design
to read node and edge labels, which would have re-rendered the list on every command. ST001 in
`check-code-style.ts` refused it, which is the rule doing exactly what it was written for.

The popover is gone, and its test is not. What that test pinned was a gate claim from Phase 4.5 —
a withheld scenario and a clean design have to be indistinguishable, so withholding stays one
change at the provider rather than a mode every surface knows about. The popover satisfied it by
rendering `null`; a tab that vanishes is a tab you cannot find, so the panel satisfies it by saying
the same sentence in both cases. Same property, different mechanism, which is why the assertion
was rewritten rather than deleted with the file. 1378 tests and 198 stories. Phase 18 is closed.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

**Shipped 2026-08-19.** The findings list stops being a popover hanging off a header button and
becomes an **Issues** tab in a panel along the bottom of the board, beside **Timeline** — the
editor's arrangement, and the one the workspace is already half-way to, since
`.history-timeline` owns `grid-row: 3` today.

Thirteen layouts were drawn at true size before this one was chosen. What that exercise established
is worth more than the choice: **nearly every complaint about the panel was a consequence of 384
pixels**, not of its arrangement. Wrapping titles, a clamped teaser, a subject count fighting the
title for a line, a rule id truncating the message, an explanation running off the bottom — eleven
of the thirteen were rearrangements of those constraints and two removed the constraint.

It does not reverse the decision that moved findings out of the sidebar. That argument was that the
sidebar is selection-driven while findings are a claim about the whole design; a bottom panel is
also a claim about the whole design.

Settled at scoping: grouped by subject rather than by rule or severity, using `edgeLabel` and
`nodeLabel` as they are; one line per finding with the rule id in parentheses after the claim, as
`ts(2304)` follows its message; the explanation on hovering that rule id, which is where the
900-character `explain` finally lives; the fix sharing the severity icon's slot rather than taking a
column; and nothing right-aligned, because `margin-left: auto` reads as alignment at 384px and as
abandonment at board width.

The gate's sharpest question was not about Issues at all — the timeline was visible at all times
and becomes visible only when selected. It was priced wrong: Timeline is the ARRIVAL tab, so
nothing that was visible on arrival stopped being. What changed is that it can now be hidden, by
picking the other tab or collapsing the panel, which is a thing you do rather than a thing done
to you.

The other four, answered: the tab counts findings and the groups count rows, and the discrepancy
stays visible because they answer different questions; the active tab is remembered for the
session and never written; a new finding raises the badge and moves nothing, which is where
"advisory must not nag" was easiest to violate by accident; and the explanation is a `Popover`
rather than one of the board's hover panels, so it can be pinned, tabbed to and dismissed —
which is what put the teaching within reach of a keyboard at all.
