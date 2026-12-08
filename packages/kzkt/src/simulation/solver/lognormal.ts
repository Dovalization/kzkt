/**
 * One latency distribution, fitted to the two quantiles the walk carries.
 *
 * **Its own module because two things fit distributions now**, and the second
 * cannot import the first from `edge.ts` without a cycle: `retry-wait.ts` needs
 * the same normal CDF and the same `p50`/`p99` fit that `exceedance` and
 * `maxOfN` are built from. Moved verbatim, and the reasoning below is the
 * reasoning it shipped with.
 *
 * The registry states a p50 and a p99 per component, and the walk carries both
 * tracks through the graph — so at any node there is a pair, and every question
 * about the shape between and beyond them ("what is the p95", "what is the
 * mean", "how often does this exceed a timeout", "what does the slowest of N
 * parallel calls look like") is answered by ONE distribution fitted to that
 * pair, rather than by a different assumption per call site.
 *
 * Log-normal is that distribution: the usual model for service latency, and
 * the cheapest two-parameter family that passes exactly through both stated
 * quantiles. With median `m` and shape `σ`, quantile q is `m·exp(z_q·σ)`, so
 *
 *     σ = ln(p99/p50) / z₉₉
 *
 * and everything below is algebra on that. The registry's own pairs are why a
 * single constant could never substitute: 45/12, 18/3 and 4/1 are three
 * different tail shapes, and any formula that ignores the p50 flattens them
 * into one.
 *
 * Degenerate pairs fall back rather than throw — `solve()` does not get to
 * refuse a design (invariant 6). A pair with no p50 keeps an exponential tail
 * (smooth, and calibrated so p99 means 1%); a zero-width pair is a point mass
 * and answers accordingly.
 */

/** Rates are probabilities. Anything outside [0, 1] is a bug upstream, not a signal. */
export const EPSILON = 1e-9;

export const clampRate = (rate: number): number =>
  Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 0;

/**
 * Standard normal CDF, Zelen & Severo (Abramowitz & Stegun 26.2.17).
 *
 * |error| < 7.5e-8 — far below anything a latency model can claim. Chosen over
 * an `erf` dependency because the engine is dependency-free by design.
 */
export function normalCdf(z: number): number {
  return normalCdfFromGaussian(z, Math.exp((-z * z) / 2));
}

/**
 * `normalCdf` for a caller that already holds `exp(−z²/2)`, so a density read at the same `z`
 * costs no second `exp`. The bits are `normalCdf`'s: `(−z·z)` is the same number for `z` and `−z`.
 */
export const normalCdfFromGaussian = (z: number, gaussian: number): number =>
  z < 0 ? 1 - upperCdf(-z, gaussian) : upperCdf(z, gaussian);

const upperCdf = (z: number, gaussian: number): number => {
  const t = 1 / (1 + 0.2316419 * z);
  const density = gaussian / Math.sqrt(2 * Math.PI);
  const polynomial =
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));

  return 1 - density * polynomial;
};

/**
 * Standard normal quantile (inverse CDF), Acklam's rational approximation.
 *
 * Relative error < 1.15e-9 across (0, 1). Needed for `maxOfN`: the quantile of
 * the slowest of N parallel calls sits at `q^(1/N)`, a level that depends on N
 * and so cannot be a precomputed constant.
 */
