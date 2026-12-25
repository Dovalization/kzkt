import { GRID_MAJOR_EVERY } from "@/board/grid";

import {
  addElement,
  addSvgElement,
  BLOBS,
  buildGridBackground,
  FRONT,
  FRONT_HALO,
  FRONT_PATH,
  GRID_LINES,
  LOGO,
  mixHex,
  type Segment,
  WORDMARK,
  wrapTo,
  WRITING_SPARKS,
} from "./opening-numbers";

import type { SidePaint } from "./opening-faces";

/**
 * The logo's shadow on the floor, blurred once into a picture. A blur filter on an element that
 * moves is blurred again on every frame.
 */
export const SHADOW_MARGIN_UNITS = 30;

const drawBlurredShadow = (wordmarkPath: string) => {
  const margin = SHADOW_MARGIN_UNITS;
  const canvas = document.createElement("canvas");
  canvas.width = LOGO.width + 2 * margin;
  canvas.height = LOGO.height + 2 * margin;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  context.filter = "blur(9px)";
  context.translate(margin, margin);
  context.scale(LOGO.width / WORDMARK.width, LOGO.height / WORDMARK.height);
  context.fillStyle = "#02040a";
  context.fill(new Path2D(wordmarkPath));
  return canvas;
};

/** The lit patch of floor around the writing light, in floor pixels: one canvas pixel each. */
export const FLOOR_LIGHT_SIZE_UNITS = 1120;

/** Where the floor's box starts on the plane. Its lines start there until the page's grid is read. */
export const FLOOR_BOX = { left: -2440, top: -1789 };

/**
 * The floor's lines, brighter, fading out from the middle: drawn on one canvas that only moves,
 * in place of a masked grid that was laid out and painted again on every frame. The lines stay
 * where the floor's lines are while the patch moves, so the canvas is drawn again only when it
 * moves.
 */
const buildFloorLight = (canvas: HTMLCanvasElement) => {
  const context = canvas.getContext("2d");
  const major =
    getComputedStyle(document.documentElement).getPropertyValue("--canvas-grid-major").trim() ||
    "#3b5f86";
  const drawn = { key: "" };
  const size = FLOOR_LIGHT_SIZE_UNITS;
  const fade = context?.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / Math.SQRT2,
  );
  fade?.addColorStop(0, "#000");
  fade?.addColorStop(0.28, "#00000077");
  fade?.addColorStop(0.68, "#0000");
  const drawLines = (step: number, alpha: number, first: { x: number; y: number }) => {
    if (!context) return;
    context.globalAlpha = alpha;
    const count = Math.ceil(size / step) + 1;
    Array.from({ length: count }, (_, index) => {
      context.fillRect(first.x + index * step, 0, 1, size);
      context.fillRect(0, first.y + index * step, size, 1);
    });
  };
  return (left: number, top: number, lineAt: { x: number; y: number; cell: number }) => {
    const key = `${left.toFixed(1)} ${top.toFixed(1)} ${lineAt.x} ${lineAt.y} ${lineAt.cell}`;
    const hasNothingToDraw = !context || !fade || key === drawn.key;
    if (hasNothingToDraw) return;
    drawn.key = key;
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, size, size);
    context.fillStyle = major;
    [
      { step: lineAt.cell / GRID_MAJOR_EVERY, alpha: 0.35 },
      { step: lineAt.cell, alpha: 1 },
    ].forEach(({ step, alpha }) => {
      const wrap = wrapTo(step);
      drawLines(step, alpha, { x: wrap(lineAt.x - left), y: wrap(lineAt.y - top) });
    });
    context.globalAlpha = 1;
    context.globalCompositeOperation = "destination-in";
    context.fillStyle = fade;
    context.fillRect(0, 0, size, size);
  };
};

