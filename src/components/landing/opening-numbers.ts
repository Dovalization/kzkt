import { GRID_MAJOR_EVERY } from "@/board/grid";

import { GROUND_GRID_PCT } from "./landing-frames";

import type { Point } from "@/board/projection";

/**
 * The tension at the foot of the first K: the light arrives and cannot get out. The owner's
 * numbers, which may still change: how long it holds, how strong it is, how thick the bolt that
 * leaves, and how much of the build-up's arcs remain.
 */
export const TENSION = { seconds: 0.36, strength: 1, thickness: 1, arcs: 0.2 };
const LEAVE_AT = 4.13 + TENSION.seconds;

/** Every time in the opening, in seconds from its first frame. The one place they live. */
export const OPENING = {
  draw: { at: 0.15, for: 0.95 },
  rise: { at: 1.05, for: 1.05 },
  wallOut: { at: 1.95, for: 0.3 },
  /**
   * The still of the finished block. The board loads here, and the film waits here until the board
   * has drawn and settled, so the load's long frames fall on a picture that does not move.
   */
  hold: 2.25,
  camera: [0, 1.2, 2.35, 3.25],
  lower: { at: 2.5, for: 0.72 },
  dim: { at: 2.95, for: 0.75 },
  place: { at: 3.23, for: 0.65 },
  /**
   * The page is shown under the film's floor when the hold starts, so its first paint falls in the
   * hold. This is the latest it is shown, for a film that did not hold.
   */
  pageShown: 3.4,
  page: { at: 3.55, for: 0.4 },
  front: { at: 3.76, for: 0.37 },
  lit: { at: 4.05, for: 0.22 },
  tension: 4.08,
  leave: { at: LEAVE_AT, for: 0.5 },
  knob: LEAVE_AT + 0.5,
  out: { at: LEAVE_AT + 0.78, for: 0.34 },
  hit: LEAVE_AT + 1.12,
  cardLight: 0.35,
  fadeOut: 0.2,
} as const;

/**
 * A computer that cannot draw the film smoothly gets the page instead. The frames between these
 * two moments, in real seconds, are timed: too few of them, or a median frame slower than the
 * limit, ends the film. The median lets a load that blocks a few frames pass.
 */
export const SMOOTHNESS = { from: 0.3, to: 1.5, fewestFrames: 8, slowestMedianMs: 50 };

/**
 * The hold ends after this many frames in a row, each shorter than the limit, once the board has
 * drawn; and the film gives way to the page if the board takes longer than the last figure.
 */
export const HOLD = { settledFrames: 4, settledFrameMs: 34, longestMs: 6000 };

/** The owner's numbers for the lights and the impacts. */
export const LIGHT = {
  big: { strength: 0.5, size: 520, thickness: 1, tail: 1 },
  small: { strength: 0.2, size: 260, width: 2, length: 12 },
  ripple: { strength: 0.4, radius: 250, length: 1.5 },
  knobSwing: 0.51,
  logoRipple: 0.5,
};

/** The wordmark's outline, from `public/brand/kzkt-wordmark-on-dark.svg`, read from its bottom-left corner. */
const WORDMARK_POINTS =
  "983.5 211.1 983.5 211.2 1407.3 211.2 980.3 605.9 980.3 801.1 2103.5 801.1 2303.5 551 2442.7 801.1 2754.1 801.1 2476.6 334.7 2546.7 247.1 2859.1 247.1 2859.1 801.1 3134.3 801.1 3134.3 246.4 3422.3 246.4 3422.3 1.1 2455.5 1.1 2126.9 436.2 2126.9 1.1 1853.9 1.1 1853.9 589.1 1345.5 589.1 1770.7 195.2 1770.7 0 983.5 0 983.5 1.1 601.6 1.1 273.1 436.2 273.1 1.1 0 1.1 0 801.1 249.6 801.1 449.6 551 588.8 801.1 900.3 801.1 622.7 334.7 721.6 211.1";
export const WORDMARK = { width: 3422, height: 801 };
/** The logo's size on the floor, in floor units. */
export const LOGO = { width: 1200, height: 281, block: 112 };
export const TO_FLOOR_RATIO = LOGO.width / WORDMARK.width;
/** The line the glowing front runs along, through the body of T, K, Z and the first K. */
export const FRONT_PATH = "M3440 124L2548 124L2040 720L1075 700L1725 106L700 106L120 812";
/** The foot of the first K, where the front leaves the letters, in wordmark units. */
export const FOOT = { x: 120, y: 801 };

