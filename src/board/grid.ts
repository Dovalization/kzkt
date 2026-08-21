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
 * is, so the default is the one already on screen. `docs/MILESTONE-31.5.md`
 * leaves open whether it is too coarse to feel good — a node is 192 wide, so
 * this is a quarter of it as a minimum move.
 */
export const GRID_STEP: SnapStep = 48;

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

export const snapPoint = (point: Point, step: SnapStep): Point => ({
  x: snapTo(point.x, step),
  y: snapTo(point.y, step),
});

/** Whether a point is already where snapping would put it. */
export const isSnapped = (point: Point, step: SnapStep): boolean =>
  point.x === snapTo(point.x, step) && point.y === snapTo(point.y, step);
