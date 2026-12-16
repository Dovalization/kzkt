# Phase 59 — the first hour

**Status:** closed 2026-12-15. It started on 2026-12-07. Steps 0 to 7 were built on 2026-12-08,
with the automated half of step 8. The final fresh pass ran on 2026-12-15 and met its target.

**Goal:** a first user finds the palette, the zoom and the request classes with no help. The
journeys D1.3 and D2.2 stop being `test.fail`. At the end, the fresh pass of the product audit
runs again. Its target is option W in under 10 minutes, against 22 minutes in the audit.

## Why now

The product owner agreed the scope on 2026-09-14, in `docs/evidence/scope-product-audit.md`,
"The first hour". Phase 62 opens the board to a visitor with no account, and that visitor gets
no help but the board itself. Phase 63 waits for both.

## What the code has today

An investigation on 2026-12-07 read each observation against the code at `ec7e334b`.

| Observation | Today                                                                                                | Size |
| ----------- | ---------------------------------------------------------------------------------------------------- | ---- |
| A44         | The toolbar has no button for the palette, and the board has no double-click                         | S    |
| A76         | No key zooms. Only Ctrl or Cmd with the wheel, or a pinch                                            | M    |
| A70         | A new request class adds a share of 0.5 on top of the others, and loses each edge setting of a class | M    |
| A71         | Not a defect. The split of reads and writes already makes two request classes                        | —    |
| A31         | A pull from a port that ends on bare board starts a carry from the camera focus                      | M    |
| A29         | The derivation prints the id of a request class, or "all"                                            | S    |
| A30         | Fixed in `new-design.tsx`. One line is left in `new-design-in-repository.tsx`                        | S    |
| A33         | Three caveats say "below"                                                                            | S    |
| A32         | The scroll of the inspector stays where it was for a new selection                                   | S    |
| A77         | The inspector opens over the place where a carried card lands                                        | S    |
| A36         | Replicas is a reading in the inspector, and only the card can change it                              | S    |
| A41         | The palette matches the name and the category of a component, and no product                         | M    |
| A78         | The ticks of the headroom panel have labels only in a tooltip, and its rows do nothing               | M    |
| A80         | The storage warning is red, and it has no next step                                                  | S    |

A69 was in the range of the heading and not in the scope. Phase 54 fixed it in `cbe18cab`.

## Decisions

**Decided on 2026-12-07.** The product owner took each recommendation but one: the zoom keys.

| Decision                         | Taken                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where a new card lands           | Where the user points, when that place is clear: the end of a pull from a port, a double-click on bare board, and "Add node". It lands where a carry click at that point puts it. When the place is not clear, the carry starts from that point and not from the camera focus. A lifted edge end that ends on bare board follows the same rule |
| The record of that rule          | ADR-044. It supersedes ADR-038 for each opening that names a place. `PLACEMENT.md` §9 and ADR-038 get a note                                                                                                                                                                                                                                   |
| The zoom keys                    | Cmd or Ctrl with `+` and `−`. They take the zoom of the page from the browser while the board has the focus                                                                                                                                                                                                                                    |
| The zoom buttons                 | Beside the frame control. The legend says how to zoom                                                                                                                                                                                                                                                                                          |
| The palette                      | A button on the toolbar and a double-click on bare board open it. The legend gives Cmd+Shift+P                                                                                                                                                                                                                                                 |
| The share of a new request class | 1/(n+1). The other classes keep their ratio. A class with a fixed rate does not change                                                                                                                                                                                                                                                         |
| The edge settings of a new class | A copy of the first class, and the panel names that class. The workload stays out of undo, as invariant 4 says. The copies are one labelled `Command`, so undo removes the copies and keeps the class                                                                                                                                          |
| A removed class                  | Its id leaves each edge                                                                                                                                                                                                                                                                                                                        |
| The word for a request class     | "Segment", as today. Phase 61 changes each name in one pass                                                                                                                                                                                                                                                                                    |
| The products of a component      | A field `products` on each component of the registry. The palette matches it, and its row shows the product that matched. The component panel lists them                                                                                                                                                                                       |
| The headroom panel               | Each tick shows its multiplier. A label that would cover another one does not show. A row moves the traffic slider to its multiplier                                                                                                                                                                                                           |
| The storage warning              | Amber. "This browser can clear designs that are kept only here. Choose a repository below, or publish it later." A link to Connections when no repository is listed                                                                                                                                                                            |
| Replicas                         | A number field in the inspector, which keeps the mark of its source                                                                                                                                                                                                                                                                            |

