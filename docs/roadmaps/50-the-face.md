# Phase 50 — the face

**Status:** board work closed 2026-09-09. Three commits. One item split out — see §7.

A node said what kind of thing it was with an 18-unit icon on a label line, and said what was
wrong with it in three channels that are all colour. This phase gives it a crest, a title
strip, four category hues, and — for the two statuses that have a figure to pair with — the
word.

## Why now

Ten layouts were drawn on the board's own ground at true proportion, every one showing the
same saturated app server so that only the layout varied. The direction that came out is
portrait, with the kind icon cresting the top edge. `docs/reference/UI.md` §2 is canonical
for it; this is what building it found.

**Depends on Phase 48** for the extent seam, and it is what 48's card growth was reserved for.

## 1. What shipped

| Commit    | Subject                                                               |
| --------- | --------------------------------------------------------------------- |
| `3a8fde6` | the crest, the title strip, and a card that grew to hold its own name |
| `d06b377` | sink the crest into the card, which is what makes 192 affordable      |
| `e975320` | the status shares the row of the figure that IS it                    |

## 2. The card is 192 square, and it took three tries to get there

A card is centred on its coordinate, so what has to land on a grid line is the HALF.

| Height | Half | Rungs that divide it   | Outcome                                   |
| ------ | ---- | ---------------------- | ----------------------------------------- |
| 120    | 60   | finest only            | left at Phase 48, for exactly this reason |
| 144    | 72   | finest and base        | Phase 48's answer                         |
| 168    | 84   | finest only            | taken and reversed within a day           |
| 192    | 96   | every rung — 96 IS one | shipped                                   |

168 fits the name exactly with nothing spare, and reintroduces the state 120 was in. 192 was
rejected first because it looked like it cost 24 units of board for air nothing had a figure
for.

**What made 192 affordable is that the extent gains the crest's RISE, not its diameter.** The
crest was hung — 24 in, 34 out — and it inverted to sunk: 42 in, 16 out, with only the tip
breaking the top edge. So the 192 card with a buried crest measures 237 where the 168 card
with an exposed one measured 231. The alignment cost six units of board rather than 24, and
the "spare" 24 went to the crest's dip rather than to dead air.

It also fixed the drawing, which is the half worth keeping. A disc mostly outside the card
reads as a balloon tied to it; mostly inside, with the tip breaking the edge, it reads as
part of the card — which is what "cresting" means.

## 3. The knockout is real, not painted

`traceCardEdge` breaks the card's outline at the two points the disc crosses the top edge,
and `drawCrest` strokes only the arc above it, so card and crest share one continuous line.

The first pass stroked a whole circle over an unbroken rectangle. Its lower arc cut across
the card's interior, and that is what made the disc read as laid on rather than risen out of.

## 4. The label line is gone, and the type icon with it

It held the type mark and the name, above the card. The crest wanted the same band — a
58-unit disc rising above the top edge, where the name band sat at 8 to 26 — and won.

The name moved INSIDE the card, centred under the crest, with six units of air above and
below it inside the title strip. Centred because a centred disc over a left-aligned name
reads as two things that failed to line up. The strip because a disc cresting a BAND is one
shape leaving another, where a disc on plain fill is two shapes that happen to touch.

**The type icon was deleted outright.** The crest says what kind of thing this is, and two
type marks on one node is the restatement the error rows came out of the body to avoid.

**The translucent plate behind the name went with it.** Its whole recorded reason was that
the name was "the one piece of a node drawn OUTSIDE its card, on bare board", and there is no
bare board behind it now.

**The price, stated rather than discovered: a name has a width budget again.** That is what
moving the label outside the card had bought, and the ellipsising machinery it deleted comes
back.

## 5. Four hues, and the enum that cost nothing

`ComponentDefinition.category` tightened from a free `z.string()` to an enum of the four the
corpus already declares — Traffic & Edge, Compute, Storage, Async. The scope had priced this
as "a registry change touching all nineteen files"; it touched none, because all nineteen
already said exactly these four.

Keyed on category rather than archetype, which is the tempting shortcut and is wrong:
`cache.redis` is Storage and `cache.cdn` is Traffic & Edge, so one hue per archetype hands
the CDN the storage mauve.

None of the four is green, amber, orange or red, and all sit below the status ramp in chroma.
Kind colour only works while it cannot be mistaken for health.

## 6. Status shares a row rather than taking one

`saturated · 143%` in place of `usage 143%`. The status takes the LABEL of the figure that IS
it, so the card gains a word and spends no row.

It matters because the other three status channels are all colour — the card's outline, the
meter, the badge disc — and hue alone is a three-luminance difference: against a deuteranope
response `healthy` is 157 and `saturated` is 154.

