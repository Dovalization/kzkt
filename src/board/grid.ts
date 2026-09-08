import type { Point } from "@/board/projection";

/**
 * The grid the board draws, and the one nodes land on.
 *
 * **One constant with three readers**, which it was not: `48` lived as
 * `GRID_MINOR_STEP` in `render/board-layer.ts` and again as `GROUP_PADDING` in
 * `board/layout.ts`, whose comment said plainly that it was "kept in step by eye
 * rather than a shared import" because `board/` cannot import from `render/`.
 *
 * The forbidden direction is that one. `render/` may import from `board/` and
 * already does — `projection`, `edge-geometry` — so the constant lives here and
 * the by-eye coupling goes. Snapping would have made a third copy, which is
 * what finally gave it a reason.
 */

/**
 * The steps somebody may choose, and it is a LADDER rather than a range.
 *
 * **Each step divides the next**, which is load-bearing rather than tidy: a
 * coordinate produced at 96 is also a valid coordinate at 12, so two people
 * editing one design with different steps never drag each other's nodes around.
 * A free numeric field would not give that — 50 and 48 fight forever.
 */
export const SNAP_STEPS = [12, 24, 48, 96] as const;
export type SnapStep = (typeof SNAP_STEPS)[number];

/**
 * The drawn minor grid, and the default step.
 *
 * A visible grid that nothing aligns to is a grid that is lying about what it
 * is, so the two are one constant: the default step IS the line you can see.
 *
 * **24 rather than 48, and it is a feel decision rather than a geometric one.**
 * A card is CENTRED on its coordinate, so what would land on a line is the
 * HALF-dimension. At 192 × 120 that was 96 and 60, only `12` divides 60, and
 * `docs/MILESTONE-31.5.md` was right to call edges-on-lines something nobody is
 * looking for. The card is 192 × 144 as of Phase 48 and its halves, 96 and 72,
 * do sit on 24's lines — chosen for the card, not for the step. 24 is chosen
 * for the two things that were always the reason: a minimum move of an eighth
 * of a card rather than a quarter, and paddings that are whole numbers of cells
 * (`board/layout.ts`) instead of a cell and a half-cell.
 */
export const GRID_STEP: SnapStep = 24;

/** Every fifth line is drawn brighter. `render/board-layer.ts` reads this. */
export const GRID_MAJOR_EVERY = 5;

/**
 * The finest step, reached by holding a modifier.
 *
 * **Not free placement.** Free placement is what produced `x: 128.34719` in the
 * first place, and the point of all of this is that a coordinate should be a
 * number somebody could have chosen. The escape hatch is finer, never off.
 */
export const FINEST_STEP: SnapStep = SNAP_STEPS[0];

/**
 * The `=== 0` is not defensive noise: `Math.round(-0.41) * 12` is **negative
 * zero**, which YAML emits as `-0`, and which `Object.is` says is not `0`. A
 * node dragged just left of the origin would write a coordinate that compares
 * unequal to the one just right of it. Found by a test asserting `% step`.
 */
export const snapTo = (value: number, step: SnapStep): number => {
  const snapped = Math.round(value / step) * step;
  return snapped === 0 ? 0 : snapped;
};

/**
 * A DISTANCE on the ladder, never shortened.
 *
 * For a reach or a separation rather than a coordinate. Rounding 223 to the
 * nearest 96 is 192, and a card put 192 from another draws over it by seven —
 * `snapTo` is for where a thing sits, this is for how far apart two things
 * have to be, which may grow to land on a line and must not shrink. The same
 * `=== 0` as `snapTo`, for the same negative zero.
 */
export const snapUp = (distance: number, step: SnapStep): number => {
  const snapped = Math.ceil(distance / step) * step;
  return snapped === 0 ? 0 : snapped;
};

export const snapPoint = (point: Point, step: SnapStep): Point => ({
  x: snapTo(point.x, step),
  y: snapTo(point.y, step),
});

/** Whether a point is already where snapping would put it. */
export const isSnapped = (point: Point, step: SnapStep): boolean =>
  point.x === snapTo(point.x, step) && point.y === snapTo(point.y, step);
