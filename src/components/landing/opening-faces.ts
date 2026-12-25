import { buildStandUpTransform, clamp, LOGO, type Segment } from "./opening-numbers";

import type { Point } from "@/board/projection";

/** The plane's transform under the world's perspective, as the browser applies it to the plane. */
export interface FaceProjection {
  plane: DOMMatrix;
  distanceUnits: number;
  origin: Point;
}

/** How a side of the block is painted: its gradient and the lit lines along two of its edges. */
export interface SidePaint {
  widthUnits: number;
  stops: readonly (readonly [number, string])[];
  edges: { leftUnits: number; leftColour: string; bottomUnits: number; bottomColour: string };
}

/** A rectangle that stands on the plane: a side of the block or a glass wall. */
interface StandingFace {
  /** Its transform inside the plane, from its own top-left corner. */
  transform: string;
  widthUnits: number;
  /** Where along its foot it is sorted: a side and the wall on the same segment sort as one. */
  footMiddleUnits: number;
  /** The gradient from its foot to its top. */
  stops: readonly (readonly [number, string])[];
  opacityShare: number;
  /** The rows painted, from its foot; the gradient still spans the whole face. */
  rows?: { fromUnits: number; toUnits: number };
  edges?: SidePaint["edges"];
}

/** What the walls and the sides look like at one moment of the film. */
interface StandingFacesInput {
  segments: readonly Segment[];
  sidePaints: readonly SidePaint[];
  /** The direction the camera looks along the floor. */
  view: Point;
  blockHeightUnits: number;
  wallHeightUnits: number;
  wallOpacityShare: number;
  drawnLengthUnits: number;
}

/** An opaque side reaches this far past both ends, so its neighbours' antialiased edges leave no seam. */
const SIDE_OVERLAP_PX = 1.5;
const WALL_RIM_SHARE = 0.965;
/** A glass wall: bright at the floor, faint above it, with a lit rim at the top. */
const WALL_STOPS = [
  [0, "#7ad1ff66"],
  [0.55, "#7ad1ff24"],
  [0.95, "#7ad1ff14"],
  [WALL_RIM_SHARE, "#c8ecff"],
  [1, "#c8ecff"],
] as const;
const WALL_RIM_UNITS = LOGO.block * WALL_RIM_SHARE;

/**
 * Splits the faces at the top's height. The camera looks down, so what stands above the top is in
 * front of it and what stands below is behind it. A wall's lit rim stays in front until the walls
 * fade, so that it hands over to the top's own rim without a gap.
 */
export const buildStandingFaces = ({
  segments,
  sidePaints,
  view,
  blockHeightUnits,
  wallHeightUnits,
  wallOpacityShare,
  drawnLengthUnits,
}: StandingFacesInput): { behindTop: StandingFace[]; inFrontOfTop: StandingFace[] } => {
  const isFacingViewer = (segment: Segment) =>
    segment.normal.x * view.x + segment.normal.y * view.y > 0.004;
  const sides =
    blockHeightUnits > 0.5
      ? segments.flatMap((segment, i) => {
          const paint = sidePaints[i];
          if (!paint || !isFacingViewer(segment)) return [];
          const transform = `${buildStandUpTransform(segment)} scaleY(${(blockHeightUnits / LOGO.block).toFixed(4)})`;
          return [{ ...paint, transform, footMiddleUnits: segment.length / 2, opacityShare: 1 }];
        })
      : [];
  const topRowUnits =
    wallHeightUnits > 0
      ? Math.min(WALL_RIM_UNITS, (blockHeightUnits * LOGO.block) / wallHeightUnits)
      : WALL_RIM_UNITS;
  const walls =
    wallOpacityShare > 0
      ? segments.flatMap((segment) => {
          const drawnShare = clamp((drawnLengthUnits - segment.offsetUnits) / segment.length);
          if (drawnShare <= 0) return [];
          const wall = {
            transform: `${buildStandUpTransform(segment)} scaleY(${(wallHeightUnits / LOGO.block).toFixed(4)})`,
            widthUnits: segment.length * drawnShare,
            footMiddleUnits: segment.length / 2,
            stops: WALL_STOPS,
            opacityShare: wallOpacityShare,
          };
          return [
            { ...wall, rows: { fromUnits: 0, toUnits: topRowUnits } },
            { ...wall, rows: { fromUnits: topRowUnits, toUnits: LOGO.block } },
          ];
        })
      : [];
  return {
    behindTop: [...sides, ...walls.filter((wall) => wall.rows.fromUnits === 0)],
    inFrontOfTop: walls.filter((wall) => wall.rows.fromUnits > 0),
  };
};

