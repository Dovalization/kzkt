import type { Point } from "@/board/projection";
import type { Graphics } from "pixi.js";

/**
 * The moving dashes that show traffic flowing along an edge.
 *
 * Separate from `graph-layer`: everything here is screen-space geometry with no
 * idea what a node or a registry is. It takes three points and a dash offset, and draws.
 */

/**
 * The weave, and there is only one of it now.
 *
 * Exported because the legend draws the real numbers rather than an impression
 * of them — these are screen-space units, so a swatch renders them 1:1 and is
 * exactly what the board draws.
 */
export const FLOW_DASH = { length: 3, gap: 9 };

const FLOW_DASH_ALPHA = 0.95;

const FLOW_PERIOD = FLOW_DASH.length + FLOW_DASH.gap;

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

export interface DashStyle {
  dashOffsetPx: number;
  colour: number;
  widthPx: number;
  /** Distance to leave clear at the end of the path, in screen pixels. */
  trimEndPx?: number;
  /** Dash and gap in screen pixels. Absent means the traffic weave, `FLOW_DASH`. */
  pattern?: { length: number; gap: number };
  /** Absent means `FLOW_DASH_ALPHA`. */
  opacityShare?: number;
  /** Absent means round, which is what a traffic dot is. A boundary wants square ends. */
  cap?: "round" | "butt";
}

/**
 * Dashes along a path, walked by arc length.
 *
 * Each dash draws as a chord between its endpoints, which is indistinguishable
 * from the path at this dash length.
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

  const pattern = style.pattern ?? FLOW_DASH;
  const period = pattern.length + pattern.gap;

  // Modulo twice, so a negative offset still lands in [0, period).
  const offset = ((style.dashOffsetPx % period) + period) % period;

  Array.from(
    { length: Math.ceil((total + offset) / period) },
    (_, index) => index * period - offset,
  )
    .map((from) => ({ from: Math.max(0, from), to: Math.min(total, from + pattern.length) }))
    .filter((dash) => dash.to > dash.from)
    .forEach((dash) => {
      const head = getPointAtDistance(points, cumulative, dash.from);
      const tail = getPointAtDistance(points, cumulative, dash.to);
      if (!head || !tail) return;

      graphics
        .moveTo(head.x, head.y)
        .lineTo(tail.x, tail.y)
        .stroke({
          color: style.colour,
          width: style.widthPx,
          alpha: style.opacityShare ?? FLOW_DASH_ALPHA,
          cap: style.cap ?? "round",
        });
    });
};

/** Linear interpolation into the sampled polyline at a given arc length. */
const getPointAtDistance = (
  points: readonly Point[],
  cumulative: readonly number[],
  distance: number,
): Point | undefined => {
  const index = cumulative.findIndex((length) => length >= distance);
  if (index <= 0) return points[0];

  const before = cumulative[index - 1];
  const after = cumulative[index];
  const start = points[index - 1];
  const end = points[index];
  if (before === undefined || after === undefined || !start || !end) return undefined;

  const length = after - before;
  const t = length > 0 ? (distance - before) / length : 0;

  return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
};
