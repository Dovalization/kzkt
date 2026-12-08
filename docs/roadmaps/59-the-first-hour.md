# Phase 59 — the first hour

**Status:** started 2026-12-07. Step 0 is this record. It runs beside Phase 56.5, and Phase 62
waits for it.

**Goal:** a first user finds the palette, the zoom and the request classes with no help. The
journeys D1.3 and D2.2 stop being `test.fail`. At the end, the fresh pass of the product audit
runs again. Its target is option W in under 10 minutes, against 22 minutes in the audit.

## Why now

The product owner agreed the scope on 2026-09-14, in `docs/evidence/scope-product-audit.md`,
"The first hour". Phase 62 opens the board to a visitor with no account, and that visitor gets
no help but the board itself. Phase 63 waits for both.

## What the code has today

An investigation on 2026-12-07 read each observation against the code at `f732b311`.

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

A69 was in the range of the heading and not in the scope. Phase 54 fixed it in `131cf687`.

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
