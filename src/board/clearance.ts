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
 * `docs/reference/UI.md` §7, N4.
 */

/**
 * The gap between two drawn extents, on the axis that separates them.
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
 * **`>=` the margin, not `>`.** The layout computes exactly one step and the
 * grow gesture lands at exactly one step, so a strict test refuses the board's
 * own output.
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
