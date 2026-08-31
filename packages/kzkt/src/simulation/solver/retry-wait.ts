import { clampRate, normalCdf, toSigma } from "./lognormal";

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
 * How likely each attempt count is.
 *
 * `k` attempts happen when the first `k − 1` failed and the `k`th did not — and
 * the LAST one is the budget itself regardless of how it goes, which is why its
 * probability is `p^(B−1)` rather than `p^(B−1)(1−p)`. The two spellings differ
 * by exactly the mass that would otherwise go missing; these sum to one.
 */
const attemptCounts = (failureRate: number, attempts: number): number[] =>
  Array.from({ length: attempts }, (_, index) => {
    const count = index + 1;
    return count < attempts
      ? failureRate ** (count - 1) * (1 - failureRate)
      : failureRate ** (attempts - 1);
  });

/** One log-normal fitted to a stated mean and variance, as a CDF. */
const fittedBelow = (mean: number, variance: number): ((wait: number) => number) => {
  if (variance <= 0) return (wait) => (wait >= mean ? 1 : 0);

  const sigma = Math.sqrt(Math.log(1 + variance / (mean * mean)));
  const median = Math.log(mean) - (sigma * sigma) / 2;

  return (wait) => normalCdf((Math.log(wait) - median) / sigma);
};

/**
 * Chosen from the precision the answer is READ at, not from taste.
 *
 * The bracket spans at most `attempts × timeout`, a few thousand milliseconds
 * at the extreme. Latency is displayed and compared at a tenth of a
 * millisecond (`roundedLatencyMs`), so resolving to 10⁻⁶ ms is four orders
 * inside anything that can matter: `3000 / 2³² ≈ 7 × 10⁻⁷`.
 *
 * Measured either way, because the step count is the obvious thing to blame
 * for cost and it is not the cost: 40 steps solve `checkout.fan-out` at 8× in
 * 1.19 ms, 18 steps in 0.87 ms, against 0.49 ms with the estimator off
 * entirely. Most of the difference is building the mixture rather than
 * searching it, so buying precision back is nearly free and the step count is
 * set where the reading needs it.
 *
 * **The 2.4× on that one scenario is the honest cost of this file**, and it is
 * paid only by designs with a live retry — an edge with `attempts: 1`, or none
 * failing, never reaches here. If it ever bites, the fix is a Newton step from
 * a bracketed start rather than a coarser search: the mixture's derivative is
 * as available as its value.
 */
const BISECTION_STEPS = 32;

/**
 * The q-quantile of the total wait across every attempt this policy makes.
 *
 * Bisected rather than solved, because a mixture of log-normals has no
 * inverse in closed form. Deterministic and allocation-light: the bracket is
 * fixed, the step count is fixed, and there is no convergence test to make the
 * answer depend on where it started (invariant 1).
 */
export const retriedWaitMs = (call: {
  target: { p50Ms: number; p99Ms: number };
  networkMs: number;
  timeoutMs: number | undefined;
  failureRate: number;
  attempts: number;
  quantile: number;
}): number => {
  const { target, networkMs, timeoutMs, failureRate, attempts, quantile } = call;
  const { mean, variance } = attemptMoments({ ...target, networkMs, timeoutMs });
  if (mean <= 0) return 0;

  const probabilities = attemptCounts(clampRate(failureRate), Math.floor(attempts));
  const conditionals = probabilities.map((probability, index) => ({
    probability,
    below: fittedBelow((index + 1) * mean, (index + 1) * variance),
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
  const ceiling =
    timeoutMs === undefined
      ? probabilities.length * (networkMs + target.p99Ms) * 4
      : probabilities.length * timeoutMs;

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
