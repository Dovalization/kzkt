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
 * What a retried call costs its caller, as a quantile of the TOTAL wait.
 *
 * **The thing `getEdgeWaitMs` could not say, and said so.** Its docstring read:
 * _"still first-order, and still not a p99: the p99 of a retried call is a
 * convolution of quantiles, and this has one quantile and no distribution."_
 * The second half expired when the walk gained a fitted log-normal — every
 * target has a distribution now — so the convolution is answerable.
 *
 * The old expression was `E[attempts] × the track's own quantile`, which is a
 * mean multiplied by a quantile. Two errors ride on that, and they pull in
 * OPPOSITE directions, which is why it could not simply be scaled:
 *
 * - **Sum of quantiles beats quantile of sum.** Three attempts will not all
 *   have their bad day at once, so multiplying a p99 by three overstates.
 * - **The mean attempt count is not the tail attempt count.** At the p99 you
 *   are in the unlucky case that used every attempt, not the average one, so
 *   multiplying by `E[N]` understates.
 *
 * Which wins depends on the design. With no timeout the durations are wide and
 * the first dominates: measured against simulation, a three-attempt edge at a
 * 90% failure rate reported its p99 **39% high**. With a tight timeout the
 * durations collapse onto the timeout itself, the first error vanishes, and the
 * second dominates: the same edge at a 20 ms timeout reported **22% low**.
 *
 * ── The estimator ───────────────────────────────────────────
 *
 * Keep `N` discrete and smooth the sum. For each attempt count `k`, the total
 * is a sum of `k` truncated draws, which moment-matches well to a log-normal —
 * that much is Fenton–Wilkinson, and it is what the naive version got right.
 * Then MIX over `k` with the attempt-count probabilities rather than collapsing
 * them to a mean, and invert the mixture for the quantile.
 *
 * Both halves are load-bearing. Moment-matching the whole thing in one go —
 * one log-normal for the lot — was tried against the simulation and is WORSE
 * than the expression it replaces wherever a timeout binds (+28% against −22%),
 * because a heavily-truncated total is spiky, clustering near `T`, `2T`, `3T`,
 * and a single log-normal smooths those into a fat tail it does not have.
 *
 * That is the documented failure mode of the method rather than a surprise:
 * moment-matching a sum of log-normals to one log-normal is Fenton–Wilkinson,
 * which the literature reports as accurate in the upper tail but breaking down
 * at large component σ and blind to multimodality. Applying it WITHIN each
 * fixed-`k` sum, which is what this does, is the endorsed use.
 * scope-literature-assessment §1.
 *
 * Measured over eighteen (pair, timeout, failure rate, budget, track) cases,
 * mean absolute error against simulation: **8.0% → 2.0%**, worst case 39% → 6%.
 *
 * ── What it does not model ──────────────────────────────────
 *
 * Attempts are iid, which is what the expression it replaces already assumed —
 * a failed attempt and a successful one are drawn from the same distribution.
 * In practice a timing-out attempt takes exactly the timeout while a successful
 * one takes less, so the two are correlated with the outcome. Naming it rather
 * than fixing it: correcting that needs the failure to be decomposed into
 * timeout and downstream-error halves, and `getEdgeErrorRate` combines them
 * before this ever sees them.
 */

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
  failureRate: number,
  attempts: number,
  hasShedFallback: boolean,
): number[] => {
  const counts = Array.from({ length: attempts + 1 }, (_, count) =>
    count === 0
      ? 0
      : count < attempts
        ? pow(failureRate, count - 1) * (1 - failureRate)
        : pow(failureRate, attempts - 1),
  );
  if (!hasShedFallback) return counts;

  // The doomed final attempt, moved down a slot rather than scaled out of the
  // total. `p^B` is exactly `getResidualErrorRate` at this budget, which is what
  // keeps the wait agreeing with the outcome it is derived from.
  const doomed = pow(failureRate, attempts);
  counts[attempts] = (counts[attempts] ?? 0) - doomed;
  counts[attempts - 1] = (counts[attempts - 1] ?? 0) + doomed;

  return counts;
};

/**
 * The attempt-count law across both populations a retry budget creates.
 *
 * A budget does not shorten every request's retries — it stops retrying once
 * the ratio is spent, so some requests follow the whole policy and the rest
 * get one attempt (`getRetriedShare`). Those are two different laws over
 * attempt counts, and averaging their MEANS was the approximation this
 * replaces: a mixture is not its own average, and a quantile of a mixture is
 * nowhere near a quantile scaled by one.
 *
 * `permitted === 1` reproduces the single-population law term for term, which
 * is what keeps every edge with no budget identical.
 */
const getAttemptLaw = (call: {
  failureRate: number;
  attempts: number;
  permitted: number;
  hasShedFallback: boolean;
}): number[] => {
  const { failureRate, attempts, permitted, hasShedFallback } = call;
  const full = getPopulationAttemptLaw(failureRate, attempts, hasShedFallback);
  if (permitted >= 1) return full;

  const refused = getPopulationAttemptLaw(failureRate, 1, hasShedFallback);

  return full.map(
    (probability, count) => permitted * probability + (1 - permitted) * (refused[count] ?? 0),
  );
};

