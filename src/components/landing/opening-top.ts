import { type FaceProjection, toScreenPoint } from "./opening-faces";
import { LOGO, WORDMARK } from "./opening-numbers";

import type { Point } from "@/board/projection";

const UNITS_PER_WORDMARK = LOGO.width / WORDMARK.width;
/** How far from the wordmark's middle the projection's local slope is read. */
const SLOPE_STEP_UNITS = 100;

/** The corners of the wordmark's outline, in its own units, from the path that draws it. */
export const parseWordmarkPoints = (path: string): Point[] =>
  path
    .replace(/^M|Z$/g, "")
    .split("L")
    .map((pair) => {
      const [x = 0, y = 0] = pair.trim().split(/\s+/).map(Number);
      return { x, y };
    });

const getDistanceUnits = (from: Point, to: Point) => Math.hypot(to.x - from.x, to.y - from.y);

/** The point a share of the way round the closed outline, and the edge it lies on. */
export const getPointAlong = (points: readonly Point[], share: number) => {
  const edges = points.map((from, i) => {
    const to = points[(i + 1) % points.length] ?? from;
    return { from, to, lengthUnits: getDistanceUnits(from, to) };
  });
  const totalUnits = edges.reduce((sum, edge) => sum + edge.lengthUnits, 0);
  const targetUnits = Math.min(1, Math.max(0, share)) * totalUnits;
  const starts = edges.map((_, i) =>
    edges.slice(0, i).reduce((sum, edge) => sum + edge.lengthUnits, 0),
  );
  const found = edges.findIndex((edge, i) => targetUnits <= (starts[i] ?? 0) + edge.lengthUnits);
  const edgeIndex = found === -1 ? edges.length - 1 : found;
  const edge = edges[edgeIndex];
  if (!edge) return { point: points[0] ?? { x: 0, y: 0 }, edgeIndex: 0 };
  const intoEdgeUnits = targetUnits - (starts[edgeIndex] ?? 0);
  const edgeShare = edge.lengthUnits > 0 ? Math.min(1, intoEdgeUnits / edge.lengthUnits) : 0;
  const point = {
    x: edge.from.x + (edge.to.x - edge.from.x) * edgeShare,
    y: edge.from.y + (edge.to.y - edge.from.y) * edgeShare,
  };
  return { point, edgeIndex };
};

/**
 * Maps the top of the block onto the screen without a 3D layer, which some phones fail to raster.
 * Its group takes the projection's affine fit at the wordmark's middle, exact once the camera is
 * flat. Every path in the wordmark's shape takes corners projected exactly and mapped back through
 * that fit, so the outline lands where the 3D top did while the camera is tilted. The share of the
 * outline drawn is read on that corrected path, so its tip stays on the walls' tip.
 */
export const buildTopFrame = ({
  projection,
  liftUnits,
  points,
  drawnShare,
}: {
  projection: FaceProjection;
  liftUnits: number;
  points: readonly Point[];
  drawnShare: number;
}) => {
  const toWorld = projection.plane.multiply(
    new DOMMatrix(`translateZ(${liftUnits}px) scale(${UNITS_PER_WORDMARK})`),
  );
  const toScreen = (point: Point) => toScreenPoint(projection, toWorld, point.x, point.y);
  const middle = { x: WORDMARK.width / 2, y: WORDMARK.height / 2 };
  const origin = toScreen(middle);
  const across = toScreen({ x: middle.x + SLOPE_STEP_UNITS, y: middle.y });
  const down = toScreen({ x: middle.x, y: middle.y + SLOPE_STEP_UNITS });
  const a = (across.x - origin.x) / SLOPE_STEP_UNITS;
  const b = (across.y - origin.y) / SLOPE_STEP_UNITS;
  const c = (down.x - origin.x) / SLOPE_STEP_UNITS;
  const d = (down.y - origin.y) / SLOPE_STEP_UNITS;
  const e = origin.x - a * middle.x - c * middle.y;
  const f = origin.y - b * middle.x - d * middle.y;
  const determinant = a * d - b * c || 1;
  const toGroupPoint = (screen: Point): Point => {
    const x = screen.x - e;
    const y = screen.y - f;
    return { x: (d * x - c * y) / determinant, y: (a * y - b * x) / determinant };
  };
  const corrected = points.map((point) => toGroupPoint(toScreen(point)));
  const path = `M${corrected.map((point) => `${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join("L")}Z`;

  const tip = getPointAlong(points, drawnShare);
  const tipOnPath = toGroupPoint(toScreen(tip.point));
  const edgeLengths = corrected.map((from, i) =>
    getDistanceUnits(from, corrected[(i + 1) % corrected.length] ?? from),
  );
  const totalUnits = edgeLengths.reduce((sum, lengthUnits) => sum + lengthUnits, 0);
  const beforeTipUnits =
    edgeLengths.slice(0, tip.edgeIndex).reduce((sum, lengthUnits) => sum + lengthUnits, 0) +
    getDistanceUnits(corrected[tip.edgeIndex] ?? tipOnPath, tipOnPath);
  const drawnPathShare = totalUnits > 0 ? Math.min(1, beforeTipUnits / totalUnits) : 0;

  const matrix = [a, b, c, d, e, f].map((value) => value.toFixed(5)).join(" ");
  return { transform: `matrix(${matrix})`, path, drawnPathShare };
};
