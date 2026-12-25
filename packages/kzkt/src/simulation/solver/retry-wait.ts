import { exp, log, pow } from "./correctly-rounded";
import {
  clampRate,
  normalCdf,
  normalCdfFromGaussian,
  normalQuantile,
  quantileAt,
  toSigma,
} from "./lognormal";

interface Moments {
  mean: number;
  variance: number;
}

/**
 * The first two moments of one attempt: the wire, plus a draw truncated at
 * whatever the timeout leaves after it.
 *
 * Closed form for a log-normal: the untruncated part up to `T` plus the mass
 * beyond it, all sitting at `T` exactly. `Φ` is the same `normalCdf` the timeout
 * rate is read from, so a truncation and the exceedance that describes it can
 * never disagree about where the cut falls.
 *
 * `Infinity` is not multiplied by the tail mass, which is zero there — that
 * product is `NaN`, and it is the one arithmetic trap in this file.
 */
const getAttemptMoments = (attempt: {
  p50Ms: number;
  p99Ms: number;
  networkMs: number;
  timeoutMs: number | undefined;
}): Moments => {
  const { p50Ms, p99Ms, networkMs, timeoutMs } = attempt;
  const sigma = toSigma(p50Ms, p99Ms);
  const median = log(p50Ms);
  /*
   * The timeout bounds the round trip, so the cap on the SERVICE's own draw is
   * what the wire leaves of it — and the network cost then goes back on the
   * mean at the end. A shift moves a distribution without stretching it, so the
   * variance is the truncated draw's own and this is exact rather than a fit.
   *
   * A budget shorter than the round trip leaves the target nothing: every
   * attempt spends the whole timeout and gets no answer, so the moments are
   * that constant with no spread rather than a truncation at zero, which would
   * report the attempt as free.
   */
  if (timeoutMs !== undefined && timeoutMs <= networkMs) return { mean: timeoutMs, variance: 0 };

  const cap = timeoutMs === undefined ? Infinity : timeoutMs - networkMs;
  // A zero-width pair is a constant, not a log-normal: the moments below would leave a rounding
  // remainder as its variance, and that remainder differs between engines.
  if (sigma === 0) return { mean: networkMs + Math.min(p50Ms, cap), variance: 0 };
  const isCapped = Number.isFinite(cap);

  const getShareBelowCap = (shift: number): number =>
    isCapped ? normalCdf((log(cap) - median - shift * sigma * sigma) / sigma) : 1;
  const beyond = isCapped ? 1 - normalCdf((log(cap) - median) / sigma) : 0;

  const mean =
    exp(median + (sigma * sigma) / 2) * getShareBelowCap(1) + (isCapped ? cap * beyond : 0);
  const secondMoment =
    exp(2 * median + 2 * sigma * sigma) * getShareBelowCap(2) + (isCapped ? cap * cap * beyond : 0);

  return { mean: networkMs + mean, variance: Math.max(0, secondMoment - mean * mean) };
};

/**
 * How likely each attempt count is, for one population with one attempt budget.
 *
 * `k` attempts happen when the first `k − 1` failed and the `k`th did not — and
 * the LAST one is the budget itself regardless of how it goes, which is why its
 * probability is `p^(B−1)` rather than `p^(B−1)(1−p)`. The two spellings differ
 * by exactly the mass that would otherwise go missing; these sum to one.
 *
 * Indexed by count, so slot 0 exists and is empty here. `hasShedFallback` is
 * what fills it: a request that spends its whole budget and fails anyway does
 * not pay for the last attempt, so `p^B` of the mass moves down one slot — and
 * at `B = 1` that lands on zero attempts, which is a call that failed fast
 * before doing anything. Both are the same rule, and the second only looks
 * like a special case.
 */
const getPopulationAttemptLaw = (
  errorRate: number,
  attempts: number,
  hasShedFallback: boolean,
): number[] => {
  const counts = Array.from({ length: attempts + 1 }, (_, count) =>
    count === 0
      ? 0
      : count < attempts
        ? pow(errorRate, count - 1) * (1 - errorRate)
        : pow(errorRate, attempts - 1),
  );
  if (!hasShedFallback) return counts;

  // The doomed final attempt, moved down a slot rather than scaled out of the
  // total. `p^B` is exactly `getResidualErrorRate` at this budget, which is what
  // keeps the wait agreeing with the outcome it is derived from.
  const doomed = pow(errorRate, attempts);
  counts[attempts] = (counts[attempts] ?? 0) - doomed;
  counts[attempts - 1] = (counts[attempts - 1] ?? 0) + doomed;

  return counts;
};

