import type { Point, ScreenSize } from "@/board/projection";
import type { Graphics } from "pixi.js";

/**
 * The moving dashes that show traffic flowing along an edge.
 *
 * Separate from `graph-layer`: everything here is screen-space geometry with no
 * idea what a node or a registry is. It takes the points of a path and a phase, and draws.
 */

/**
 * The weave, and there is only one of it now.
 *
 * Exported because the legend draws the real numbers rather than an impression
 * of them — these are screen-space units, so a swatch of an edge of the plain
 * width renders them 1:1. A wider line draws the same weave, grown with it.
 */
export const FLOW_DASH = { length: 3, gap: 9 };

export const FLOW_DASH_ALPHA = 0.95;

/** A dash is drawn this much wider than the line it rides. */
export const FLOW_DASH_WIDTH_RATIO = 1.35;

/** The width of an edge that states no rate, which is what a sample of an edge is drawn at. */
export const PLAIN_EDGE_WIDTH_UNITS = 4;

/** How solid the line of an edge is under its dashes. */
export const CARRYING_LINE_OPACITY_SHARE = 0.6;

interface DashPattern {
  length: number;
  gap: number;
}

const FLOW_PERIOD = FLOW_DASH.length + FLOW_DASH.gap;

/** The widest dash the pattern is spaced for; a wider one grows its pattern with it. */
const PATTERN_WIDTH_PX = PLAIN_EDGE_WIDTH_UNITS * FLOW_DASH_WIDTH_RATIO;

/**
 * A round cap reaches half the width past each end of a dash, so on a line wider than the pattern
 * was spaced for, the caps close the gaps and the dashes read as a chain of beads. The pattern
 * grows with the width there, so the gap left between two caps keeps its share of the period.
 */
const toWidePattern = (pattern: DashPattern, widthPx: number): DashPattern => {
  const growth = Math.max(1, widthPx / PATTERN_WIDTH_PX);
  return { length: pattern.length * growth, gap: pattern.gap * growth };
};

/** Float noise in a stretched period must not add a dash a millionth of a pixel long. */
const PERIOD_ROUNDING_TOLERANCE_RATIO = 1e-6;

/** Frames the pattern has to survive per second. */
const FRAMES_PER_SECOND = 60;

/**
 * How far a dash may travel per frame, as a fraction of one period.
 *
 * Past a half the wagon-wheel effect takes over and the pattern appears to run
 * backwards — Nyquist, on a repeating signal. 0.4 leaves a margin for a frame
 * that arrives late, which under a dropped frame is a doubled step.
 */
const SAFE_PERIOD_FRACTION = 0.4;

/**
 * The ceiling on the rate, from the track that aliases first.
 *
 * A track aliases when it advances more than `SAFE_PERIOD_FRACTION` of its own
 * period in a frame, so what bounds the rate is `period / factor` — a short
 * pattern is dangerous, and a short pattern running fast is worse. Taking the
 * minimum across the tracks is what makes the write weave safe rather than
 * merely tempting: bound on the read track alone and the dots would run visibly
 * BACKWARDS beside forward-running dashes.
 */
const TIGHTEST_TRACK = FLOW_PERIOD;

const MAX_DASH_SPEED_PX_PER_S = TIGHTEST_TRACK * SAFE_PERIOD_FRACTION * FRAMES_PER_SECOND;

