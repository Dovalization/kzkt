import { exp, log, pow } from "./correctly-rounded";

/** Its own module because `retry-wait.ts` needs it too, and importing it from `edge.ts` makes a cycle. */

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
  return normalCdfFromGaussian(z, exp((-z * z) / 2));
}

/**
 * `normalCdf` for a caller that already holds `exp(−z²/2)`, so a density read at the same `z`
 * costs no second `exp`. The bits are `normalCdf`'s: `(−z·z)` is the same number for `z` and `−z`.
 */
export const normalCdfFromGaussian = (z: number, gaussian: number): number =>
  z < 0 ? 1 - getUpperCdf(-z, gaussian) : getUpperCdf(z, gaussian);

const getUpperCdf = (z: number, gaussian: number): number => {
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
    const q = Math.sqrt(-2 * log(probability));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (probability > 1 - P_LOW) {
    const q = Math.sqrt(-2 * log(1 - probability));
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
 * literal spelled in one of them is a level the other would not follow.
 */
export const TRACKS = { p50: 0.5, p99: 0.99 } as const;
export type Track = keyof typeof TRACKS;

/** `p99 = mean × ln(100)` for an exponential — the fallback tail's calibration. */
const P99_OVER_MEAN_EXPONENTIAL = log(100);

const isWellFormedPair = (p50: number, p99: number): boolean => p50 > 0 && p99 > p50;

const NEAR_DETERMINISTIC_RATIO = 1.05;
const NEAR_DETERMINISTIC_SIGMA = log(NEAR_DETERMINISTIC_RATIO) / Z99;

export const toSigma = (p50: number, p99: number): number => log(p99 / p50) / Z99;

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

  if (!isWellFormedPair(p50, p99)) return quantile < TRACKS.p50 ? p50 : p99;
  if (quantile <= 0) return 0;
  if (quantile >= 1) return Infinity;

  return p50 * pow(p99 / p50, normalQuantile(quantile) / Z99);
};

/**
 * A third quantile, from the two the walk actually produced.
 *
 * Nothing in the registry states a p95, so it is interpolated rather than
 * carried.
 */
export const interpolateP95 = (p50: number, p99: number): number => quantileAt(p50, p99, 0.95);

/**
 * The mean, which is what Little's Law wants and neither stated quantile is.
 */
export function toMean(p50: number, p99: number): number {
  if (p99 <= 0) return Math.max(0, p50);
  if (p50 <= 0) return p99 / P99_OVER_MEAN_EXPONENTIAL;
  if (p99 <= p50) return p50;

  const sigma = toSigma(p50, p99);
  return p50 * exp((sigma * sigma) / 2);
}

/** The mean of each (p50, p99) pair, by p50 and then by p99, found once for one solve. */
export type Means = Map<number, Map<number, number>>;

/** `toMean`, read from `means` when the pair was asked for before in this solve. */
export const getCachedMean = (means: Means, p50: number, p99: number): number => {
  const byP99 = means.get(p50) ?? new Map<number, number>();
  if (byP99.size === 0) means.set(p50, byP99);
  const known = byP99.get(p99);
  if (known !== undefined) return known;
  const mean = toMean(p50, p99);
  byP99.set(p99, mean);
  return mean;
};

export function exceedance(p50: number, p99: number, thresholdMs: number): number {
  if (p99 <= 0) return 0;
  if (thresholdMs <= 0) return 1;
  if (p50 > 0 && p99 === p50) {
    return normalCdf(-log(thresholdMs / p50) / NEAR_DETERMINISTIC_SIGMA);
  }
  if (!isWellFormedPair(p50, p99)) {
    return exp((-thresholdMs * P99_OVER_MEAN_EXPONENTIAL) / p99);
  }

  return normalCdf(-log(thresholdMs / p50) / toSigma(p50, p99));
}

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

  const level = pow(quantile, 1 / parallelCalls);
  if (p50 <= 0) return single * (log(1 - level) / log(1 - quantile));

  return p50 * exp(toSigma(p50, p99) * normalQuantile(level));
}
