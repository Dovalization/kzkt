# Arrange and the cards outside the selection

**Date:** 2026-09-10. **Subject:** F5 in `docs/roadmaps/52-yours-or-the-boards.md`.
**Testbed:** `testbeds/arrange-overlap.ts`.

## The question

Arrange by flow computes a new layout for the selected cards. Then it moves the result to the old
centre of the selection. Nothing checks the result against the cards outside the selection. N4 says that one card must not sit on top of another card. Both browser checks found an arrange that put a
card against a card outside the selection.

This note measures the rate of that failure, and the cost of three repairs.

## Method

The testbed uses the five starters and the hand-built board. It measures each board twice: as
laid out, and after twelve random moves that keep the board clear. It arranges subsets of each
board. A subset is a card with its neighbours, or one of twenty random connected groups of two
to four cards.

An arrange fails N4 when an arranged card comes nearer than one grid step to a card outside the
selection. The pair must be clear before the arrange. The measure is the drawn extent of each card, as N4
says.

## The rate

58 of 156 arranges fail N4, which is 37%. A failed arrange crowds one outside card at the
median, and three at the most. The starters fail most: `timeline.fan-out` fails 16 of 28
arranges. The hand-built board fails none, because its cards have wide gaps.

## The three repairs

| Repair                                          | Cost on the 58 failed arranges                                                                  |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Shift the block to the nearest clear spot       | A spot for all 58. Median distance 6 grid steps, p90 12, most 16. No outside card moves.        |
| Refuse, and say why                             | 58 of 156 arranges do nothing, which is 37%.                                                    |
| Push the outside cards away (the splice's rule) | Median 1 outside card moves, most 3. Median 6 grid steps, most 20. Pushes settle in two rounds. |

## What the numbers say

Refuse fails more than one arrange in three. The user asks for a layout and gets a sentence.

Push moves cards that the user did not select. N4 says that nothing else moves to make space.
The splice is the one exception to that rule (N4d), and a second exception makes the rule harder
to state.

Shift keeps both rules. It moves the selected cards and no other card, and it
found a clear spot every time. The cost is distance. The block lands a median of 6 grid steps from the old
centre, and 16 at most. A card is 8 grid steps wide, so the median is less than one card width.

## Recommendation

Shift. Search the grid offsets in order of distance, and take the first offset at which no
arranged card crowds a card outside the selection. The search found a spot within 16 steps on
each board, so a limit of 30 steps is safe. If the limit gives no spot, refuse and say why.

Built the same day, `bf7ca2f`. The product owner chose the shift.

## What would make this wrong

The corpus is small: five starters and one hand-built board. On a dense real board, the nearest
clear spot can be far from the selection. The block then lands where the user did not look.
The testbed does not measure that case.