const getAttemptLaw = (call: {
  errorRate: number;
  attempts: number;
  permitted: number;
  hasShedFallback: boolean;
}): number[] => {
  const { errorRate, attempts, permitted, hasShedFallback } = call;
  const full = getPopulationAttemptLaw(errorRate, attempts, hasShedFallback);
  if (permitted >= 1) return full;

  const refused = getPopulationAttemptLaw(errorRate, 1, hasShedFallback);

  return full.map(
    (probability, count) => permitted * probability + (1 - permitted) * (refused[count] ?? 0),
  );
};

interface FittedComponent {
  probability: number;
  pointMass: number | undefined;
  median: number;
  sigma: number;
}

const fitComponent = (probability: number, mean: number, variance: number): FittedComponent => {
  if (variance <= 0) return { probability, pointMass: mean, median: 0, sigma: 0 };

  const sigma = Math.sqrt(log(1 + variance / (mean * mean)));
  const median = log(mean) - (sigma * sigma) / 2;

  return { probability, pointMass: undefined, median, sigma };
};

const SQRT_TWO_PI = Math.sqrt(2 * Math.PI);

interface MixtureValue {
  below: number;
  density: number;
}

const getMixtureAt = (wait: number, components: readonly FittedComponent[]): MixtureValue => {
  const logWait = log(wait);

  return components.reduce(
    (sum, each) => {
      if (each.pointMass !== undefined) {
        return {
          below: sum.below + each.probability * (wait >= each.pointMass ? 1 : 0),
          density: sum.density,
        };
      }
      const z = (logWait - each.median) / each.sigma;
      const gaussian = exp((-z * z) / 2);
      return {
        below: sum.below + each.probability * normalCdfFromGaussian(z, gaussian),
        density: sum.density + (each.probability * gaussian) / (SQRT_TWO_PI * each.sigma * wait),
      };
    },
    { below: 0, density: 0 },
  );
};

const NEWTON_MAX_ITERATIONS = 40;

/** On a narrow component a step can be small where the level is still far, so both have to be. */
const NEWTON_MAX_RESIDUAL = 1e-3;

/**
 * A point mass is its own quantile; a mass at zero has no start to offer and
 * the midpoint is used. Whatever comes back is clamped into the bracket by the
 * caller, so a seed can only ever shorten the search, never leave it.
 */
const getSeedWaitMs = (heaviest: FittedComponent, quantile: number): number | undefined => {
  if (heaviest.pointMass !== undefined) {
    return heaviest.pointMass > 0 ? heaviest.pointMass : undefined;
  }

  return exp(heaviest.median + heaviest.sigma * normalQuantile(quantile));
};

interface Search {
  low: number;
  high: number;
  at: number;
  lastStep: number;
  iterations: number;
}

/**
 * Newton's own stop is taken only on a Newton step: wherever any component is
 * continuous the CDF is strictly increasing, so a converged step is the unique root.
 */
const solveLevel = (
  components: readonly FittedComponent[],
  heaviest: FittedComponent,
  quantile: number,
  ceiling: number,
): number => {
  const tolerance = ceiling / pow(2, BISECTION_STEPS);

  const advanceSearch = (search: Search): number => {
    const { below, density } = getMixtureAt(search.at, components);
    // `F ≥ q` is the high side, exactly as the bisection read it. On a
    // staircase the residual is zero across a whole tread, and the quantile is
    // the tread's LEFT edge — `inf{x : F(x) ≥ q}` — which only a bracket that
    // keeps closing from above can find. A zero residual is not an answer.
    const residual = below - quantile;
    const low = residual < 0 ? search.at : search.low;
    const high = residual < 0 ? search.high : search.at;
    if (high - low <= Math.min(tolerance, high / pow(2, BISECTION_STEPS))) return low;

    const newtonStep = density > 0 ? residual / density : Infinity;
    const newtonAt = search.at - newtonStep;
    const isNewtonStepTaken =
      newtonAt > low && newtonAt < high && Math.abs(newtonStep) < Math.abs(search.lastStep) / 2;

    const hasConverged =
      Math.abs(newtonStep) <= tolerance && Math.abs(residual) <= NEWTON_MAX_RESIDUAL;
    if (isNewtonStepTaken && hasConverged) return newtonAt;
    if (search.iterations + 1 >= NEWTON_MAX_ITERATIONS) return low;

    return advanceSearch({
      low,
      high,
      at: isNewtonStepTaken ? newtonAt : (low + high) / 2,
      lastStep: isNewtonStepTaken ? newtonStep : (high - low) / 2,
      iterations: search.iterations + 1,
    });
  };

  const seed = getSeedWaitMs(heaviest, quantile);
  const start = seed !== undefined && seed > 0 && seed < ceiling ? seed : ceiling / 2;

  return advanceSearch({ low: 0, high: ceiling, at: start, lastStep: ceiling, iterations: 0 });
};

