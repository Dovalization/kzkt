---
status: accepted
date: 2026-09-08
deciders:
  - Guilherme Doval
related:
  - Phase 49
tags:
  - board
  - placement
---

# ADR-038: A card cannot be dropped on another, and the refusal keeps it in hand

## Context

Every position on the board was legal, including on top of something else. A drag, a palette
drop or the grow gesture could leave two cards overlapping, and nothing said so.

The board also could not refuse. A move dispatched a coalesced batch of commands every frame,
so the overlap reached the document before the pointer came up. A rule that acts after the
fact has to move something — either the card the reader just placed, or a card they did not
touch. Both are worse than the overlap.

## Decision

**The board refuses overlap at the GESTURE, and a refused drop keeps the card in hand.** A
carry writes nothing until it lands. The board draws the arrangement the drop would leave,
and commits once. A release on an occupied spot does not place the card, and it does not end
the gesture. The reader still carries the card. The board says in a sentence why it refused,
and the next click can put the card somewhere with room.

The test is a minimum CLEARANCE, measured on what the board DRAWS. It judges what the drag
CHANGED rather than the whole board.

## Consequences

- **Moving a card and placing one from the palette become the same act**, which is one
  behaviour to learn rather than two.
- **A design that ARRIVES overlapping still opens, and the reader can still work on it.** The
  rule governs what a gesture may do, never what a document may contain — invariant 6. The
  reader can still move a pair that is already too close. They can move it somewhere still
  too close, while no other pair gets worse. Without that rule, an existing overlap would
  freeze its own two cards.
- **The splice is a named exception, and the only one.** A third drawn extent between two
  arranged cards needs 223 units, where an arranged board has 24. So a splice can never obey
  the rule by finding a gap. Its two neighbours move apart and stay moved. The exception is
  defensible, because a component dropped on the line between two cards acts on exactly
  those two cards.
- **The board writes a move when the card LANDS**, so undo takes back one placement rather
  than the whole drag path. An autosave can no longer catch a design mid-drag.
- **The board's own output has to pass the rule, permanently.** It failed twice. Phase 48
  re-laid two starters before the rule could go on, and Phase 50's taller card took every
  starter from 41 units of clearance to 9. `tests/board/clearance.test.ts` pins the shipped corpus
  against the rule now.

## Alternatives considered

| Option                                          | Why it lost                                                                                                                             |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| A card stops against its neighbour, like a wall | Ends the gesture at the obstacle. A long drag across a busy board becomes a fight with the first card in the way                        |
| Slide to the nearest free cell on release       | Moves the card after it was let go, so it is not where it was put — and the reader has to find where it went                            |
| Return the card to where the drag began         | A long drag can end in nothing, which is the most expensive possible outcome for the most effortful gesture                             |
| Allow the overlap and flag it as a finding      | Makes the board's own arrangement a rules problem, and `accepts` ranks rather than forbids for reasons that do not transfer to geometry |

## Implementation notes

`board/clearance.ts` is the rule as a pure predicate — `clearanceBetween`, `MARGIN` and
`crowdedBy`. The margin is one GRID step, and deliberately not the selected snap step. Read
as the selected step, the rule refuses the board's own grow gesture at steps 48 and 96.
`interaction/node-carrying.ts` is the gesture. `interaction/carry-nodes.ts` is where a carried
selection lands.

## References

- Superseded in part by ADR-044. An opening of the palette that names a point lands the card
  at that point when there is room. Each other placement from the palette is still a carry.
- `docs/roadmaps/49-a-card-you-cannot-drop-on-another.md` — the phase record.
- `docs/reference/PLACEMENT.md` — N4 and its four refinements state it as user stories, and §11
  decision 1 records the alternatives at the time they were live.