const SVG = "http://www.w3.org/2000/svg";

export const wrapTo = (cell: number) => (value: number) => ((value % cell) + cell) % cell;

export const clamp = (value: number) => Math.min(1, Math.max(0, value));
export const easeSmooth = (value: number) => {
  const x = clamp(value);
  return x * x * (3 - 2 * x);
};
export const easeQuart = (value: number) => {
  const x = clamp(value);
  return x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2;
};
export const lerp = (from: number, to: number, amount: number) => from + (to - from) * amount;
export const getProgress = (time: number, span: { at: number; for: number }) =>
  (time - span.at) / span.for;
export const mixHex = (from: string, to: string, amount: number) => {
  const toChannels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [a, b] = [toChannels(from), toChannels(to)];
  return `rgb(${a.map((value, i) => Math.round(value + ((b[i] ?? value) - value) * amount)).join(",")})`;
};

/** A monotone cubic through the keys, so the camera never overshoots a pose. */
const buildSpline = (times: readonly number[], values: readonly number[]) => {
  const slopes = times.slice(1).map((time, i) => {
    const previous = times[i] ?? 0;
    return ((values[i + 1] ?? 0) - (values[i] ?? 0)) / (time - previous);
  });
  const tangents = times.map((_, i) => {
    if (i === 0 || i === times.length - 1) return 0;
    const [left, right] = [slopes[i - 1] ?? 0, slopes[i] ?? 0];
    return left * right <= 0 ? 0 : (2 * left * right) / (left + right);
  });
  return (time: number) => {
    const first = times[0] ?? 0;
    const last = times[times.length - 1] ?? 0;
    if (time <= first) return values[0] ?? 0;
    if (time >= last) return values[values.length - 1] ?? 0;
    const index = Math.max(
      0,
      times.findIndex((_, i) => time <= (times[i + 1] ?? last)),
    );
    const start = times[index] ?? 0;
    const span = (times[index + 1] ?? last) - start;
    const u = (time - start) / span;
    const [from, to] = [values[index] ?? 0, values[index + 1] ?? 0];
    const [m0, m1] = [tangents[index] ?? 0, tangents[index + 1] ?? 0];
    return (
      from * (1 + 2 * u) * (1 - u) ** 2 +
      span * m0 * u * (1 - u) ** 2 +
      to * u * u * (3 - 2 * u) +
      span * m1 * u * u * (u - 1)
    );
  };
};

export const CAMERA = {
  focusX: buildSpline(OPENING.camera, [592, 598, 600, 600]),
  scale: buildSpline(OPENING.camera, [1.02, 1, 0.97, 0.815]),
  tilt: buildSpline(OPENING.camera, [57, 57, 57, 0]),
  yaw: buildSpline(OPENING.camera, [-32, -32, -32, 0]),
  lift: buildSpline(OPENING.camera, [74, 74, 74, 0]),
};
export const FOCUS_Y_POSITION = 140;
/** The frame the sketch was drawn in, so the logo takes the same share of any window. */
export const SKETCH = { width: 1440, height: 1010 };

/** The knob as a struck spring: from rest to one, overshooting by the owner's swing. */
export const getStrike = (seconds: number) => {
  if (seconds <= 0) return 0;
  if (seconds > 1.1) return 1;
  const damping = 13 - 8.2 * LIGHT.knobSwing;
  const phase = 0.05 + 0.4 * LIGHT.knobSwing;
  return (
    1 - Math.exp(-damping * seconds) * (Math.cos(18.5 * seconds) - phase * Math.sin(18.5 * seconds))
  );
};

export const easeLeave = (x: number) => 0.58 * clamp(x) + 0.42 * clamp(x) ** 2.8;
export const getLeaveSpeed = (x: number) => (0.58 + 1.176 * clamp(x) ** 1.8) / 1.756;
export const easeOut = (x: number) => 0.42 * clamp(x) + 0.58 * clamp(x) ** 2;
export const getOutSpeed = (x: number) => (0.42 + 1.16 * clamp(x)) / 1.58;
export const easeEdge = (x: number) => 0.5 * easeSmooth(x) + 0.5 * clamp(x);