A71 closes with no change.

## Steps

0. **The record.** This file, and the decisions.
1. **Copy and the registry.** A29, A30, A33 and A80.
2. **The inspector.** A32, A77 and A36. This step goes before the second pass of Phase 56 adds
   settings to `node-panel.tsx`.
3. **The products.** A41, and D1.3 stops being `test.fail`.
4. **The palette and the zoom.** A44 and A76 together, because they share the toolbar and the
   legend.
5. **Where a card lands.** A31, the double-click and "Add node", with ADR-044.
6. **A new request class.** A70, and D2.2 stops being `test.fail`.
7. **The headroom panel.** A78.
8. **The check.** A look at the board, the journey suite, the fresh pass, and the record.

## Where it meets other phases

- **Phase 56.** A36 changes the Fleet section of `node-panel.tsx`, and the second pass adds
  settings there. A33 and A41 change the files of the registry that the second pass also
  changes. Each step goes in its own commit.
- **Phase 61.** A29 reads `segmentId`, which Phase 61 renames after Phase 56 closes.
- **Phase 62.** The visitors of Phase 62 use the palette and the zoom of this phase. The words of
  A80 must agree with the warning of Phase 62 that a reload discards the work.

## Done when

- D1.3 and D2.2 pass, with no `test.fail`.
- Each observation of the table above has a result, or the record says why it has none.
- ADR-044 exists, and `PLACEMENT.md` §9 agrees with it.
- The fresh pass makes option W in under 10 minutes.

## What the build found

- **The default filter of `cmdk` reads keywords as a loose subsequence.** With nineteen lists of
  products, "queue" matched the Worker through the letters of "BullMQ", "Temporal worker" and
  "Kafka consumer". The palette now matches a product only as a substring. It keeps the fuzzy
  match of `cmdk` on the name and the category.
- **Padding under the slider moved the headroom ticks off the track.** The marks fill the box of
  the track, so a padding moved their centre down. A margin gives the labels room and keeps each
  tick on the track. The first screenshot showed it, and no test did.
- **The browser check started a carry once, and the rule was right.** "Add node" at a point 160
  units above a card had no room, so the carry started at that point, as ADR-044 says.

## The check

On 2026-12-08, at `1603e9d2`:

| Check               | Result                                                    |
| ------------------- | --------------------------------------------------------- |
| The journey suite   | 29 of 29 pass. No journey test is `test.fail` now         |
| The story suite     | 65 files and 245 tests pass                               |
| `pnpm test`         | 3,106 pass, and 2 are the expected failures of Phase 56.5 |
| A look at each step | A screenshot or a browser run for steps 3 to 7            |
| The fresh pass      | Not done. It needs a person who has not used the board    |

The look at each step:

- Step 3: the palette finds the SQL Store for "Postgres", and the row says "PostgreSQL".
- Step 4: the zoom button and Ctrl with minus each move the zoom by one step. A double-click on
  bare board and the toolbar button each open the palette.
- Step 5: a double-click, "Add node" and a pull from a port each land the card at the snapped
  point, with no carry. The pull also makes its edge.
- Step 6: a new request class takes a third of the traffic, and it rides the edge to the payments
  service that only Checkout rode. The panel names Checkout.
- Step 7: each tick shows its multiplier under the track, and a click on the first row sets the
  traffic to 2.5×.

## The final fresh pass

On 2026-12-15 one agent with a browser built a design on the deployed board. It had no repository
and no documents, and it stayed signed out as a visitor. Its task was a home feed with fan-out on
write, and then the traffic level where that feed breaks. It timed each step and named each place
where it got stuck.

The target was a design in under 10 minutes. The agent reached the break point in 5 minutes 0
seconds. The first pass of 2026-12-10 did not finish. It placed four cards and made no edge.

| Point                           | First pass, 2026-12-10     | Final pass, 2026-12-15        |
| ------------------------------- | -------------------------- | ----------------------------- |
| The first edge                  | None, after about 12 tries | 1 min 7 s, on the first drag  |
| All edges drawn                 | Never                      | 1 min 56 s                    |
| A design with writes that runs  | Never                      | 3 min 59 s                    |
| The first break, at 1 replica   | Never                      | 4 min 1 s, at about 3.0k rps  |
| The break with six app replicas | Never                      | 4 min 29 s, at about 4.5k rps |
| Total                           | 4.5 min, not finished      | 5 min 0 s                     |

