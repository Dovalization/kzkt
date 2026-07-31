import { type Graphics } from "pixi.js";

import { type Camera, type Projector } from "@/engine/projection";

import { PALETTE } from "./palette";

/**
 * The ground plane: field, grid, and the depth cue that makes a vanishing point
 * read as distance rather than as a skewed rectangle.
 */

/**
 * Board extent in world units, relative to the camera focus.
 *
 * Asymmetric on purpose. The camera sits behind the focus at ground distance
 * `distance * cos(pitch)`, so a board that reaches as far toward the viewer as
 * it does away from them puts its near edge on top of the lens — where scale
 * goes to infinity and the grid fans out into noise. Reaching further away
 * than toward is also what you actually want to see under a pitched camera.
 */
const BOARD = { near: 700, far: 2600, lateral: 2600 };
const GRID_MINOR_STEP = 48;
const GRID_MAJOR_EVERY = 5;
const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;

/**
 * Alpha from depth, so the board recedes rather than tiling flat.
 *
 * Under a pitched camera this is not decoration — near-to-far brightness is
 * how the vanishing point reads as distance instead of as a skewed rectangle.
 */
const depthAlpha = (depth: number, near: number, far: number, bright: number, faint: number) => {
  const t = Math.min(Math.max((depth - near) / Math.max(far - near, 1), 0), 1);
  return lerp(bright, faint, t);
};

interface GridLine {
  from: { x: number; y: number };
  to: { x: number; y: number };
  major: boolean;
}

interface BoardRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const boardRect = (camera: Camera): BoardRect => ({
  minX: camera.focusX - BOARD.lateral,
  maxX: camera.focusX + BOARD.lateral,
  minY: camera.focusY - BOARD.near,
  maxY: camera.focusY + BOARD.far,
});

const stepsBetween = (from: number, to: number): number[] => {
  const first = Math.ceil(from / GRID_MINOR_STEP);
  const last = Math.floor(to / GRID_MINOR_STEP);
  return Array.from({ length: Math.max(last - first + 1, 0) }, (_, index) => first + index);
};

const collectGridLines = (rect: BoardRect): GridLine[] => [
  ...stepsBetween(rect.minX, rect.maxX).map((index) => ({
    from: { x: index * GRID_MINOR_STEP, y: rect.minY },
    to: { x: index * GRID_MINOR_STEP, y: rect.maxY },
    major: index % GRID_MAJOR_EVERY === 0,
  })),
  ...stepsBetween(rect.minY, rect.maxY).map((index) => ({
    from: { x: rect.minX, y: index * GRID_MINOR_STEP },
    to: { x: rect.maxX, y: index * GRID_MINOR_STEP },
    major: index % GRID_MAJOR_EVERY === 0,
  })),
];

export const drawBoard = (board: Graphics, projector: Projector, camera: Camera): void => {
  board.clear();

  const rect = boardRect(camera);
  const corners = [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
  ];
  if (corners.some((corner) => projector.depthAt(corner) <= 0)) return;

  const projected = corners.map((corner) => projector.project(corner));
  const [first, ...rest] = projected;
  if (!first) return;

  board.moveTo(first.x, first.y);
  rest.forEach((point) => board.lineTo(point.x, point.y));
  board.closePath().fill(PALETTE.field);

  const near = projector.depthAt({ x: camera.focusX, y: rect.minY });
  const far = projector.depthAt({ x: camera.focusX, y: rect.maxY });

  // Minors first so the majors overdraw them.
  const lines = collectGridLines(rect);
  [false, true].forEach((major) => {
    lines
      .filter((line) => line.major === major)
      .forEach((line) => {
        if (projector.depthAt(line.from) <= 0 || projector.depthAt(line.to) <= 0) return;

        const from = projector.project(line.from);
        const to = projector.project(line.to);
        const midpoint = {
          x: (line.from.x + line.to.x) / 2,
          y: (line.from.y + line.to.y) / 2,
        };
        const scale = projector.scaleAt(midpoint);
        const depth = projector.depthAt(midpoint);

        board
          .moveTo(from.x, from.y)
          .lineTo(to.x, to.y)
          .stroke({
            color: major ? PALETTE.gridMajor : PALETTE.gridMinor,
            width: Math.max(major ? 0.6 : 0.4, (major ? 1.4 : 0.9) * scale),
            alpha: major
              ? depthAlpha(depth, near, far, 0.34, 0.05)
              : depthAlpha(depth, near, far, 0.2, 0.02),
            cap: "round",
          });
      });
  });
};
