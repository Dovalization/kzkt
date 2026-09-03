import { clampRate, normalCdf, quantileAt, toSigma } from "./lognormal";

/**
 * What a retried call costs its caller, as a quantile of the TOTAL wait.
 *
 * **The thing `edgeWaitMs` could not say, and said so.** Its docstring read:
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
 * `docs/scoping/scope-literature-assessment.md` §1.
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
 * timeout and downstream-error halves, and `edgeFailureRate` combines them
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
const attemptMoments = (attempt: {
  p50Ms: number;
  p99Ms: number;
  networkMs: number;
  timeoutMs: number | undefined;
}): { mean: number; variance: number } => {
  const { p50Ms, p99Ms, networkMs, timeoutMs } = attempt;
  const sigma = toSigma(p50Ms, p99Ms);
  const median = Math.log(p50Ms);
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
  const isCapped = Number.isFinite(cap);

  const below = (shift: number): number =>
    isCapped ? normalCdf((Math.log(cap) - median - shift * sigma * sigma) / sigma) : 1;
  const beyond = isCapped ? 1 - normalCdf((Math.log(cap) - median) / sigma) : 0;

  const mean = Math.exp(median + (sigma * sigma) / 2) * below(1) + (isCapped ? cap * beyond : 0);
  const secondMoment =
    Math.exp(2 * median + 2 * sigma * sigma) * below(2) + (isCapped ? cap * cap * beyond : 0);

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
const attemptCounts = (
  failureRate: number,
  attempts: number,
  hasShedFallback: boolean,
): number[] => {
  const counts = Array.from({ length: attempts + 1 }, (_, count) =>
    count === 0
      ? 0
      : count < attempts
        ? failureRate ** (count - 1) * (1 - failureRate)
        : failureRate ** (attempts - 1),
  );
  if (!hasShedFallback) return counts;

  // The doomed final attempt, moved down a slot rather than scaled out of the
  // total. `p^B` is exactly `residualFailure` at this budget, which is what
  // keeps the wait agreeing with the outcome it is derived from.
  const doomed = failureRate ** attempts;
  counts[attempts] = (counts[attempts] ?? 0) - doomed;
  counts[attempts - 1] = (counts[attempts - 1] ?? 0) + doomed;

  return counts;
};

/**
 * The attempt-count law across both populations a retry budget creates.
 *
 * A budget does not shorten every request's retries — it stops retrying once
 * the ratio is spent, so some requests follow the whole policy and the rest
 * get one attempt (`retriedFraction`). Those are two different laws over
 * attempt counts, and averaging their MEANS was the approximation this
 * replaces: a mixture is not its own average, and a quantile of a mixture is
 * nowhere near a quantile scaled by one.
 *
 * `permitted === 1` reproduces the single-population law term for term, which
 * is what keeps every edge with no budget identical.
 */
const attemptLaw = (call: {
  failureRate: number;
  attempts: number;
  permitted: number;
  hasShedFallback: boolean;
}): number[] => {
  const { failureRate, attempts, permitted, hasShedFallback } = call;
  const full = attemptCounts(failureRate, attempts, hasShedFallback);
  if (permitted >= 1) return full;

  const refused = attemptCounts(failureRate, 1, hasShedFallback);

  return full.map(
    (probability, count) => permitted * probability + (1 - permitted) * (refused[count] ?? 0),
  );
};

/** One log-normal fitted to a stated mean and variance, as a CDF. */
const fittedBelow = (mean: number, variance: number): ((wait: number) => number) => {
  if (variance <= 0) return (wait) => (wait >= mean ? 1 : 0);

  const sigma = Math.sqrt(Math.log(1 + variance / (mean * mean)));
  const median = Math.log(mean) - (sigma * sigma) / 2;

  return (wait) => normalCdf((Math.log(wait) - median) / sigma);
};

