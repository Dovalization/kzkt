import { GRID_MAJOR_EVERY } from "@/board/grid";

import { type FaceProjection, toScreenPoint } from "./opening-faces";
import { FLOOR_BOX } from "./opening-stage";

import type { Point } from "@/board/projection";

/** Where the floor reaches on the plane, as the box its lines used to fill. */
const FLOOR_EXTENT = { ...FLOOR_BOX, width: 6000, height: 4000 };
const PICTURE_TILES = 8;

interface FloorPicture {
  source: CanvasImageSource;
  sourceWidthPx: number;
  sourceHeightPx: number;
}

export interface PlacedPicture {
  leftUnits: number;
  topUnits: number;
  widthUnits: number;
  heightUnits: number;
  alphaShare: number;
}

export interface FloorView {
  grid: { cellUnits: number; lineUnits: number; origin: Point };
  majorAlphaShare: number;
  minorAlphaShare: number;
  light?: PlacedPicture;
  glow?: PlacedPicture;
  pool: PlacedPicture;
  shadow: PlacedPicture;
}

const readColour = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** A picture made once: a radial fade, as the floor's glow and pool were drawn by CSS. */
const createFade = (
  widthPx: number,
  heightPx: number,
  radiusShare: { x: number; y: number },
  stops: readonly (readonly [number, string])[],
): FloorPicture => {
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = heightPx;
  const context = canvas.getContext("2d");
  if (context) {
    const radius = widthPx * radiusShare.x;
    context.translate(widthPx / 2, heightPx / 2);
    context.scale(1, (heightPx * radiusShare.y) / radius);
    const fade = context.createRadialGradient(0, 0, 0, 0, 0, radius);
    stops.forEach(([share, colour]) => fade.addColorStop(share, colour));
    context.fillStyle = fade;
    context.fillRect(-widthPx, -heightPx * 4, widthPx * 2, heightPx * 8);
  }
  return { source: canvas, sourceWidthPx: widthPx, sourceHeightPx: heightPx };
};

/** Draws a picture lying on the plane, one affine piece per tile, so the perspective stays true. */
const drawOnPlane = (
  context: CanvasRenderingContext2D,
  toScreen: (x: number, y: number) => Point,
  picture: FloorPicture,
  placed: PlacedPicture,
) => {
  if (placed.alphaShare <= 0.002) return;
  const base = context.getTransform();
  context.save();
  context.globalAlpha = Math.min(1, placed.alphaShare);
  const tileWidthUnits = placed.widthUnits / PICTURE_TILES;
  const tileHeightUnits = placed.heightUnits / PICTURE_TILES;
  const tileWidthPx = picture.sourceWidthPx / PICTURE_TILES;
  const tileHeightPx = picture.sourceHeightPx / PICTURE_TILES;
  Array.from({ length: PICTURE_TILES * PICTURE_TILES }, (_, index) => {
    const column = index % PICTURE_TILES;
    const row = Math.floor(index / PICTURE_TILES);
    const left = placed.leftUnits + column * tileWidthUnits;
    const top = placed.topUnits + row * tileHeightUnits;
    const corner = toScreen(left, top);
    const across = toScreen(left + tileWidthUnits, top);
    const down = toScreen(left, top + tileHeightUnits);
    context.setTransform(base);
    context.transform(
      across.x - corner.x,
      across.y - corner.y,
      down.x - corner.x,
      down.y - corner.y,
      corner.x,
      corner.y,
    );
    context.drawImage(
      picture.source,
      column * tileWidthPx,
      row * tileHeightPx,
      tileWidthPx,
      tileHeightPx,
      0,
      0,
      1.004,
      1.004,
    );
  });
  context.restore();
};

