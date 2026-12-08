---
status: accepted
date: 2026-12-08
deciders:
  - Guilherme Doval
related:
  - Phase 59
  - ADR-038
tags:
  - board
  - placement
---

# ADR-044: A card lands where the user points, when there is room

## Context

ADR-038 made each placement from the palette a carry. The chosen card followed the pointer,
and the next click put it down. The click on a port dot was the only exception, because the
side of the dot gave the position.

Three openings of the palette already name a point on the board. They are the end of a pull
from a port, a double-click on bare board, and "Add node" on the context menu. A lifted edge end that
the user lets go on bare board names a point too. For each of these, the carry asked the user
to aim a second time. The product audit found this as A31: PLACEMENT N2 says that the board
"puts it where I let go", and the board did not.

## Decision

**When an opening names a point, the chosen card lands at that point if a carry click there
would land it.** The test is the clearance rule of ADR-038, unchanged. When the point has no
room, the carry starts at that point and not at the camera focus. An opening that names no
point, which is the keyboard shortcut and the toolbar button, starts the carry at the camera
focus, as before.

## Consequences

- **The user aims once.** A pull, a double-click or a right-click is the aim, and the choice
  of a component is the last step.
- **ADR-038 stays true for each placement.** No card lands on another. The rule only decides
  whether a carry is necessary.
- **A point with no room still costs a click**, because the carry starts there. That is the
  same result as before, at a better starting point.
- **The palette footer must tell the truth.** It says "add" when the choice will land the card,
  and "position" when the choice will start a carry.
- **The board keeps one more value**: the point of the last right-click, because "Add node"
  opens the palette after the menu closes.

## Alternatives considered

| Option                                                | Why it lost                                                                                     |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Keep the carry for each opening                       | The user aims twice, and N2 says the card goes where they let go                                |
| Land at the nearest clear place when there is no room | It moves the card away from the point the user gave, which ADR-038 rejected for the same reason |
| Refuse the opening when there is no room              | The user loses the palette, which is a worse result than a carry                                |

## Implementation notes

`InteractionState.paletteTarget` holds the snapped point that the opening named, and
`setPaletteOpen` sets it. `contextMenuAt` holds the point of the last right-click.
`isClearSpot` in `board/clearance.ts` is the test that a carry click and the palette share.
`component-palette.tsx` reads both and decides between a landing and a carry.

## References

- `docs/roadmaps/59-the-first-hour.md` — the phase record, and the decision of 2026-12-07.
- `docs/evidence/scope-product-audit.md` — A31.
- `docs/reference/PLACEMENT.md` — N2, and the row in §9.
- ADR-038 — the clearance rule, which this record supersedes in part.
