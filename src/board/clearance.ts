import { GRID_STEP, snapUp } from "@/board/grid";
import { getExtentBounds } from "@/board/node-frame";

import type { SnapStep } from "@/board/grid";
import type { Point } from "@/board/projection";

/**
 * Whether a card may be put down where it is being moved or placed.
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
export const getClearanceBetween = (one: Point, other: Point): number => {
  const [a, b] = [getExtentBounds(one), getExtentBounds(other)];

  return Math.max(
    Math.max(a.minX - b.maxX, b.minX - a.maxX),
    Math.max(a.minY - b.maxY, b.minY - a.maxY),
  );
};

/** A moving card, and the one it would land too close to. */
export interface Crowding {
  moving: string;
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
 * **Moving against NON-moving only.** A selection moves rigidly, so the gaps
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
 * **The margin is `GRID_STEP`, the base rung, and not whichever step the user
 * has selected** _(decided 2026-09-08, and the first build got it wrong)_. N4 is
 * about cards not LOOKING overlapped, and the eye does not know what snap step
 * somebody picked — a coarse step is a placement convenience, not a claim that
 * cards must now sit further apart. Reading it the other way turns the rule on
 * the board's own output: the grow gesture reaches 240 down at step 48 and 288
 * at step 96, leaving 41 and 89 of clearance against margins of 48 and 96, so
 * growing upward refuses at both. `PLACEMENT.md`'s wording is literal — the
 * margin is one GRID step.
 */
export const MIN_CLEARANCE = GRID_STEP;

/**
 * The id a new card is judged under, before it has one. It is not a node, so `findCrowdings` judges
 * it absolutely rather than against a position it never had.
 */
export const NEW_CARD = "__new_card__";

/** Whether a new card may land at `at`: the test a placement click passes or fails. */
export const isClearSpot = (positions: ReadonlyMap<string, Point>, at: Point): boolean =>
  findCrowdings(positions, new Map([[NEW_CARD, at]])).length === 0;

export const findCrowdings = (
  positions: ReadonlyMap<string, Point>,
  landing: ReadonlyMap<string, Point>,
): Crowding[] =>
  [...landing].flatMap(([moving, to]) => {
    const from = positions.get(moving);

    return [...positions].flatMap<Crowding>(([blocking, at]) => {
      if (blocking === moving || landing.has(blocking)) return [];

      const gap = getClearanceBetween(to, at);
      if (gap >= MIN_CLEARANCE) return [];

      // A card that was already somewhere may return to a crowding it had; a new
      // one has never occupied anything, so there is nothing to grandfather.
      return !from || gap < getClearanceBetween(from, at) ? [{ moving, blocking, gap }] : [];
    });
  });

/**
 * Where the two cards a spliced line joins have to move, so the new one fits.
 *
 * **The one gesture allowed to move something the user did not** _(N4d,
 * decided 2026-09-07)_. Fitting a third drawn extent between two arranged cards
 * needs one drawn extent and two margins of vertical room where an arranged
 * board has one margin, so a splice can never obey N4 by finding a gap — there
 * is never one. Landing the card BESIDE the line instead keeps P1 whole and
 * gives a shape nobody asked for; exempting the splice makes the gesture most
 * likely to crowd a board the one gesture that may.
 *
 * It is defensible because dropping a component on the line joining two cards is
 * acting on the relationship between exactly those two — they are not cards
 * nobody touched. Every other gesture still moves only what was moved.
 *
 * **Each neighbour moves along the axis that already separates it**, by what the
 * gap is short, rounded up to the step so the card lands on the ladder. A
 * neighbour already clear does not move: a splice on a long edge should not
 * shove a board about for nothing.
 */
export const withSpliceRoom = (
  positions: ReadonlyMap<string, Point>,
  at: Point,
  nodeIds: readonly string[],
  step: SnapStep,
): Map<string, Point> =>
  new Map(
    nodeIds.flatMap((nodeId) => {
      const from = positions.get(nodeId);
      if (!from) return [];

      const gap = getClearanceBetween(at, from);
      if (gap >= MIN_CLEARANCE) return [];

      const shortfall = snapUp(MIN_CLEARANCE - gap, step);
      const [awayX, awayY] = [from.x - at.x, from.y - at.y];
      // The axis that already separates them, so a card above moves further up
      // rather than sideways — which is the direction the user can predict.
      const isMostlyVertical = Math.abs(awayY) >= Math.abs(awayX);
      const getSign = (value: number) => (value < 0 ? -1 : 1);

      return [
        [
          nodeId,
          isMostlyVertical
            ? { x: from.x, y: from.y + getSign(awayY) * shortfall }
            : { x: from.x + getSign(awayX) * shortfall, y: from.y },
        ] as const,
      ];
    }),
  );
