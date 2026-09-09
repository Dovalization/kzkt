import { GRID_STEP } from "@/board/grid";
import { drawnNodeBounds } from "@/board/node-frame";

import type { Point } from "@/board/projection";

/**
 * Whether a card may be put down where it is being carried.
 *
 * **N4 forbids overlap at the GESTURE rather than tidying up afterwards**, which
 * is the half that makes this a predicate and not a repair: nothing moves to
 * make space, so the only thing a refusal can do is keep the card in hand.
 * `docs/reference/PLACEMENT.md` N4.
 */

/**
 * The gap between two drawn extents, on the axis that separates them.
 *
 * **The DRAWN extent, not the card.** Measuring the card is simpler and leaves
 * a board still looking overlapped — at the pitch the grow gesture uses, one
 * node's marks already sit on the card below it. Measuring what is drawn also
 * deletes the shared click band by construction, since two cards can no longer
 * be near enough to share one.
 *
 * Two boxes clear each other when EITHER axis separates them, so the gap is the
 * LARGER of the two separations. Negative means they overlap.
 */
export const clearanceBetween = (one: Point, other: Point): number => {
  const [a, b] = [drawnNodeBounds(one), drawnNodeBounds(other)];

  return Math.max(
    Math.max(a.minX - b.maxX, b.minX - a.maxX),
    Math.max(a.minY - b.maxY, b.minY - a.maxY),
  );
};

/** A carried card, and the one it would land too close to. */
export interface Crowding {
  carried: string;
  blocking: string;
  /** What the gap would be, so a refusal can say how far off it is. */
  gap: number;
}

/**
 * The pairs a landing would crowd, empty when the card may be put down.
 *
 * **Per pair, and against the ORIGIN rather than against the margin alone**
 * _(decided 2026-09-08)_. A pair is refused only when it would be BOTH under the
 * margin and tighter than it already was. Two things need that. The corpus ships
 * two starters authored overlapping, and an absolute test traps them — pick a
 * card up and it can never be put down, because it was already too close where
 * it started. And a selection can be internally tight for the same reason.
 *
 * Aggregate overlap was the alternative and it is the wrong shape: summing lets
 * a card open a brand-new overlap with B as long as an old one with A happened
 * to ease, which permits exactly the thing this rule exists to prevent.
 *
 * **Carried against NON-carried only.** A selection moves rigidly, so the gaps
 * inside it are the same at the landing as at the origin — testing them would
 * refuse a move that changed nothing about them.
 *
 * **A card with no origin is judged absolutely**, which is the palette drop and
 * the grow click (item 6). There is nothing to have got tighter than, and the
 * grandfathering exists for a card that was ALREADY somewhere — a new one has no
 * claim on a spot it has never occupied. Passing an origin it does not have is
 * how this rule would silently accept every new card: `gap < gap` is false.
 *
 * **`>=` the margin, not `>`.** The layout computes exactly one step and the
 * grow gesture lands at exactly one step, so a strict test refuses the board's
 * own output.
 *
 * **The margin is `GRID_STEP`, the base rung, and not whichever step the reader
 * has selected** _(decided 2026-09-08, and the first build got it wrong)_. N4 is
 * about cards not LOOKING overlapped, and the eye does not know what snap step
 * somebody picked — a coarse step is a placement convenience, not a claim that
 * cards must now sit further apart. Reading it the other way turns the rule on
 * the board's own output: the grow gesture reaches 240 down at step 48 and 288
 * at step 96, leaving 41 and 89 of clearance against margins of 48 and 96, so
 * growing upward refuses at both. `PLACEMENT.md`'s wording is literal — the
 * margin is one GRID step.
 */
export const MARGIN = GRID_STEP;

export const crowdedBy = (
  positions: ReadonlyMap<string, Point>,
  landing: ReadonlyMap<string, Point>,
): Crowding[] =>
  [...landing].flatMap(([carried, to]) => {
    const from = positions.get(carried);

    return [...positions].flatMap<Crowding>(([blocking, at]) => {
      if (blocking === carried || landing.has(blocking)) return [];

      const gap = clearanceBetween(to, at);
      if (gap >= MARGIN) return [];

      // A card that was already somewhere may return to a crowding it had; a new
      // one has never occupied anything, so there is nothing to grandfather.
      return !from || gap < clearanceBetween(from, at) ? [{ carried, blocking, gap }] : [];
    });
  });