/**
 * How fast the dashes crawl, in screen pixels per second. ONE rate, for every
 * edge that is carrying anything.
 *
 * ── Why the rate left the edge ───────────────────────────────
 *
 * This encoded `attemptedRps` logarithmically, and it came out on a measurement
 * rather than an argument. `35 · log10(1 + rps)` reaches `MAX_DASH_SPEED_PX_PER_S` at
 * about 8,770 rps, and the only real design in this repo runs its two edges at
 * 22k and 34k — so both drew at exactly 138 px/s and the channel distinguished
 * nothing on the board it was calibrated for. The note that used to live here
 * bet that "the range worth being able to compare is the one a board actually
 * sits in rather than the one above it". That board sits above it.
 *
 * Re-ranging would not have fixed it, because the ceiling is PHYSICAL: past
 * `SAFE_PERIOD_FRACTION` of a period per frame the pattern aliases backwards.
 * Speed can only ever carry a bounded quantity, and a request rate is unbounded.
 * That mismatch is the actual defect; the clamp was the symptom.
 *
 * So the rate left the edge entirely rather than moving channel. What an edge
 * carries is already printed on both node cards it joins and again in its own
 * panel — the board was spending its one motion channel on a third copy of a
 * figure two surfaces already had.
 *
 * What motion still says is binary and worth keeping: `renderEdges` draws dashes
 * only when `attemptedRps > 0`, so a live path moves and a dead one does not.
 *
 * 116 is what the old coefficient produced for a typical board, and it binds
 * again now the Speed slider is gone — the aliasing bound sits near 339 with no
 * multiplier reserved for. Still a clamp rather than a constant, so tightening
 * either weave slows the flow instead of silently aliasing it.
 */
export const FLOW_SPEED_PX_PER_S = Math.min(116, MAX_DASH_SPEED_PX_PER_S);

/** The period that a line of this width is drawn at, in screen pixels. */
export const getFlowPeriodPx = (widthPx: number): number => {
  const pattern = toWidePattern(FLOW_DASH, widthPx);
  return pattern.length + pattern.gap;
};

interface FlowPhase {
  share: number;
  atSeconds: number;
}

/**
 * Where the pattern of each line stands, as a share of its period. A period follows the width of its line, which
 * follows the zoom and the rate, so a travelled distance divided by the period of the frame would
 * move the dashes backwards when the period changes.
 */
export const createFlowPhases = () => {
  const phases = new Map<string, FlowPhase>();

  return {
    advance: (key: string, elapsedSeconds: number, periodPx: number): number => {
      const last = phases.get(key) ?? { share: 0, atSeconds: elapsedSeconds };
      const travelledPx = (elapsedSeconds - last.atSeconds) * FLOW_SPEED_PX_PER_S;
      const share = (last.share + travelledPx / periodPx) % 1;
      phases.set(key, { share, atSeconds: elapsedSeconds });
      return share;
    },
  };
};

export interface DashStyle {
  /** How far the pattern has travelled toward the end of the path, as a share of its period. */
  phaseShare?: number;
  colour: number;
  widthPx: number;
  /** Distance to leave clear at the end of the path, in screen pixels. */
  trimEndPx?: number;
  /** Dash and gap in screen pixels. Absent means the traffic weave, `FLOW_DASH`. */
  pattern?: DashPattern;
  /** Absent means `FLOW_DASH_ALPHA`. */
  opacityShare?: number;
  /** Absent means round, which is what a traffic dot is. A boundary wants square ends. */
  cap?: "round" | "butt";
  /**
   * The path ends where it starts. The pattern is stretched a little so that a whole number of
   * periods fits, which leaves no stub at the join.
   */
  isClosed?: boolean;
  /**
   * The screen, when known. A dash wholly outside it is not drawn: zoomed in, an edge can run
   * thousands of pixels past the screen, and every dash on it costs a stroke.
   */
  visibleArea?: ScreenSize | undefined;
}

/**
 * Dashes along a path, walked by arc length.
 *
 * Each dash follows the path through every vertex between its ends, so it bends round a corner
 * instead of cutting across it.
 */