`STATUS_SHARES` is total over `NodeStatus`, so a seventh status has to say which row it takes
— or say `undefined` on purpose — before it compiles. Four of the six pair with nothing, and
**the cost goes on the record beside the rule: the card's own words go quiet exactly when the
node is in the worst trouble.** A shedding or failing node says nothing in prose and the
marks below it speak instead.

## 7. What is not in this phase

**The per-kind figure table**, which the scope split out and which is sized L. Its dependency
is the engine rather than the face: `drain` and `lag` are not on `NodeState` — `drainMs` is
computed in the solver and discarded — and the datastore row reverses a decision with a test
asserting skew leads at index 0.

**Item 2 was already dead when the phase started.** It reads "three figure slots, and the
count onto the label line — ONE edit", and `UI.md` reversed the count's move on 2026-09-07:
row zero stays, `ROWS` stays 4. What survived of "items 2 and 3 are one edit" was item 3
alone.

## 8. The badge row moves into a footer _(2026-12-13)_

The product owner asked for the badges to move from below the card into a part of the card.
The product owner did not want an empty band on a healthy card. The badges are now in a footer,
a band 24 tall below the card. The card grows over the footer when it has a badge, and at no
other time. `UI.md` §2 states
how the footer opens, holds and closes.

Six shapes were built and shown on the same boards. The boards were checkout at 6 times its
traffic, ingest at 1 and 16 times, a sweep of ingest, and feed at the shape tier.

| Shape                      | Card                                    | Extent | Cost                                                                                                            |
| -------------------------- | --------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------- |
| A, a strip at 216          | 192 × 216, the strip always there       | 232    | Each healthy card has an empty strip. Half of 216 is on the 12 step only, against the rule of §2                |
| A, a strip at 240          | 192 × 240                               | 256    | It keeps the rule of §2, but the rows get air and no data, the strip is larger, and the starters lose clearance |
| B, the meter row           | 192, the badges at the end of the meter | 208    | The meter is 60 shorter on each card, and its reading runs into the tick                                        |
| A footer at 216 that grows | 216 in the geometry, 192 when shut      | 232    | A shut card is off centre by 12, and the grid rule still fails                                                  |
| C, a footer below 192      | 192, the footer below it in the extent  | 232    | The outline moves, and the stub on the bottom side is 24 longer                                                 |
| D, a footer inside 192     | 192, the body 24 shorter                | 208    | Each card has tighter rows, and a healthy card has a blank band 24 tall                                         |

**The product owner chose C.** A healthy card is the card of §2, on every snap step. An open
card has its bottom on the 12 and 24 steps.

**One cost of C was not in the brief.** An open footer took the whole stub of an edge on the
bottom side, and the arrowhead then had no straight line to point along. So that stub now
starts at the foot of the footer, and it is 24 longer. Two results follow:

- A route from a bottom port to a top port turns back by a few units when the two rows are 256
  to 263 apart. 256 is the nearest that clearance permits, and the starters are at 264.
- A bend that a user put less than 48 below a bottom port is now inside the stub. The router
  does not draw it. The file keeps it.

## What this phase found

**The recorded blocker costs nothing and the unrecorded one bit.** Both docs carry `facing`
moving with the extent as a real cost of item 1, with figures (175 → ~184) that predated the
144-tall card. Measured: **0 of 30 edges flip** across the corpus. What actually broke is that
every authored starter fell from 41 units of clearance to 9, under N4's margin, the moment
the card grew — the auto-layout re-spaced itself because it reserves `drawnNodeExtent()`, the
hand-written YAML did not. All five are re-laid at 264, and `tests/board/clearance.test.ts` now
pins the shipped corpus against the rule. **Its absence is why a 41 → 9 drop passed 2,336
tests.**

**A deliberately-broken fixture was broken in a second, accidental way.** The category enum
refused `capacity-outside-domain.yaml` on its category before reaching the capacity number
the file exists to test.

**An anchor round-tripped its slot through a normalised fraction of the card's side** — exact
at 144, lossy at 168, a coordinate coming back 1.4e-14 out. `pointAtSlot` places it from the
coordinate, and the committed anchors and the candidate dots now share that function rather
than a comment saying they call the same one.

**A Pixi trap, now in `pixi-notes.md`.** `Graphics.arc` draws a line from the current point to
where the arc begins, and after a `fill()` that point is the origin — so every card on the
board trailed a line to the top-left of the viewport. It reads as a camera or projection
fault rather than as a path operation.

**And one worth being blunt about: the fields disappeared and a human saw it first.** A field
rename left `firstY` referencing the deleted name, prettier's reformatting meant the
replacement silently did not match, and every body row's `y` became `NaN`. The screenshot was
taken before the typecheck was run. `NaN` is what a geometry bug looks like when nothing
asserts on it.
