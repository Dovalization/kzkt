import type { Point } from "@/board/projection";
import type { Graphics } from "pixi.js";

/**
 * The moving dashes that show traffic flowing along an edge.
 *
 * Separate from `graph-layer`: everything here is screen-space geometry with no
 * idea what a node or a registry is. It takes three points and a phase, and draws.
 *
 * Screen space is the load-bearing part. Dashing in world space would be wrong
 * under the pitched camera — a world-length dash shrinks with depth, so a
 * single edge would appear to change its flow rate along its own length.
 */

/**
 * The read track's weave, and the one every other pattern is measured against.
 *
 * Exported because the workload panel is the LEGEND for it, and the legend draws
 * the real numbers rather than an impression of them — these are screen-space
 * units, so a swatch can render them 1:1 and be exactly what the board draws.
 *
 * The mark doubled from 11 while the gap stayed at 12, which widens the contrast
 * with the write track rather than just scaling both: reads went from 48% ink to
 * 65% and read as a near-continuous stream, where writes are sparse ticks. Two
 * weaves that differ in DENSITY as well as in mark length are separable at a
 * glance and at a distance, which two similar dash patterns were not.
 */
export const READ_DASH = { length: 22, gap: 12 };

const DASH = { ...READ_DASH, samples: 28 };

/**
 * The pattern the WRITE track draws with — short ticks against the read track's
 * long dashes.
 *
 * Texture is what tells the two tracks apart, and it has to be, because the
 * other channels are spent: colour is health on both, and position alone is a
 * convention nobody can read off the board. A different weave is self-evident
 * where "the outer one is writes" has to be taught.
 *
 * ── Its own period, and deliberately OUT of step ─────────────
 *
 * This was half the read period for a while, so the two trains held lockstep —
 * exactly two dots per dash, all the way along. That is reversed on purpose. In
 * perfect step the two tracks read as ONE striped ribbon: the eye groups marks
 * that hold a fixed relationship, which is precisely the grouping this pair must
 * not have. Slightly out of step, they read as two flows that share an edge,
 * which is what they are.
 *
 * `WRITE_SPEED_FACTOR` does the same work from the other side. Speed carries no
 * meaning on an edge any more — the rate left the channel entirely — so a small
 * difference is free of semantic content and buys the drift for nothing. SLOWER
 * rather than faster because it is cheaper: the aliasing bound below scales with
 * speed, so a faster short pattern would pull `FLOW_SPEED` down further for
 * every edge on the board.
 *
 * LIGHTER than the read track, not heavier: 33% ink against 65%. Writes are
 * usually the smaller share, and rate is no longer encoded anywhere on an edge —
 * so a denser weave could only be misread as "more traffic", never confirmed.
 *
 * Four units is a dot rather than a dash at the width these draw, which is the
 * point: the two tracks differ in KIND of mark, not merely in length.
 */
const WRITE_MARK = 4;
const WRITE_PERIOD = 12;
const READ_PERIOD = DASH.length + DASH.gap;
export const WRITE_DASH = { length: WRITE_MARK, gap: WRITE_PERIOD - WRITE_MARK };

/**
 * How fast the write dots run against the read dashes.
 *
 * Not a ratio anyone should read a meaning into — it exists so the two trains
 * never settle into a fixed relationship. 0.85 is far enough off 1 to drift
 * visibly within the length of an edge and close enough that neither track looks
 * stalled beside the other.
 */
export const WRITE_SPEED_FACTOR = 0.85;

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
 * The ceiling on the rate, from the track that aliases first.
 *
 * A track aliases when it advances more than `SAFE_PERIOD_FRACTION` of its own
 * period in a frame, so what bounds the rate is `period / factor` — a short
 * pattern is dangerous, and a short pattern running fast is worse. Taking the
 * minimum across the tracks is what makes the write weave safe rather than
 * merely tempting: bound on the read track alone and the dots would run visibly
 * BACKWARDS beside forward-running dashes.
 *
 * No playback multiplier to divide by any more: the Speed slider was removed,
 * and its factor went with it rather than staying as a divisor nothing can
 * exercise. That headroom is why the flow ran at 85 px/s instead of the 116 the
 * clamp below asks for.
 */
const TIGHTEST_TRACK = Math.min(READ_PERIOD, WRITE_PERIOD / WRITE_SPEED_FACTOR);

const MAX_DASH_SPEED = TIGHTEST_TRACK * SAFE_PERIOD_FRACTION * FRAME_RATE;

/**
 * How fast the dashes crawl, in screen pixels per second. ONE rate, for every
 * edge that is carrying anything.
 *
 * ── Why the rate left the edge ───────────────────────────────
 *
 * This encoded `attemptedRps` logarithmically, and it came out on a measurement
 * rather than an argument. `35 · log10(1 + rps)` reaches `MAX_DASH_SPEED` at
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
export const FLOW_SPEED = Math.min(116, MAX_DASH_SPEED);

export interface DashStyle {
  phase: number;
  color: number;
  width: number;
  /** Defaults to the read track's weave; `WRITE_DASH` is the write track's. */
  pattern?: { length: number; gap: number };
  alpha?: number;
  /** Distance to leave clear at the end of the path, in the path's own units. */
  trimEnd?: number;
}

/**
 * Dashes along a path, walked by arc length.
 *
 * **Takes the polyline rather than deriving one.** It used to be handed the
 * quadratic's three control points and sample them here, with a private copy of
 * `quadraticAt` to do it — a second derivation of a curve `edge-geometry`
 * already owned, and one that could only ever draw a bow. `edgePath` produces
 * the shape now, so a dash track follows whatever the edge actually is.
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
   * A dash track is drawn wider than the line it rides — `width * 1.35` — so the
   * last dash squeezed out around the head's barbs and read as the flow
   * leaking through a solid mark. Trimming the WALK rather than the path keeps
   * the geometry one polyline: every reader still sees the same shape, and only
   * the dashes stop short.
   */
  const total = (cumulative[cumulative.length - 1] ?? 0) - (style.trimEnd ?? 0);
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

/** Linear interpolation into the sampled polyline at a given arc length. */
const pointAtDistance = (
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

  const span = after - before;
  const t = span > 0 ? (distance - before) / span : 0;

  return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
};