/** The spark's layers, thick and blue at the tail to thin and white at the head. */
export const TAPER: [length: number, width: number, back: number, colour: string, alpha: number][] =
  [
    [218.0, 0.28, 0.0, "#3f9fd6", 0.45],
    [203.1, 0.38, 0.1, "#4da8dc", 0.51],
    [188.5, 0.48, 0.28, "#5cb1e1", 0.57],
    [174.4, 0.58, 0.51, "#6abae7", 0.62],
    [160.7, 0.68, 0.79, "#79c3ec", 0.68],
    [147.5, 0.78, 1.1, "#87cdf2", 0.74],
    [134.7, 0.88, 1.45, "#96d6f7", 0.8],
    [122.3, 0.98, 1.83, "#a4dffd", 0.85],
    [110.5, 1.08, 2.23, "#b2e5ff", 0.91],
    [99.1, 1.18, 2.67, "#c0eaff", 0.97],
    [88.2, 1.28, 3.12, "#cdeeff", 1.0],
    [77.9, 1.38, 3.6, "#dbf3ff", 1.0],
    [68.1, 1.48, 4.1, "#e8f7ff", 1.0],
    [58.9, 1.58, 4.63, "#f6fcff", 1.0],
    [50.3, 1.68, 5.17, "#ffffff", 1.0],
    [42.4, 1.78, 5.73, "#ffffff", 1.0],
    [35.2, 1.88, 6.32, "#ffffff", 1.0],
    [28.7, 1.98, 6.92, "#ffffff", 1.0],
    [23.0, 2.08, 7.54, "#ffffff", 1.0],
    [18.4, 2.18, 8.18, "#ffffff", 1.0],
    [14.8, 2.28, 8.83, "#ffffff", 1.0],
    [13.0, 2.38, 9.5, "#ffffff", 1.0],
  ];
/** The layer that carries the bolt's glow, and the first with round ends. */
export const TAPER_GLOW_INDEX = 9;
export const TAPER_ROUND_FROM_INDEX = 17;

/** A repeatable random number for a seed, so a flicker is the same on every frame of a tick. */
export const getNoise = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};
/** A glow drawn as wider, fainter strokes of the same path: extra width, colour, opacity. */
type Halo = [extraWidth: number, colour: string, alpha: number][];

/**
 * The writing light. Each glow is strokes rather than a filter, because a filter on a path that
 * changes every frame is drawn again every frame.
 */
export const WRITING_SPARKS: [length: number, width: number, colour: string, halo: Halo][] = [
  [120, 24, "#a9e2ff", []],
  [
    60,
    30,
    "#d8f3ff",
    [
      [8, "#7ad1ff", 0.35],
      [18, "#7ad1ff", 0.12],
    ],
  ],
  [
    14,
    42,
    "#fff",
    [
      [10, "#ffffff", 0.5],
      [30, "#7ad1ff", 0.32],
      [64, "#7ad1ff", 0.14],
      [110, "#7ad1ff", 0.06],
    ],
  ],
];

/** The glow of the bolt's brightest layer, and of the light that runs along an edge. */
export const SPARK_HALO: Halo = [
  [3, "#7ad1ff", 0.32],
  [8, "#7ad1ff", 0.08],
];
export const EDGE_SPARK_HALO: Halo = [
  [4, "#7ad1ff", 0.4],
  [10, "#7ad1ff", 0.14],
];

/** The glow around the light in the logo, outside the letters. */
export const FRONT_HALO: Halo = [
  [60, "#7ad1ff", 0.26],
  [150, "#7ad1ff", 0.12],
  [260, "#7ad1ff", 0.05],
];
/** The light in the logo: thin at the tip, widening backwards into the white. The owner's numbers. */
export const FRONT = { thickness: 90, length: 420, glow: 50, strokes: 14 };
export const BLOBS: [x1: number, y1: number, x2: number, y2: number, at: number][] = [
  [2996, 250, 2996, 861, 0.1],
  [1990, -10, 1990, 600, 0.29],
  [2470, 380, 2800, 980, 0.23],
  [615, 380, 945, 980, 0.88],
  [136, -10, 136, 861, 0.96],
];

/** The floor's lines in the owner's numbers, in percent; at the end of the turn they are the page's. */
export const FLOOR_ALPHA = { major: 22, minor: 10 };