export function normalQuantile(probability: number): number {
  if (probability <= 0) return -Infinity;
  if (probability >= 1) return Infinity;

  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
    -3.066479806614716e1, 2.506628277459239,
  ] as const;
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
    -1.328068155288572e1,
  ] as const;
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ] as const;
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416,
  ] as const;

  const P_LOW = 0.02425;

  if (probability < P_LOW) {
    const q = Math.sqrt(-2 * Math.log(probability));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (probability > 1 - P_LOW) {
    const q = Math.sqrt(-2 * Math.log(1 - probability));
    return (
      -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }

  const q = probability - 0.5;
  const r = q * q;
  return (
    ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
  );
}

/**
 * One source of truth for the z-score everything here keys on, derived from the
 * same approximation the variable-level quantiles use — two spellings of z₉₉
 * that differ in the fifth digit would put a permanent, meaningless bias
 * between `quantileAt` and `maxOfN`.
 */
const Z99 = normalQuantile(0.99);

/**
 * The two quantiles the walk carries, everywhere it carries them.
 *
 * Named so a caller cannot swap them — and here rather than beside either
 * reader, because both `edge.ts` and `walk.ts` work in these two levels and a
 * literal spelled in one of them is a level the other would not follow. That
 * was live: this pair lived in `edge.ts` while the walk itself wrote `0.5` and
 * `0.99` bare in four places, so a third track added to one would have left
 * the other answering two.
 */
export const TRACKS = { p50: 0.5, p99: 0.99 } as const;
export type Track = keyof typeof TRACKS;

/** `p99 = mean × ln(100)` for an exponential — the fallback tail's calibration. */
const P99_OVER_MEAN_EXPONENTIAL = Math.log(100);

const isWellFormedPair = (p50: number, p99: number): boolean => p50 > 0 && p99 > p50;

/**
 * The width a pair that declares none is read as having, for `exceedance`.
 *
 * A log-normal's answer runs from about 99% to about 1% across exactly the
 * ratio it is fitted to, so this number IS the transition band: the timeout
 * rate ramps between `p50 / 1.05` and `p50 × 1.05` and is flat outside it.
 *
 * **What it buys is continuity, not a gentle curve on the slider.** A five
 * percent band is narrower than the latency change between two rungs of the
 * traffic sweep, so a user moving the slider sees the rate go from all to
 * none in one step either way — the honest reading of a service that always
 * takes the same time. What a point mass would add on top of that is a
 * DISCONTINUITY, and `exceedance` feeds a fixed point: a function that jumps
 * is one the iteration can straddle without settling. So this is the tightest
 * shape that is still differentiable, rather than an attempt to make a
 * deterministic service look variable.
 */
const NEAR_DETERMINISTIC_RATIO = 1.05;
const NEAR_DETERMINISTIC_SIGMA = Math.log(NEAR_DETERMINISTIC_RATIO) / Z99;

export const toSigma = (p50: number, p99: number): number => Math.log(p99 / p50) / Z99;

/**
 * Any quantile of the fitted pair — `m·exp(z_q·σ)`.
 *
 * Exact at the two levels the pair states, by construction rather than by
 * luck: at `q = 0.5` the exponent is zero and this is the p50, and at
 * `q = 0.99` the `σ` cancels and this is the p99. That is what lets a caller
 * read BETWEEN the tracks without moving any design that only ever asks for
 * one of them.
 *
 * Wanted the day a population had to be read deeper into its own tail: a
 * breaker rejecting `f` of calls leaves the rest carrying the whole
 * distribution, so their q-quantile sits at `(q − f)/(1 − f)`, which is not a
 * level either track holds. Degenerate inputs fall back to the p99, which is
 * what a zero-width distribution means at every level.
 */
export const quantileAt = (p50: number, p99: number, quantile: number): number => {
  /*
   * The two stated levels are returned AS STATED rather than recovered. The
   * algebra is exact in real arithmetic and a few ulps off in doubles —
   * `exp(σ · z₉₉)` came back as 200.00000000000003 for a pair whose p99 is
   * 200 — and this file's numbers are compared to the digit by a parity suite
   * whose whole job is to notice that a design did not move.
   */
  if (quantile === TRACKS.p50) return p50;
  if (quantile === TRACKS.p99) return p99;

  // No shape to read between them. The two-point answer is what every caller
  // had before this function existed, so a degenerate pair keeps it.
  if (!isWellFormedPair(p50, p99)) return quantile < TRACKS.p50 ? p50 : p99;
  if (quantile <= 0) return 0;
  if (quantile >= 1) return Infinity;

  return p50 * (p99 / p50) ** (normalQuantile(quantile) / Z99);
};

/**
 * A third quantile, from the two the walk actually produced.
 *
 * Nothing in the registry states a p95, so it is interpolated rather than
 * carried. `p50 · (p99/p50)^(z₉₅/z₉₉)` was the spelling here and is the same
 * number `quantileAt` produces; one expression for "read the fitted pair at a
 * level" is worth more than two that agree.
 */
export const interpolateP95 = (p50: number, p99: number): number => quantileAt(p50, p99, 0.95);

/**
 * The mean, which is what Little's Law wants and neither stated quantile is.
 *
 * Log-normal: `mean = m·exp(σ²/2)`, always above the median and pulled up by
 * exactly as much tail as the pair declares. A pair with no p50 falls back to
 * the exponential's `p99/ln(100)`; a zero-width pair IS its own mean.
 */
export function toMean(p50: number, p99: number): number {
  if (p99 <= 0) return Math.max(0, p50);
  if (p50 <= 0) return p99 / P99_OVER_MEAN_EXPONENTIAL;
  if (p99 <= p50) return p50;

  const sigma = toSigma(p50, p99);
  return p50 * Math.exp((sigma * sigma) / 2);
}

/**
 * The fraction of requests that take longer than a threshold — the timeout
 * model, fitted to the component's own declared tail rather than to one shape
 * for every component.
 *
 * `P(X > T) = Φ(−ln(T/m)/σ)`. At `T = p99` this is exactly 1% by construction,
 * which is the same calibration the exponential fallback keeps — the two
 * models agree at the one point the registry actually states, and differ in
 * how fast the tail dies beyond it.
 *
 * Smooth everywhere, deliberately: a point mass answers with a step at T, and
 * a step in the middle of the traffic slider is the cliff `timeoutRate` has
 * always refused to have.
 *
 * **A zero-width pair is read as a very tight log-normal, not as an
 * exponential.** `p50 === p99` is a service that always takes the same time,
 * and the exponential fallback answered as though its median were 6.6 times
 * lower: a deterministic 10ms service reported 2.5% of requests exceeding 8ms
 * where the truth is all of them, which is the unsafe direction, and 0.4%
 * exceeding 12ms where the truth is none. It is treated as stating a ratio of
 * `NEAR_DETERMINISTIC_RATIO` instead, which keeps the shape and the smoothness
 * and moves the answer to within a few percent of the step it should be.
 * scope-simulation-audit E2
 *
 * The fallback stays for a pair that is not merely narrow but incoherent — a
 * non-positive median, or a p99 under it — where there is no median to be
 * tight around.
 */
export function exceedance(p50: number, p99: number, thresholdMs: number): number {
  if (p99 <= 0) return 0;
  if (thresholdMs <= 0) return 1;
  if (p50 > 0 && p99 === p50) {
    return normalCdf(-Math.log(thresholdMs / p50) / NEAR_DETERMINISTIC_SIGMA);
  }
  if (!isWellFormedPair(p50, p99)) {
    return Math.exp((-thresholdMs * P99_OVER_MEAN_EXPONENTIAL) / p99);
  }

  return normalCdf(-Math.log(thresholdMs / p50) / toSigma(p50, p99));
}

/**
 * What the slowest of N parallel calls costs, at the track's own quantile.
 *
 * Fan-out multiplies failure and it also widens the wait: a caller needing N
 * responses waits for the last one, and `P(max ≤ t) = P(single ≤ t)^N`, so the
 * q-quantile of the max is the single call's quantile at level `q^(1/N)` —
 * `m·exp(σ·z_{q^(1/N)})` under the fitted pair. At `N = 1` this is the track
 * value exactly.
 *
 * The fitted form is worth having over a constant multiplier because width is
 * what drives it: N deterministic calls finish together and the widening is
 * zero, which is precisely what a zero-width pair returns here. The
 * no-p50 fallback widens the exponential tail instead —
 * `ln(1 − q^(1/N)) / ln(1 − q)` applied to the track's own value.
 */
/**
 * Which quantile is being read, and across how many calls made at once.
 *
 * Named because the pair before it is two numbers too — `maxOfN(p50, p99, q,
 * n)` was four in a row, and any transposition of them compiles (CS015). The
 * fitted pair stays positional, as it is on `toSigma`, `toMean`, `exceedance`
 * and `interpolateP95`; this is the half with nothing to tell it apart.
 */
export interface ParallelQuantile {
  quantile: number;
  /** `1` is a single call, and returns the track value exactly. */
  parallelCalls: number;
}

export function maxOfN(
  p50: number,
  p99: number,
  { quantile, parallelCalls }: ParallelQuantile,
): number {
  const single = quantile <= 0.5 ? p50 : p99;
  if (parallelCalls <= 1 || single <= 0) return single;
  if (p99 <= p50) return single;

  const level = quantile ** (1 / parallelCalls);
  if (p50 <= 0) return single * (Math.log(1 - level) / Math.log(1 - quantile));

  return p50 * Math.exp(toSigma(p50, p99) * normalQuantile(level));
}
