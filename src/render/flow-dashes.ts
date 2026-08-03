import type { Point } from "@/engine/projection";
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
 * encoded without saying.
 *
 * Both PERIOD and SPEED decide it, per track. A track aliases when it advances
 * more than `SAFE_PERIOD_FRACTION` of its own period in a frame, so what bounds
 * the base rate is `period / factor` — a short pattern is dangerous, and a short
 * pattern running fast is worse. Taking the minimum across the tracks is what
 * makes the write weave safe rather than merely tempting: bound on the read
 * track alone and the dots would run visibly BACKWARDS beside forward-running
 * dashes at the top of the Speed slider, a defect that only ever appears at the
 * far end of a control.
 */
const TIGHTEST_TRACK = Math.min(READ_PERIOD, WRITE_PERIOD / WRITE_SPEED_FACTOR);

const MAX_DASH_SPEED = (TIGHTEST_TRACK * SAFE_PERIOD_FRACTION * FRAME_RATE) / MAX_SPEED_FACTOR;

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
 * What motion still says is binary and worth keeping: `drawEdges` draws dashes
 * only when `attemptedRps > 0`, so a live path moves and a dead one does not.
 *
 * 116 is what the old coefficient produced for a typical board. The clamp is
 * what actually binds now — the write track's short, slightly-slower weave pulls
 * it to about 85 — and it is a clamp rather than an assertion precisely so
 * tightening either weave slows the flow instead of silently aliasing it. 85 is
 * still well clear of the 53 px/s that an earlier round found "reads as stalled
 * rather than as slow".
 */
export const FLOW_SPEED = Math.min(116, MAX_DASH_SPEED);

export interface DashStyle {
  phase: number;
  color: number;
  width: number;
  /** Defaults to the read track's weave; `WRITE_DASH` is the write track's. */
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