/**
 * Twenty halvings, set by what sits underneath the search rather than by taste.
 *
 * The bracket is `attempts × timeout`, or four times the summed per-attempt
 * reach without one — seconds at the extreme — and twenty halvings resolve it
 * to a few microseconds, forty times inside the tenth of a millisecond latency
 * is read at. Past that the search resolves below the `normalCdf` the mixture
 * is a sum of, whose own error is 7.5 × 10⁻⁸.
 *
 * It was 32, and the twelve halvings above that floor were most of what a
 * retried design cost per round: each step is one `normalCdf` per attempt
 * count, twice per child per node per segment per round. The measurement, the
 * bound on what moved, and the two things it changes on purpose are in
 * `docs/scoping/scope-solver-performance.md`; `docs/MODEL.md` §3.4 has the
 * reasoning. A Newton step from a bracketed start is the next lever, not a
 * coarser search.
 */
const BISECTION_STEPS = 20;

/**
 * The total wait across every attempt this policy makes, as a function of the
 * level asked for.
 *
 * Fitted once and read at every track: the moments, the attempt law and the
 * mixture depend on the edge and its target, not on the quantile, and the walk
 * reads both tracks of every child. Only the bracket and the search depend on
 * the level, so only they are inside the function returned.
 *
 * Bisected rather than solved, because a mixture of log-normals has no
 * inverse in closed form. Deterministic and allocation-light: the bracket is
 * fixed, the step count is fixed, and there is no convergence test to make the
 * answer depend on where it started (invariant 1).
 */
export const fitRetriedWait = (call: {
  target: { p50Ms: number; p99Ms: number };
  networkMs: number;
  timeoutMs: number | undefined;
  failureRate: number;
  attempts: number;
  /**
   * The share of requests a budget lets follow the whole policy —
   * `retriedFraction`. `1` is no budget, and reproduces the old law exactly.
   */
  permitted: number;
  /** `fallback: "shed"`: the doomed final attempt fails fast instead of waiting. */
  hasShedFallback: boolean;
}): ((quantile: number) => number) => {
  const { target, networkMs, timeoutMs, failureRate, attempts } = call;
  const { mean, variance } = attemptMoments({ ...target, networkMs, timeoutMs });
  if (mean <= 0) return () => 0;

  const probabilities = attemptLaw({
    failureRate: clampRate(failureRate),
    attempts: Math.floor(attempts),
    permitted: call.permitted,
    hasShedFallback: call.hasShedFallback,
  });
  // Indexed BY count now, so slot 0 is a call that paid nothing — a fitted
  // pair of zeroes is the point mass `fittedBelow` already returns for a
  // spread of zero, so the sum below needs no arm for it.
  const conditionals = probabilities.map((probability, count) => ({
    probability,
    below: fittedBelow(count * mean, count * variance),
  }));

  const below = (wait: number): number =>
    conditionals.reduce((sum, each) => sum + each.probability * each.below(wait), 0);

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

    return [...Array(BISECTION_STEPS).keys()].reduce(
      (bracket) => {
        const middle = (bracket.low + bracket.high) / 2;
        return below(middle) < quantile
          ? { low: middle, high: bracket.high }
          : { low: bracket.low, high: middle };
      },
      { low: 0, high: ceiling },
    ).low;
  };
};

/**
 * Whether there is a distribution to build at all.
 *
 * Both arms are exact rather than cheap: one attempt IS the target's own
 * truncated quantile, and a failure rate of zero means the second attempt never
 * happens, so the total is the first one. `edgeWaitMs` returns that directly,
 * which is what keeps every design without a live retry bit-identical.
 *
 * Both tracks qualify. The p50 is not spared because it is "only the median" —
 * measured against simulation it was the worse of the two on several cases,
 * off by 15% where the p99 was off by 6%.
 */
export const isRetried = (attempts: number, failureRate: number): boolean =>
  Math.floor(attempts) > 1 && clampRate(failureRate) > 0;
