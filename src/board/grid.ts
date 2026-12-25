import type { Point } from "@/board/projection";

/**
 * The grid the board draws, and the one nodes land on.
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
 */
export const GRID_STEP: SnapStep = 24;

/** Every fifth line is drawn brighter. `render/board-layer.ts` reads this. */
export const GRID_MAJOR_EVERY = 5;

/** The lines' alpha at the focus, before the falloff scales it down toward the edges. */
export const GRID_ALPHA = { major: 0.2, minor: 0.24 };

/**
 * Minor lines fade out once they are too close together to read as a grid, in screen pixels.
 *
 * At the minimum zoom of 0.25 a 48-unit step is twelve screen pixels, which is
 * not a grid — it is a hatch, and it moirés against the pixel raster as you
 * pan. The majors are five steps apart, so they are sixty pixels at that zoom
 * and carry the board on their own.
 */
export const MINOR_SPACING_PX = { hidden: 10, full: 22 };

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