/**
 * The search's resolution — the bracket over `2²⁰` — and the most halvings the
 * safeguard in `solveLevel` can take before it stops.
 *
 * Set by what sits underneath rather than by taste. The bracket is
 * `attempts × timeout`, or four times the summed per-attempt reach without one
 * — seconds at the extreme — so this resolves it to a few microseconds, forty
 * times inside the tenth of a millisecond latency is read at, and already below
 * the `normalCdf` the mixture is a sum of, whose own error is 7.5 × 10⁻⁸.
 * MODEL §3.4; scope-solver-performance has what it
 * was before and what each change moved.
 */
const BISECTION_STEPS = 20;

export type QuantileFunction = (quantile: number) => number;

export const fitRetriedWait = (call: {
  target: { p50Ms: number; p99Ms: number };
  networkMs: number;
  timeoutMs: number | undefined;
  errorRate: number;
  attempts: number;
  permitted: number;
  /** `fallback: "fail"`: the doomed final attempt fails fast instead of waiting. */
  hasShedFallback: boolean;
}): QuantileFunction => {
  const { target, networkMs, timeoutMs, errorRate, attempts } = call;
  const { mean, variance } = getAttemptMoments({ ...target, networkMs, timeoutMs });
  if (mean <= 0) return () => 0;

  const probabilities = getAttemptLaw({
    errorRate: clampRate(errorRate),
    attempts: Math.floor(attempts),
    permitted: call.permitted,
    hasShedFallback: call.hasShedFallback,
  });
  const components = probabilities.map((probability, count) =>
    fitComponent(probability, count * mean, count * variance),
  );
  const heaviest = components.reduce((best, each) =>
    each.probability > best.probability ? each : best,
  );

  /*
   * With a timeout this is a HARD bound and not a bracket hint: every attempt
   * capped at `T` means the total cannot pass `attempts × T`, whatever the
   * fitted shape says. The fit does not know that — a log-normal matched to a
   * truncated sum's moments still has an unbounded tail — so a bracket that
   * reached past it returned 62.9ms for two attempts at a 30ms timeout, which
   * is a wait no request in that design can experience. Found by the property
   * test rather than by the examples.
   *
   * Without a timeout there is no hard bound, so this is a bracket: four times
   * the sum of the per-attempt p99s, which sits far above the sum's own
   * quantile because independent attempts do not share a bad day.
   */
  const mostAttempts = probabilities.length - 1;

  return (quantile) => {
    /*
     * The basis is the level actually being asked for, not the p99. A fanned-out
     * caller waits for the slowest of N, which is read at `q^(1/N)` — 0.9993 for
     * a hundred and fifty calls at the p99 — and a bracket built from the p99
     * alone can sit BELOW the answer there. `Math.max` keeps the old bound as a
     * floor, so every level at or under the p99 brackets exactly as it did.
     */
    const reach = Math.max(target.p99Ms, quantileAt(target.p50Ms, target.p99Ms, quantile));
    const ceiling =
      timeoutMs === undefined ? mostAttempts * (networkMs + reach) * 4 : mostAttempts * timeoutMs;

    return solveLevel(components, heaviest, quantile, ceiling);
  };
};

export const isRetried = (attempts: number, errorRate: number): boolean =>
  Math.floor(attempts) > 1 && clampRate(errorRate) > 0;
