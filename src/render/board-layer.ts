import { type Graphics } from "pixi.js";

import { GRID_MAJOR_EVERY, GRID_STEP } from "@/board/grid";
import {
  type Camera,
  type Point,
  type Projector,
  type ScreenSize,
  type WorldRect,
} from "@/board/projection";

import { PALETTE } from "./theme";

/**
 * The ground plane: field, grid, and the falloff that gives the board a centre.
 */

// `board/` owns the grid now — one constant, three readers. `render/` may
// import from `board/` and already does; the forbidden direction is the other.
const GRID_MINOR_STEP = GRID_STEP;
const GRID_MAJOR_STEP = GRID_MINOR_STEP * GRID_MAJOR_EVERY;

const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;

const getRamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max((value - low) / Math.max(high - low, 1e-6), 0), 1);

/**
 * How much a line dims with distance from what the camera is looking at.
 *
 * This replaces a depth fade that had stopped being able to fade. It read
 * `depthAt` and interpolated near-to-far brightness, which under a pitched
 * camera is not decoration — it is how a vanishing point reads as distance
 * rather than as a skewed rectangle. Square-on, `depthAt` returns ONE value for
 * every point on the ground plane, so `near` and `far` were equal and the whole
 * thing evaluated to its own `bright` argument on every line. Twenty lines of
 * machinery computing a constant.
 *
 * Distance from the FOCUS is the spatial quantity that still varies, and it is
 * honest about what it encodes: not how far away the board is — it is flat and
 * uniformly far — but how far from the middle of your attention.
 *
 * Each family measures along its own axis, because that is the only distance a
 * full-length line has: a vertical line is everywhere the same distance from
 * `focusX`, so there is nothing to interpolate along its length. The two
 * families together darken the corners, where both are far, and leave the
 * middle lit.
 *
 * Gentle on purpose. Panning moves the focus, so anything steeper would make
 * the grid pulse as you drag rather than sit still under the nodes.
 */
const FALLOFF = { centreShare: 1, boundaryShare: 0.45 };

/**
 * Minor lines fade out once they are too close together to read as a grid.
 *
 * At the minimum zoom of 0.25 a 48-unit step is twelve screen pixels, which is
 * not a grid — it is a hatch, and it moirés against the pixel raster as you
 * pan. The majors are five steps apart, so they are sixty pixels at that zoom
 * and carry the board on their own.
 *
 * This is the zoom response the flat fade never had, and it is the honest one
 * under this camera: zoom is a real change in how much you can see, where depth
 * is not a quantity the ground plane has any more. Below `hidden` the minors are
 * not drawn at all rather than drawn at an alpha nobody can see — same picture,
 * a hundred and eighty fewer strokes at the zoom that needs them least.
 */
const MINOR_SPACING_PX = { hidden: 10, full: 22 };

/** Alpha at the focus, before the falloff scales it down toward the edges. */
const GRID_ALPHA = { major: 0.4, minor: 0.24 };

interface GridLine {
  from: Point;
  to: Point;
  major: boolean;
  /** Already scaled by distance from the focus, so the draw loop just multiplies. */
  falloff: number;
}

/**
 * The world rectangle the screen can see, plus a step of margin.
 *
 * Derived rather than fixed. It used to be `{ near: 700, far: 2600, lateral:
 * 2600 }` — asymmetric, because a pitched camera sits BEHIND its focus, and a
 * board reaching as far toward the viewer as away from them would have put its
 * near edge on the lens where scale goes to infinity.
 *
 * Square-on there is no near edge and no horizon, and the constant became a
 * bug rather than merely stale: at the minimum zoom the screen sees about 7,600
 * world units across and the board was 5,200 wide, so the field's own edge sat
 * on screen with bare background past it. Vertically it was worse, because 700
 * toward the viewer against 2,600 away is visibly off-centre.
 *
 * Two opposite screen corners give the rectangle exactly — square-on, the
 * visible region IS an axis-aligned rectangle in world space, which is the
 * other thing the reduction bought.
 */
