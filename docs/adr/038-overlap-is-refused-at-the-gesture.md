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

Every position on the board was legal, including on top of something else. Two cards could be
left overlapping by a drag, by a palette drop, or by the grow gesture, and nothing said so.

The board also could not have refused: a move dispatched a coalesced batch of commands every
frame, so by the time a pointer came up the overlap was already in the document. A rule
enforced after the fact has to move something — either the card the reader just placed, or a
card they did not touch — and both are worse than the overlap.

## Decision

**Overlap is refused at the GESTURE, and a refused drop keeps the card in hand.** A carry
writes nothing until it lands: the board draws the arrangement the drop would leave, and
commits once. Letting go on an occupied spot does not place the card and does not end the
gesture — the reader is still carrying it, the board says in a sentence why it refused, and
the next click can put it somewhere with room.

The test is a minimum CLEARANCE measured on what is DRAWN, and it judges what the drag
CHANGED rather than the whole board.

## Consequences

- **Moving a card and placing one from the palette become the same act**, which is one
  behaviour to learn rather than two.
- **A design that ARRIVES overlapping still opens and can still be worked on.** The rule
  governs what a gesture may do, never what a document may contain — invariant 6. A pair
  already too close can still be moved, including to somewhere still too close, as long as no
  other pair gets worse. Without that, the two cards of an existing overlap would be frozen.
- **The splice is a named exception, and the only one.** Fitting a third drawn extent between
  two arranged cards needs 223 units where an arranged board has 24, so a splice can never
  obey the rule by finding a gap. Its two neighbours move apart and stay moved — defensible
  because dropping a component on the line joining them is acting on exactly those two cards.
- **A move is written when the card LANDS**, so undo takes back one placement rather than the
  path it was dragged along. That also means an autosave can no longer catch a design
  mid-drag.
- **The board's own output has to pass the rule**, permanently. It did not, twice: Phase 48
  had to re-lay two starters before the rule could be turned on, and Phase 50's taller card
  took every starter from 41 units of clearance to 9. `tests/clearance.test.ts` pins the
  shipped corpus against it now.

## Alternatives considered

| Option                                          | Why it lost                                                                                                                             |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| A card stops against its neighbour, like a wall | Ends the gesture at the obstacle. A long drag across a busy board becomes a fight with the first card in the way                        |
| Slide to the nearest free cell on release       | Moves the card after it was let go, so it is not where it was put — and the reader has to find where it went                            |
| Return the card to where the drag began         | A long drag can end in nothing, which is the most expensive possible outcome for the most effortful gesture                             |
| Allow the overlap and flag it as a finding      | Makes the board's own arrangement a rules problem, and `accepts` ranks rather than forbids for reasons that do not transfer to geometry |

## Implementation notes

`board/clearance.ts` is the rule as a pure predicate — `clearanceBetween`, `MARGIN`,
`crowdedBy`. The margin is one GRID step, deliberately not the selected snap step: reading it
as the selected step makes the rule refuse the board's own grow gesture at steps 48 and 96.
`interaction/node-carrying.ts` is the gesture; `interaction/carry-nodes.ts` is where a carried
selection lands.

## References

- `docs/roadmaps/49-a-card-you-cannot-drop-on-another.md` — the phase record.
- `docs/reference/PLACEMENT.md` — N4 and its four refinements state it as user stories, and §11
  decision 1 records the alternatives at the time they were live.