export const toScreenPoint = (
  projection: FaceProjection,
  toWorld: DOMMatrix,
  x: number,
  y: number,
) => {
  const point = toWorld.transformPoint(new DOMPoint(x, y, 0, 1));
  const perspectiveDivisor = 1 - point.z / projection.distanceUnits;
  return {
    x: projection.origin.x + (point.x - projection.origin.x) / perspectiveDivisor,
    y: projection.origin.y + (point.y - projection.origin.y) / perspectiveDivisor,
    depth: point.z,
  };
};

/**
 * Paints standing faces from the farthest to the nearest, and faces that sort as one in the order
 * given. The browser's own sorting of planes that cut each other splits them and loses pieces on
 * some phones, so the faces are projected here and painted in an order that does not depend on the
 * device. Each face is painted in its own coordinates through the affine map of three of its
 * corners: at the world's perspective distance the fourth lands within a fraction of a pixel.
 */
export const drawStandingFaces = (
  context: CanvasRenderingContext2D,
  projection: FaceProjection,
  faces: readonly StandingFace[],
) => {
  const placed = faces.map((face) => {
    const toWorld = projection.plane.multiply(new DOMMatrix(face.transform));
    const toFacePoint = (x: number, y: number) => toScreenPoint(projection, toWorld, x, y);
    return { face, toFacePoint, depth: toFacePoint(face.footMiddleUnits, 0).depth };
  });
  placed.sort((near, far) => near.depth - far.depth);
  placed.forEach(({ face, toFacePoint }) => {
    const { widthUnits, edges } = face;
    const heightUnits = LOGO.block;
    const origin = toFacePoint(0, 0);
    const right = toFacePoint(widthUnits, 0);
    const down = toFacePoint(0, heightUnits);
    const across = { x: (right.x - origin.x) / widthUnits, y: (right.y - origin.y) / widthUnits };
    const up = { x: (down.x - origin.x) / heightUnits, y: (down.y - origin.y) / heightUnits };
    if (Math.abs(across.x * up.y - across.y * up.x) < 1e-6) return;
    context.save();
    context.globalAlpha = face.opacityShare;
    context.transform(across.x, across.y, up.x, up.y, origin.x, origin.y);
    const gradient = context.createLinearGradient(0, 0, 0, heightUnits);
    face.stops.forEach(([offset, colour]) => gradient.addColorStop(offset, colour));
    context.fillStyle = gradient;
    const rows = face.rows ?? { fromUnits: 0, toUnits: heightUnits };
    const overlapUnits = edges ? SIDE_OVERLAP_PX / Math.hypot(across.x, across.y) : 0;
    context.fillRect(
      -overlapUnits,
      rows.fromUnits,
      widthUnits + 2 * overlapUnits,
      rows.toUnits - rows.fromUnits,
    );
    if (edges && edges.leftUnits > 0) {
      context.fillStyle = edges.leftColour;
      context.fillRect(0, 0, edges.leftUnits, heightUnits);
    }
    if (edges && edges.bottomUnits > 0) {
      context.fillStyle = edges.bottomColour;
      context.fillRect(0, heightUnits - edges.bottomUnits, widthUnits, edges.bottomUnits);
    }
    context.restore();
  });
};

/** Sizes a canvas to the screen at the device's pixel ratio, and empties it. */
/** A full-screen canvas redrawn every frame: past two pixels a point a phone pays more than it shows. */
const MAX_PIXEL_RATIO = 2;

export const clearFaceCanvas = (canvas: HTMLCanvasElement, context: CanvasRenderingContext2D) => {
  const pixelRatio = Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1);
  const widthPx = Math.round(window.innerWidth * pixelRatio);
  const heightPx = Math.round(window.innerHeight * pixelRatio);
  if (canvas.width !== widthPx || canvas.height !== heightPx) {
    canvas.width = widthPx;
    canvas.height = heightPx;
  }
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, window.innerWidth, window.innerHeight);
};

/** Clears a face canvas and draws its faces, over whatever `drawUnder` paints first. */
export const drawFaceLayer = (
  layer: { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D | null },
  projection: FaceProjection,
  faces: readonly StandingFace[],
  drawUnder?: (context: CanvasRenderingContext2D) => void,
) => {
  if (!layer.context) return;
  clearFaceCanvas(layer.canvas, layer.context);
  drawUnder?.(layer.context);
  drawStandingFaces(layer.context, projection, faces);
};
