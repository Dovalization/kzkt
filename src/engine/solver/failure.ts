/**
 * The arithmetic of failing and trying again.
 *
 * Everything Phase 2 adds to the solver reduces to these four functions, so they
 * live apart from the propagation that calls them and are tested on their own.
 * A wrong number here is invisible in a graph and obvious in a table.
 *
 * All of it is closed-form. No sampling, no clock, no RNG — `solve()` is pure
 * (invariant 1), and a retry model that needed a random draw would take run
 * history, the solve cache and diff down with it.
 */

/**
 * Turning a p99 into the mean of an exponential distribution.
 *
 * The registry states an unloaded p99 and the solver inflates it by the M/M/1
 * queueing factor, so a p99 is what the timeout model is handed. But
 * `exp(−T/mean)` is the tail of an exponential and needs the mean, and feeding
 * it a p99 would overstate every timeout rate by a factor of four and a half.
 *
 * For an exponential, `p99 = mean × ln(100)`. Deriving the mean that way rather
 * than reading `serviceTimeMs.p50` keeps one distributional assumption in play
 * instead of two — the same assumption `S/(1−ρ)` already rests on. It is worth
 * being clear that this is an assumption and not a measurement: a service with
 * a heavier tail than exponential times out more than this predicts.
 */
const P99_OVER_MEAN = Math.log(100);

export const meanFromP99 = (p99Ms: number): number => (p99Ms > 0 ? p99Ms / P99_OVER_MEAN : 0);

/**
 * The fraction of calls that take longer than the caller is willing to wait.
 *
 * Exponential tail. Smooth by construction, which is the point: a step function
 * on "is p99 over the timeout" puts a cliff in the middle of the traffic slider,
 * and one rps either side of it would flip the whole system between healthy and
 * cascading. That reads as a bug even when the arithmetic is right.
 *
 * No timeout means the caller waits forever, which is a real and common
 * configuration rather than a missing value — so the answer is zero, not an
 * error. Invariant 6: every scene stays simulable.
 */
export function timeoutRate(meanLatencyMs: number, timeoutMs: number | undefined): number {
  if (timeoutMs === undefined || timeoutMs <= 0) return 0;
  if (meanLatencyMs <= 0) return 0;

  return Math.exp(-timeoutMs / meanLatencyMs);
}

/**
 * Independent ways of failing, combined.
 *
 * `1 − Π(1 − r)`: the chance that at least one of them happens. Independence is
 * the simplification — in practice a node that is shedding is usually also slow,
 * so its error rate and its timeout rate are correlated and this slightly
 * overstates the total. Named here rather than hidden, and the direction is the
 * safe one for a tool meant to find problems.
 */
export const combineFailures = (...rates: number[]): number =>
  1 - rates.reduce((surviving, rate) => surviving * (1 - clampRate(rate)), 1);

/**
 * Expected attempts per logical request, given a failure rate and an attempt
 * budget.
 *
 * The geometric series `(1 − p^N)/(1 − p)`: the first attempt always happens, a
 * second happens if the first failed, a third if both did. `attempts` counts the
 * first try, so `attempts: 1` is "no retries" and returns exactly 1.
 *
 * **This is bounded by `attempts`, and that matters more than it looks.** A
 * retry policy cannot amplify load without limit — at `p → 1` every attempt is
 * spent and the multiplier is exactly `N`. So retries on a single edge cannot
 * produce a runaway on their own; the interesting bad state is a settled one
 * with the multiplier pinned near `N`. Genuine non-convergence needs a cycle,
 * where each pass multiplies again.
 */
export function attemptMultiplier(failureRate: number, attempts: number): number {
  const budget = Math.floor(attempts);
  if (budget <= 1) return 1;

  const probability = clampRate(failureRate);
  if (probability <= 0) return 1;
  // The closed form divides by `1 − p`, which is catastrophic near p = 1 long
  // before it is zero. The limit there is the budget itself, so take it early
  // rather than dividing two numbers that are both approaching nothing.
  if (probability >= 1 - EPSILON) return budget;

  return (1 - probability ** budget) / (1 - probability);
}

/**
 * What still fails once every attempt has been spent.
 *
 * `p^N` — the caller retried, and it did not help. This is the number that
 * propagates upstream as the caller's own error rate, and it is what makes
 * cascading failure emergent rather than a feature: a node whose callee is
 * unavailable becomes unavailable itself, without anything in the engine
 * knowing what a cascade is.
 */
export function residualFailure(failureRate: number, attempts: number): number {
  const probability = clampRate(failureRate);
  const budget = Math.max(1, Math.floor(attempts));

  return probability ** budget;
}

/** Rates are probabilities. Anything outside [0, 1] is a bug upstream, not a signal. */
const EPSILON = 1e-9;

const clampRate = (rate: number): number =>
  Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 0;