export const strokeFlowDashes = (
  graphics: Graphics,
  points: readonly Point[],
  style: DashStyle,
): void => {
  const cumulative = points.reduce<number[]>((lengths, point, index) => {
    const previous = points[index - 1];
    if (!previous) return [0];
    const last = lengths[lengths.length - 1] ?? 0;
    return [...lengths, last + Math.hypot(point.x - previous.x, point.y - previous.y)];
  }, []);

  /*
   * Shortened at the far end, so the traffic stops where the arrowhead starts.
   *
   * A dash track is drawn wider than the line it rides — `widthPx * 1.35` — so the
   * last dash squeezed out around the head's barbs and read as the flow
   * leaking through a solid mark. Trimming the WALK rather than the path keeps
   * the geometry one polyline: every reader still sees the same shape, and only
   * the dashes stop short.
   */
  const total = (cumulative[cumulative.length - 1] ?? 0) - (style.trimEndPx ?? 0);
  if (total <= 0) return;

  const requested = toWidePattern(style.pattern ?? FLOW_DASH, style.widthPx);
  const requestedPeriod = requested.length + requested.gap;
  const periodCount = Math.max(1, Math.round(total / requestedPeriod));
  const stretch = style.isClosed ? total / periodCount / requestedPeriod : 1;
  const pattern = { length: requested.length * stretch, gap: requested.gap * stretch };
  const period = requestedPeriod * stretch;

  // The first dash starts this far before the path does.
  const offset = ((1 - ((style.phaseShare ?? 0) % 1)) % 1) * period;

  Array.from(
    { length: Math.ceil((total + offset) / period - PERIOD_ROUNDING_TOLERANCE_RATIO) },
    (_, index) => index * period - offset,
  )
    .map((from) => ({ from: Math.max(0, from), to: Math.min(total, from + pattern.length) }))
    .filter((dash) => dash.to > dash.from)
    .forEach((dash) => {
      strokeDash(graphics, points, cumulative, dash, style);
    });
};

/**
 * One dash, drawn through every vertex of the path between its ends. A chord from end to end
 * cuts across a bend, which on a rounded corner is most of the dash.
 *
 * A scan finds where the dash starts. Most dashes end on the same segment, and the rest scan on
 * to their end. The vertices between the two ends are the bends.
 */
const strokeDash = (
  graphics: Graphics,
  points: readonly Point[],
  cumulative: readonly number[],
  dash: { from: number; to: number },
  style: DashStyle,
): void => {
  const startIndex = cumulative.findIndex((length) => length >= dash.from);
  const head = getPointOnPath(points, cumulative, startIndex, dash.from);
  if (!head) return;

  const isDashEndOnSameSegment = (cumulative[startIndex] ?? Infinity) >= dash.to;
  const endIndex = isDashEndOnSameSegment
    ? startIndex
    : cumulative.findIndex((length, index) => index >= startIndex && length >= dash.to);
  const isDashStartOnVertex = cumulative[startIndex] === dash.from;
  const firstInsideIndex = isDashStartOnVertex ? startIndex + 1 : Math.max(startIndex, 0);

  const tail = getPointOnPath(points, cumulative, endIndex, dash.to);
  if (!tail) return;

  const bends = points.slice(firstInsideIndex, endIndex);
  const isOffScreen =
    style.visibleArea !== undefined &&
    isOutside([head, ...bends, tail], style.visibleArea, style.widthPx);
  if (isOffScreen) return;

  graphics.moveTo(head.x, head.y);
  bends.forEach((point) => {
    graphics.lineTo(point.x, point.y);
  });
  graphics.lineTo(tail.x, tail.y).stroke({
    color: style.colour,
    width: style.widthPx,
    alpha: style.opacityShare ?? FLOW_DASH_ALPHA,
    cap: style.cap ?? "round",
  });
};

/** Every point lies past one side of the screen, so the dash cannot cross it. */
const isOutside = (dashPoints: readonly Point[], area: ScreenSize, widthPx: number): boolean => {
  const reach = widthPx;
  return (
    dashPoints.every((point) => point.x < -reach) ||
    dashPoints.every((point) => point.x > area.width + reach) ||
    dashPoints.every((point) => point.y < -reach) ||
    dashPoints.every((point) => point.y > area.height + reach)
  );
};

/** Linear interpolation into the sampled polyline, given the first vertex at or past the distance. */
const getPointOnPath = (
  points: readonly Point[],
  cumulative: readonly number[],
  index: number,
  distance: number,
): Point | undefined => {
  if (index <= 0) return points[0];

  const before = cumulative[index - 1];
  const after = cumulative[index];
  const start = points[index - 1];
  const end = points[index];
  if (before === undefined || after === undefined) return undefined;
  if (!start || !end) return undefined;

  const length = after - before;
  const fraction = length > 0 ? (distance - before) / length : 0;

  return { x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction };
};