export const getVisibleRect = (projector: Projector, screen: ScreenSize): WorldRect | null => {
  const topLeft = projector.unproject({ x: 0, y: 0 });
  const bottomRight = projector.unproject({ x: screen.width, y: screen.height });
  if (!topLeft || !bottomRight) return null;

  // A step of margin, so a line arrives already at full width instead of
  // appearing at the screen edge mid-pan.
  return {
    minX: Math.min(topLeft.x, bottomRight.x) - GRID_MINOR_STEP,
    maxX: Math.max(topLeft.x, bottomRight.x) + GRID_MINOR_STEP,
    minY: Math.min(topLeft.y, bottomRight.y) - GRID_MINOR_STEP,
    maxY: Math.max(topLeft.y, bottomRight.y) + GRID_MINOR_STEP,
  };
};

const getStepsBetween = (from: number, to: number, step: number): number[] => {
  const first = Math.ceil(from / step);
  const last = Math.floor(to / step);
  return Array.from({ length: Math.max(last - first + 1, 0) }, (_, index) => first + index);
};

/**
 * One family of lines, at one step, already carrying its falloff.
 *
 * `step` rather than a fixed minor step with a modulo test, because when the
 * minors are skipped the majors have to be walked at their own spacing — a
 * modulo over a step nobody is drawing would iterate five times as many indices
 * to keep one in five.
 */
const getLinesAt = (rect: WorldRect, camera: Camera, step: number, major: boolean): GridLine[] => {
  const halfWidth = (rect.maxX - rect.minX) / 2;
  const halfHeight = (rect.maxY - rect.minY) / 2;
  const getFade = (offset: number, halfExtent: number) =>
    lerp(FALLOFF.centreShare, FALLOFF.boundaryShare, getRamp(Math.abs(offset), 0, halfExtent));

  return [
    ...getStepsBetween(rect.minX, rect.maxX, step).map((index) => ({
      from: { x: index * step, y: rect.minY },
      to: { x: index * step, y: rect.maxY },
      major,
      falloff: getFade(index * step - camera.focusX, halfWidth),
    })),
    ...getStepsBetween(rect.minY, rect.maxY, step).map((index) => ({
      from: { x: rect.minX, y: index * step },
      to: { x: rect.maxX, y: index * step },
      major,
      falloff: getFade(index * step - camera.focusY, halfHeight),
    })),
  ];
};

export const renderBoard = (
  board: Graphics,
  projector: Projector,
  camera: Camera,
  screen: ScreenSize,
): void => {
  board.clear();

  const rect = getVisibleRect(projector, screen);
  if (!rect) return;

  const corners = [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
  ].map((corner) => projector.project(corner));

  const [first, ...rest] = corners;
  if (!first) return;

  board.moveTo(first.x, first.y);
  rest.forEach((point) => board.lineTo(point.x, point.y));
  board.closePath().fill(PALETTE.field);

  // Uniform across the plane, so it is asked once rather than per line.
  const scale = projector.getScaleAt({ x: camera.focusX, y: camera.focusY });
  const minorShare = getRamp(
    GRID_MINOR_STEP * scale,
    MINOR_SPACING_PX.hidden,
    MINOR_SPACING_PX.full,
  );

  const lines = [
    // Minors first, so the majors overdraw them at every crossing.
    ...(minorShare > 0 ? getLinesAt(rect, camera, GRID_MINOR_STEP, false) : []),
    ...getLinesAt(rect, camera, GRID_MAJOR_STEP, true),
  ];

  lines.forEach((line) => {
    const fromScreen = projector.project(line.from);
    const toScreen = projector.project(line.to);
    const alpha = line.falloff * (line.major ? GRID_ALPHA.major : GRID_ALPHA.minor * minorShare);

    board
      .moveTo(fromScreen.x, fromScreen.y)
      .lineTo(toScreen.x, toScreen.y)
      .stroke({
        color: line.major ? PALETTE.gridMajor : PALETTE.gridMinor,
        width: Math.max(line.major ? 0.6 : 0.4, (line.major ? 1.4 : 0.9) * scale),
        alpha,
        cap: "round",
      });
  });
};