export const buildOpeningStage = (
  cover: HTMLElement,
  segments: Segment[],
  wordmarkPath: string,
) => {
  const field = addElement(
    "div",
    { position: "absolute", inset: "0", background: "var(--canvas-field)" },
    cover,
  );
  const pageGrid = addElement("div", { position: "absolute", inset: "0", opacity: "0" }, field);
  const world = addElement("div", { position: "absolute", inset: "0", overflow: "hidden" }, cover);
  const plane = addElement(
    "div",
    {
      position: "absolute",
      left: "0",
      top: "0",
      width: "0",
      height: "0",
      transformStyle: "preserve-3d",
      transformOrigin: "0 0",
    },
    world,
  );
  const addFaceCanvas = () => {
    const canvas = addElement(
      "canvas",
      { position: "absolute", inset: "0", width: "100%", height: "100%" },
      world,
    );
    const context = canvas.getContext("2d");
    return { canvas, context };
  };
  const floorLayer = addFaceCanvas();
  const patch = document.createElement("canvas");
  patch.width = FLOOR_LIGHT_SIZE_UNITS;
  patch.height = FLOOR_LIGHT_SIZE_UNITS;
  const drawFloorLight = buildFloorLight(patch);
  const shadow = drawBlurredShadow(wordmarkPath);
  const backFaces = addFaceCanvas();
  const sidePaints = segments.map((segment, i) => {
    const before = segments[(i + segments.length - 1) % segments.length] ?? segment;
    const turn =
      segment.direction.y * before.direction.x - segment.direction.x * before.direction.y;
    const isCorner = Math.abs(turn) >= 0.08;
    const paint: SidePaint = {
      widthUnits: segment.length + 0.6,
      stops: [
        [0, mixHex("#0a1c30", "#2a6596", segment.lightShare)],
        [1, mixHex("#173a5c", "#5fa3dc", segment.lightShare)],
      ],
      edges: {
        leftUnits: isCorner ? 1.2 : 0,
        leftColour: "#a9dcff66",
        bottomUnits: 1.2,
        bottomColour: "#a9dcff80",
      },
    };
    return paint;
  });

  const logo = addElement("div", { position: "absolute", inset: "0" }, world);
  const frontFaces = addFaceCanvas();
  const logoSvg = addSvgElement(
    "svg",
    {
      width: "100%",
      height: "100%",
      style: "overflow:visible;position:absolute;left:0;top:0;visibility:hidden",
    },
    logo,
  );
  const defs = addSvgElement("defs", {}, logoSvg);
  const body = addSvgElement("clipPath", { id: "opening-body" }, defs);
  addSvgElement("path", { d: wordmarkPath }, body);
  const faint = addSvgElement("path", { d: wordmarkPath, fill: "#dde4f0", opacity: 0 }, logoSvg);
  const face = addSvgElement("path", { d: wordmarkPath, fill: "#6b9fd4", opacity: 0 }, logoSvg);
  const rim = addSvgElement(
    "path",
    {
      d: wordmarkPath,
      fill: "none",
      stroke: "#d3efff",
      "stroke-width": 9,
      "stroke-linejoin": "round",
      opacity: 0,
    },
    logoSvg,
  );
  const outline = addSvgElement(
    "path",
    {
      d: wordmarkPath,
      fill: "none",
      pathLength: 1000,
      stroke: "#7ad1ff",
      "stroke-width": 20,
      "stroke-dasharray": "1000 1000",
      "stroke-linejoin": "round",
    },
    logoSvg,
  );
  const writers = WRITING_SPARKS.map(([length, width, colour, halo]) => {
    const spark = addSvgElement(
      "g",
      { "stroke-linecap": "round", "stroke-dasharray": `${length} 3000`, fill: "none" },
      logoSvg,
    );
    [...halo, [0, colour, 1] as const].forEach(([extraWidth, haloColour, alpha]) =>
      addSvgElement(
        "path",
        {
          d: wordmarkPath,
          pathLength: 1000,
          stroke: haloColour,
          "stroke-width": width + extraWidth,
          opacity: alpha,
        },
        spark,
      ),
    );
    return { spark, length };
  });
  const hotGroup = addSvgElement("g", { style: "opacity:0" }, logoSvg);
  const frontHalo = FRONT_HALO.map(([extraWidth, colour, alpha]) =>
    addSvgElement(
      "path",
      {
        d: FRONT_PATH,
        fill: "none",
        stroke: colour,
        "stroke-width": FRONT.thickness + extraWidth,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        opacity: alpha * (FRONT.glow / 50),
      },
      hotGroup,
    ),
  );
  const hotBlur = addSvgElement("g", { "clip-path": "url(#opening-body)" }, hotGroup);
  const hot = Array.from({ length: FRONT.strokes }, (_, k) => {
    const isTip = k < 9;
    const back = isTip ? FRONT.length * (k / 8.5) : FRONT.length + (330 * (k - 8)) / 5;
    const width = isTip
      ? Math.max(26, FRONT.thickness * ((k + 0.7) / 9) ** 0.75)
      : FRONT.thickness + ((430 - FRONT.thickness) * (k - 8)) / 5;
    const path = addSvgElement(
      "path",
      {
        d: FRONT_PATH,
        fill: "none",
        stroke: isTip ? "#ffffff" : "#eef2f9",
        "stroke-width": Math.min(430, width),
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
      },
      hotBlur,
    );
    return { path, back };
  });
  const whiteBlur = addSvgElement("g", { "clip-path": "url(#opening-body)" }, logoSvg);
  const white = addSvgElement(
    "path",
    {
      d: FRONT_PATH,
      fill: "none",
      stroke: "#dde4f0",
      "stroke-width": 420,
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
      opacity: 0,
    },
    whiteBlur,
  );
  const blobs = BLOBS.map(([x1, y1, x2, y2, at]) => ({
    path: addSvgElement(
      "path",
      {
        d: `M${x1} ${y1}L${x2} ${y2}`,
        stroke: "#dde4f0",
        "stroke-width": 480,
        "stroke-linecap": "round",
        opacity: 0,
      },
      whiteBlur,
    ),
    at,
  }));
  const lit = addSvgElement("path", { d: wordmarkPath, fill: "#dde4f0", opacity: 0 }, logoSvg);
  const frontLength = white.getTotalLength();

  const ripples = [0, 1, 2].map(() =>
    addElement(
      "div",
      {
        position: "absolute",
        display: "none",
        backgroundImage: buildGridBackground(GRID_LINES.lit, GRID_LINES.litMinor),
      },
      cover,
    ),
  );
  const lights = Array.from({ length: 10 }, () => {
    const light = addElement(
      "div",
      { position: "absolute", opacity: "0", pointerEvents: "none" },
      cover,
    );
    const lines = addElement(
      "div",
      {
        position: "absolute",
        inset: "0",
        backgroundImage: buildGridBackground(GRID_LINES.lit, GRID_LINES.litMinor),
        maskImage: "radial-gradient(circle, #000 0, #000a 26%, transparent 68%)",
      },
      light,
    );
    addElement(
      "div",
      {
        position: "absolute",
        inset: "0",
        background:
          "radial-gradient(circle, #7ad1ff3d 0, #4a90d01f 26%, #2a50900f 48%, transparent 68%)",
      },
      light,
    );
    return { light, lines };
  });
  const sparks = addSvgElement(
    "svg",
    { style: "position:absolute;inset:0;width:100%;height:100%;overflow:visible" },
    cover,
  );
  const splinterCanvas = addElement(
    "canvas",
    { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" },
    cover,
  );
  const splinterContext = splinterCanvas.getContext("2d");
  const topGroup = addSvgElement("g", {}, logoSvg);
  [...logoSvg.children]
    .filter((child) => child !== topGroup && child !== defs)
    .forEach((child) => topGroup.appendChild(child));
  const wordmarkShapes = [...logoSvg.querySelectorAll("path")].filter(
    (shape) => shape.getAttribute("d") === wordmarkPath,
  );

  return {
    field,
    pageGrid,
    world,
    plane,
    floorLayer,
    patch,
    drawFloorLight,
    shadow,
    backFaces,
    frontFaces,
    sidePaints,
    topGroup,
    wordmarkShapes,
    faint,
    face,
    rim,
    outline,
    writers,
    hotGroup,
    frontHalo,
    hot,
    white,
    blobs,
    lit,
    frontLength,
    ripples,
    lights,
    sparks,
    splinterCanvas,
    splinterContext,
  };
};