/**
 * One component of the mixture: a log-normal fitted to a stated mean and
 * variance, weighted by how likely its attempt count is. A spread of zero is a
 * point mass at `mean` — a step in the CDF, and no density for a slope to read.
 */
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

/** The mixture's CDF and density at one wait, each component's from the same `z`. */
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

/**
 * Where the search starts: the heaviest component's own quantile, which is
 * one `normalQuantile` and lands inside a real lobe of the mixture.
 *
 * From the bracket's midpoint, half of Newton's iterations were the safeguard
 * walking in — the midpoint sits two to six times above the answer, where the
 * density is tiny and every step lands outside the bracket. From here the
 * search is in its quadratic regime at once: two iterations where there were
 * eight on the retried bench, and five where there were nine in a storm.
 *
 * The heaviest component rather than a log-normal moment-matched to the whole
 * mixture, though that one is a shade faster when the mixture is unimodal. A
 * retry mixture is bimodal at moderate failure rates, and a single log-normal
 * fitted to the lot lands in the valley between the lobes — the same failure
 * this file recorded when it tried one as the ESTIMATE — so in a storm it
 * takes seven iterations, half of them bisections, where this takes five.
 * scope-solver-performance has all six variants measured.
 *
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
 * The level's wait: safeguarded Newton on the mixture CDF, inside a bracket
 * that never widens.
 *
 * A Newton step is taken wherever it lands inside the bracket and at least
 * halves the previous step; otherwise the bracket is bisected. So the search
 * cannot do worse than bisection, and on the smooth stretches it converges
 * quadratically — eight iterations where twenty halvings were needed, at the
 * same tolerance, landing within 5 × 10⁻⁶% of where thirty-two landed.
 *
 * Two readings are conventions rather than details. `F ≥ q` is the high side,
 * exactly as the bisection read it: on a staircase — every component a point
 * mass — the residual is zero across a whole tread and the density is zero
 * everywhere, so only the bracket can find the tread's left edge,
 * `inf{x : F(x) ≥ q}`, which is the quantile of a mixture with atoms. A zero
 * residual is therefore not an answer, and a search the bisection resolved
 * returns the bracket's low end. And Newton's own stop is taken only on a
 * Newton step: wherever any component is continuous the CDF is strictly
 * increasing, so a converged step is the unique root.
 *
 * Deterministic: fixed bracket, a start that is a function of the mixture and
 * the level (`getSeedWaitMs`), and the same inputs walk the same path (invariant 1).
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
    if (high - low <= tolerance) return low;

    const newtonStep = density > 0 ? residual / density : Infinity;
    const newtonAt = search.at - newtonStep;
    const isNewtonStepTaken =
      newtonAt > low && newtonAt < high && Math.abs(newtonStep) < Math.abs(search.lastStep) / 2;

    if (isNewtonStepTaken && Math.abs(newtonStep) <= tolerance) return newtonAt;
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

/**
 * The total wait across every attempt this policy makes, as a function of the
 * level asked for.
 *
 * Fitted once and read at every track: the moments, the attempt law and the
 * mixture depend on the edge and its target, not on the quantile, and the walk
 * reads both tracks of every child. Only the bracket and the search depend on
 * the level, so only they are inside the function returned.
 *
 * Searched rather than solved, because a mixture of log-normals has no
 * inverse in closed form — `solveLevel` is the search.
 */
export const fitRetriedWait = (call: {
  target: { p50Ms: number; p99Ms: number };
  networkMs: number;
  timeoutMs: number | undefined;
  failureRate: number;
  attempts: number;
  /**
   * The share of requests a budget lets follow the whole policy —
   * `getRetriedShare`. `1` is no budget, and reproduces the old law exactly.
   */
  permitted: number;
  /** `fallback: "shed"`: the doomed final attempt fails fast instead of waiting. */
  hasShedFallback: boolean;
}): QuantileFunction => {
  const { target, networkMs, timeoutMs, failureRate, attempts } = call;
  const { mean, variance } = getAttemptMoments({ ...target, networkMs, timeoutMs });
  if (mean <= 0) return () => 0;

  const probabilities = getAttemptLaw({
    failureRate: clampRate(failureRate),
    attempts: Math.floor(attempts),
    permitted: call.permitted,
    hasShedFallback: call.hasShedFallback,
  });
  // Indexed BY count now, so slot 0 is a call that paid nothing — a fitted
  // pair of zeroes is the point mass `fittedBelow` already returns for a
  // spread of zero, so the sum below needs no arm for it.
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

/**
 * Whether there is a distribution to build at all.
 *
 * Both arms are exact rather than cheap: one attempt IS the target's own
 * truncated quantile, and a failure rate of zero means the second attempt never
 * happens, so the total is the first one. `getEdgeWaitMs` returns that directly,
 * which is what keeps every design without a live retry bit-identical.
 *
 * Both tracks qualify. The p50 is not spared because it is "only the median" —
 * measured against simulation it was the worse of the two on several cases,
 * off by 15% where the p99 was off by 6%.
 */
export const isRetried = (attempts: number, failureRate: number): boolean =>
  Math.floor(attempts) > 1 && clampRate(failureRate) > 0;
