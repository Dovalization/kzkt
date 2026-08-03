import type { Point } from "@/engine/projection";
import type { EdgeState } from "@/engine/schema";
import type { Graphics } from "pixi.js";

/**
 * The moving dashes that show traffic flowing along an edge.
 *
 * Split from `graph-layer` when that file passed its line budget, and the seam
 * holds up on its own: everything here is screen-space geometry with no idea
 * what a node or a registry is. It takes three points and a phase, and draws.
 *
 * Screen space is the load-bearing part. Dashing in world space would be wrong
 * under the pitched camera — a world-length dash shrinks with depth, so a
 * single edge would appear to change its flow rate along its own length.
 */

const DASH = { length: 11, gap: 12, samples: 28 };

/**
 * The pattern an async edge's own line is drawn with, at rest.
 *
 * Longer marks and a tighter gap than the flow dashes, so a line that is
 * *broken* does not read as a line that is *flowing*. They can appear together
 * — an async edge carrying traffic draws both — and the moving set is brighter
 * and shorter, which is what keeps them apart.
 */
export const ASYNC_DASH = { length: 14, gap: 7 };

/**
 * Where a second train has to sit to interleave with the first.
 *
 * Half a period, so its badges land in the other's gaps rather than on its
 * marks. This is what lets an edge carrying both reads and writes show both
 * colours without blending them: two trains at one speed, alternating, reading
 * as one stream of mixed traffic. A blend would have produced the midpoint of
 * cyan and magenta, which is a desaturated grey-lavender — indistinguishable
 * from an edge that had been dimmed.
 *
 * The mark is 11 and the gap is 12, so the offset mark fits the gap with half a
 * unit either side. That is not a coincidence to rely on, but it is why the
 * alternation looks even rather than crowded.
 */
export const INTERLEAVED_PHASE = (DASH.length + DASH.gap) / 2;

/**
 * The fastest the Speed slider may be allowed to run the flow.
 *
 * Exported so the slider takes its ceiling from here rather than the other way
 * round. Aliasing is a property of the dash pattern, so the module that owns
 * the pattern owns the limit — and `MAX_DASH_SPEED` below is derived from both,
 * which is what keeps them from drifting apart when either changes.
 */
export const MAX_SPEED_FACTOR = 4;

/** Frames the pattern has to survive per second. */
const FRAME_RATE = 60;

/**
 * How far a dash may travel per frame, as a fraction of one period.
 *
 * Past a half the wagon-wheel effect takes over and the pattern appears to run
 * backwards — Nyquist, on a repeating signal. 0.4 leaves a margin for a frame
 * that arrives late, which under a dropped frame is a doubled step.
 */
const SAFE_PERIOD_FRACTION = 0.4;

/**
 * The ceiling on the BASE rate, which is lower than the ceiling on what you
 * see: the Speed slider multiplies this by up to `MAX_SPEED_FACTOR`, so the
 * bound has to be divided by it. That is the part the previous magic `140`
 * encoded without saying — it is this expression, and it evaluates to 138.
 */
const MAX_DASH_SPEED =
  ((DASH.length + DASH.gap) * SAFE_PERIOD_FRACTION * FRAME_RATE) / MAX_SPEED_FACTOR;

/**
 * How fast the dashes crawl, in screen pixels per second.
 *
 * Logarithmic, not linear. A linear rate has to be calibrated against some
 * assumed traffic level, and then a graph an order of magnitude away from it is
 * either frozen or strobing — and the whole point of the traffic slider is to
 * move across orders of magnitude. A log rate keeps 200 rps and 200,000 rps
 * both legible and still visibly different, which is the property that matters.
 *
 * The coefficient was 16, which put 2,000 rps at 53 px/s — a dash taking six
 * seconds to cross an edge, which reads as stalled rather than as slow. At 35 a
 * typical board moves at about 116 px/s.
 *
 * The trade is at the top: 35 reaches the clamp at about 8,800 rps, where 16
 * never reached it at all. Past that every edge draws at one speed, and the
 * range worth being able to compare is the one a board actually sits in rather
 * than the one above it — the readouts carry the figure, and this only has to
 * say that traffic is moving and roughly how much.
 */
export const dashSpeed = (state: EdgeState): number =>
  Math.min(MAX_DASH_SPEED, 35 * Math.log10(1 + state.attemptedRps));

export interface DashStyle {
  phase: number;
  color: number;
  width: number;
  /** Defaults to the flow pattern; `ASYNC_DASH` draws a broken line instead. */
  pattern?: { length: number; gap: number };
  alpha?: number;
}

/**
 * Dashes along a quadratic, sampled to a polyline and walked by arc length.
 *
 * Each dash draws as a chord between its endpoints, which is indistinguishable
 * from the curve at this dash length and saves re-deriving the curve twice per
 * dash.
 */
export const strokeFlowDashes = (
  graphics: Graphics,
  [start, control, end]: [Point, Point, Point],
  style: DashStyle,
): void => {
  const points = Array.from({ length: DASH.samples + 1 }, (_, index) =>
    quadraticAt(start, control, end, index / DASH.samples),
  );

  const cumulative = points.reduce<number[]>((lengths, point, index) => {
    const previous = points[index - 1];
    if (!previous) return [0];
    const last = lengths[lengths.length - 1] ?? 0;
    return [...lengths, last + Math.hypot(point.x - previous.x, point.y - previous.y)];
  }, []);

  const total = cumulative[cumulative.length - 1] ?? 0;
  if (total <= 0) return;

  const pattern = style.pattern ?? DASH;
  const period = pattern.length + pattern.gap;
  // Modulo twice, so a negative phase still lands in [0, period).
  const offset = ((style.phase % period) + period) % period;

  Array.from(
    { length: Math.ceil((total + offset) / period) },
    (_, index) => index * period - offset,
  )
    .map((from) => ({ from: Math.max(0, from), to: Math.min(total, from + pattern.length) }))
    .filter((dash) => dash.to > dash.from)
    .forEach((dash) => {
      const head = pointAtDistance(points, cumulative, dash.from);
      const tail = pointAtDistance(points, cumulative, dash.to);
      if (!head || !tail) return;

      graphics
        .moveTo(head.x, head.y)
        .lineTo(tail.x, tail.y)
        .stroke({
          color: style.color,
          width: style.width,
          alpha: style.alpha ?? 0.95,
          cap: "round",
        });
    });
};

const quadraticAt = (start: Point, control: Point, end: Point, t: number): Point => {
  const inverse = 1 - t;
  return {
    x: inverse * inverse * start.x + 2 * inverse * t * control.x + t * t * end.x,
    y: inverse * inverse * start.y + 2 * inverse * t * control.y + t * t * end.y,
  };
};

/** Linear interpolation into the sampled polyline at a given arc length. */
const pointAtDistance = (
  points: Point[],
  cumulative: number[],
  distance: number,
): Point | undefined => {
  const index = cumulative.findIndex((length) => length >= distance);
  if (index <= 0) return points[0];

  const before = cumulative[index - 1];
  const after = cumulative[index];
  const start = points[index - 1];
  const end = points[index];
  if (before === undefined || after === undefined || !start || !end) return undefined;

  const span = after - before;
  const t = span > 0 ? (distance - before) / span : 0;

  return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
};