/** Fills the floor's lines of one spacing, each a thin band on the plane. */
const drawLines = (
  context: CanvasRenderingContext2D,
  toScreen: (x: number, y: number) => Point,
  stepUnits: number,
  lineUnits: number,
  origin: Point,
) => {
  if (stepUnits <= 0) return;
  const { left, top, width, height } = FLOOR_EXTENT;
  const firstX = left + ((((origin.x - left) % stepUnits) + stepUnits) % stepUnits);
  const firstY = top + ((((origin.y - top) % stepUnits) + stepUnits) % stepUnits);
  const addBand = (corners: readonly Point[]) => {
    const [first, ...rest] = corners.map((corner) => toScreen(corner.x, corner.y));
    if (!first) return;
    context.moveTo(first.x, first.y);
    rest.forEach((corner) => context.lineTo(corner.x, corner.y));
    context.closePath();
  };
  const countFrom = (first: number, end: number) =>
    Math.max(0, Math.ceil((end - first) / stepUnits));
  context.beginPath();
  Array.from({ length: countFrom(firstX, left + width) }, (_, index) => {
    const x = firstX + index * stepUnits;
    addBand([
      { x, y: top },
      { x: x + lineUnits, y: top },
      { x: x + lineUnits, y: top + height },
      { x, y: top + height },
    ]);
  });
  Array.from({ length: countFrom(firstY, top + height) }, (_, index) => {
    const y = firstY + index * stepUnits;
    addBand([
      { x: left, y },
      { x: left + width, y },
      { x: left + width, y: y + lineUnits },
      { x: left, y: y + lineUnits },
    ]);
  });
  context.fill();
};

/**
 * The floor of the opening in one canvas: its lines, the writing light, the glow, the pool and
 * the shadow, each projected with the camera. A layer in the browser's own 3D was rastered in
 * tiles, and a phone lost pieces of them while the board loaded.
 */
export const createFloorPainter = (light: HTMLCanvasElement, shadow: HTMLCanvasElement) => {
  const majorColour = readColour("--canvas-grid-major", "#3b5f86");
  const minorColour = readColour("--canvas-grid-minor", "#1d2b3d");
  const glow = createFade(500, 500, { x: Math.SQRT1_2, y: Math.SQRT1_2 }, [
    [0, "#7ad1ff5c"],
    [0.24, "#4a90d02e"],
    [0.46, "#2a509014"],
    [0.68, "#2a509000"],
  ]);
  const pool = createFade(1100, 620, { x: 0.5, y: 0.5 }, [
    [0, "#3d7fb04d"],
    [0.45, "#2a5f8c26"],
    [0.72, "#2a5f8c00"],
  ]);
  const lightPicture = { source: light, sourceWidthPx: light.width, sourceHeightPx: light.height };
  const shadowPicture = {
    source: shadow,
    sourceWidthPx: shadow.width,
    sourceHeightPx: shadow.height,
  };

  return (context: CanvasRenderingContext2D, projection: FaceProjection, view: FloorView) => {
    const toScreen = (x: number, y: number) => toScreenPoint(projection, projection.plane, x, y);
    const { cellUnits, lineUnits, origin } = view.grid;
    [
      { colour: majorColour, alphaShare: view.majorAlphaShare, stepUnits: cellUnits },
      {
        colour: minorColour,
        alphaShare: view.minorAlphaShare,
        stepUnits: cellUnits / GRID_MAJOR_EVERY,
      },
    ].forEach(({ colour, alphaShare, stepUnits }) => {
      if (alphaShare <= 0.002) return;
      context.save();
      context.globalAlpha = Math.min(1, alphaShare);
      context.fillStyle = colour;
      drawLines(context, toScreen, stepUnits, lineUnits, origin);
      context.restore();
    });
    if (view.light) drawOnPlane(context, toScreen, lightPicture, view.light);
    if (view.glow) drawOnPlane(context, toScreen, glow, view.glow);
    drawOnPlane(context, toScreen, pool, view.pool);
    drawOnPlane(context, toScreen, shadowPicture, view.shadow);
  };
};