The agent gave nine new findings and seven findings that match known observations. The seven
include A71 and A79, and findings that the earlier passes made. The pass also gave one candidate
that the agent could not verify. The product owner decided each finding on 2026-12-15.

Six findings are repaired before the opening:

- The traffic reading in the header looked like text. It is now an outlined button, like the
  controls beside it.
- The results of "What breaks first?" pushed the rate field out of view. They now open below the
  fields, and the rate field stays where it is.
- The empty Network field read "same rack", which looks like a value. It now reads "none (same
  rack)".
- The multiples of "What breaks first?" lost their base when the headline rate changed. The
  heading of the slider now says what 1× is, for example "1× = 1.2k rps".
- The latency row in the header had two shapes. With errors it gave the p99 and the share
  answered, and without errors it gave the p50 and the p99. It now has one shape, and a narrow
  window gives up words in a set order.
- The options for an observed figure, Production, Board and Diff, did not say what to do with
  them. One line under them now says what a production figure is and what typing one does.

Four items are reproduced first, because the agent's report alone does not show a defect:

- A click on a short edge selects the card under it.
- The hint for shards does not say where to set them.
- Two toolbar icons have no label, and the agent did not try a hover.
- The board shows two nodes in red during an update, while the panel says one of them holds. This
  is the candidate.

_Updated 2026-12-15: the reproduction ran, and the product owner decided each item._

- The short edge is partly a defect. Only the middle of a short edge selects it, and a click near
  an end selects nothing or the card. Its repair comes after the opening.
- The shards are set in the inspector of the store, in an editable field below the Observed block.
  The item is closed.
- Both toolbar icons have an accessible name and a tooltip. The item is closed.
- No card showed a red that was not its state before or after the edit. A red that an edit cures
  stays for 0.3 to 0.55 s in a dev build. The candidate is closed.

## Each observation

| Observation | Result                                                                      | Commit     |
| ----------- | --------------------------------------------------------------------------- | ---------- |
| A29         | Fixed. The derivation names the request class, or "All traffic"             | `2fcfa11e` |
| A30         | Fixed. The last line says that the file holds the layout and the workload   | `2fcfa11e` |
| A33         | Fixed. No caveat says "below"                                               | `2fcfa11e` |
| A80         | Fixed. The warning is amber, and it gives a next step                       | `2fcfa11e` |
| A32         | Fixed. A new selection opens the inspector at its top                       | `59b4b96a` |
| A77         | Fixed. A carried card does not open the inspector                           | `59b4b96a` |
| A36         | Fixed. Replicas is a number field, with the mark of its source              | `59b4b96a` |
| A41         | Fixed. Each component lists its products, and the palette matches them      | `36dbc829` |
| A44         | Fixed. A toolbar button and a double-click open the palette                 | `15b28352` |
| A76         | Fixed. Ctrl or Cmd with plus and minus, and two buttons, zoom the board     | `15b28352` |
| A31         | Fixed. A card lands where the user points, when there is room (ADR-044)     | `be157549` |
| A70         | Fixed. A new class takes 1/(n+1), and copies the edge settings of the first | `6e8db9f3` |
| A78         | Fixed. Each tick shows its multiplier, and a row moves the slider           | `1603e9d2` |
| A71         | Closed with no change, as the decisions say                                 | —          |

**Added 2026-12-13.** Two rows above did not stay true after the phase. A70 had a second path: the
split of reads and writes lost the edge values in the same way, and `0c893952` fixed it. A71 did
not stay closed. After `3a5cb166`, each edge of a workload with one request class shows Reads and
Writes under "Carries". The first box that the user clears splits the class.

The table under "What the code has today" is the code at `ec7e334b`, and it stays as it was.

## What is left

Nothing in "Done when" is open. The final fresh pass is the last of its items, and it ran on
2026-12-15. JOURNEYS D1.1 waited for this pass.

Three findings and one candidate of that pass wait for a reproduction. See "The final fresh pass".
_Updated 2026-12-15: the reproduction closed two findings and the candidate. The repair of the
short edge comes after the opening._