export const GRID_LINES = {
  floor: `color-mix(in srgb, var(--canvas-grid-major) ${FLOOR_ALPHA.major}%, transparent)`,
  floorMinor: `color-mix(in srgb, var(--canvas-grid-minor) ${GROUND_GRID_PCT.minor}%, transparent)`,
  lit: "var(--canvas-grid-major)",
  litMinor: "color-mix(in srgb, var(--canvas-grid-major) 35%, transparent)",
};

export const buildGridBackground = (major: string, minor: string, lineUnits = 1) =>
  [
    `linear-gradient(to right, ${major} ${lineUnits}px, transparent ${lineUnits}px)`,
    `linear-gradient(to bottom, ${major} ${lineUnits}px, transparent ${lineUnits}px)`,
    `linear-gradient(to right, ${minor} ${lineUnits}px, transparent ${lineUnits}px)`,
    `linear-gradient(to bottom, ${minor} ${lineUnits}px, transparent ${lineUnits}px)`,
  ].join(", ");
export const formatGridSize = (cell: number) =>
  [cell, cell, cell / GRID_MAJOR_EVERY, cell / GRID_MAJOR_EVERY]
    .map((size) => `${size}px ${size}px`)
    .join(", ");
export const formatGridPosition = (x: number, y: number) =>
  Array(4).fill(`${x}px ${y}px`).join(", ");

/** One straight side of the wordmark on the floor: where it starts, its way along and out, and how lit it is. */
export interface Segment {
  start: Point;
  length: number;
  offsetUnits: number;
  direction: Point;
  normal: Point;
  lightShare: number;
}

export const buildSegments = (): { segments: Segment[]; perimeter: number; path: string } => {
  const numbers = WORDMARK_POINTS.split(" ").map(Number);
  const raw = Array.from({ length: numbers.length / 2 }, (_, i) => ({
    x: numbers[2 * i] ?? 0,
    y: numbers[2 * i + 1] ?? 0,
  }));
  const startIndex = raw.findIndex((point) => point.x === 0 && point.y === 801.1);
  const rotated = [...raw.slice(startIndex), ...raw.slice(0, startIndex)];
  const ordered = [rotated[0], ...rotated.slice(1).reverse()].filter(
    (point): point is { x: number; y: number } => point !== undefined,
  );
  const path = `M${ordered.map((point) => `${point.x} ${point.y}`).join("L")}Z`;
  const points = ordered.map((point) => ({
    x: point.x * TO_FLOOR_RATIO,
    y: point.y * TO_FLOOR_RATIO,
  }));
  const area = points.reduce((sum, point, i) => {
    const next = points[(i + 1) % points.length] ?? point;
    return sum + point.x * next.y - next.x * point.y;
  }, 0);
  const sign = Math.sign(area);
  const sides = points.map((point, i) => {
    const next = points[(i + 1) % points.length] ?? point;
    const [dx, dy] = [next.x - point.x, next.y - point.y];
    return { point, dx, dy, length: Math.hypot(dx, dy) };
  });
  const perimeter = sides.reduce((sum, side) => sum + side.length, 0);
  const segments = sides.flatMap(({ point, dx, dy, length }, i) => {
    const offset = sides.slice(0, i).reduce((sum, side) => sum + side.length, 0);
    if (length <= 0.5) return [];
    const normal = { x: (sign * dy) / length, y: (-sign * dx) / length };
    const lightShare = clamp(0.5 + 0.62 * (normal.x * 0.8 + normal.y * 0.34));
    const direction = { x: dx / length, y: dy / length };
    return [{ start: point, length, offsetUnits: offset, direction, normal, lightShare }];
  });
  return { segments, perimeter, path };
};

export const buildStandUpTransform = (segment: Segment) =>
  `translate3d(${segment.start.x.toFixed(2)}px,${segment.start.y.toFixed(2)}px,0) rotateZ(${Math.atan2(segment.direction.y, segment.direction.x)}rad) rotateX(90deg)`;

export const addElement = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  style: Partial<CSSStyleDeclaration>,
  parent?: Element,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  parent?.append(node);
  return node;
};
export const addSvgElement = (
  tag: string,
  attributes: Record<string, string | number>,
  parent?: Element,
) => {
  const node = document.createElementNS(SVG, tag);
  Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, String(value)));
  parent?.append(node);
  return node as SVGGraphicsElement & SVGGeometryElement;
};
