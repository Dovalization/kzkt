/**
 * The arithmetic of failing and trying again.
 *
 * Everything Phase 2 added to the solver reduces to `combineFailures`,
 * `attemptMultiplier` and `residualFailure`, so they live apart from the
 * propagation that calls them and are tested on their own. A wrong number
 * here is invisible in a graph and obvious in a table.
 *
 * The timeout model used to live here too — an exponential tail, the fourth
 * function — and moved to `quantiles.ts` when the walk started carrying both
 * stated quantiles: `exceedance` fits the pair each path actually has, and
 * keeps this file's exponential as its fallback when there is no p50 to fit.
 *
 * All of it is closed-form. No sampling, no clock, no RNG — `solve()` is pure
 * (invariant 1), and a retry model that needed a random draw would take run
 * history, the solve cache and diff down with it. And all of it is generic —
 * a probability and an attempt count, never an `Edge` — which is what keeps
 * this file pure arithmetic rather than a second home for edge logic.
 * `attenuateResidual`, Phase 5's addition, reads `Edge["fallback"]` and lives
 * in `edge-call.ts` for exactly that reason, beside the rest of what one edge
 * does to a call rather than beside the probability math it calls into.
 */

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

/**
 * Fan-out does not multiply latency — parallel calls, not serial ones — but
 * it does multiply failure: a request needing `fanout` responses fails if
 * ANY one of them fails entirely, so the caller's exposure is `1 − (1 −
 * residual)^fanout`, not the single-call residual alone. At `fanout: 1` this
 * is the identity, so a design with no fan-out is unaffected.
 */
export const fanoutAmplifiedFailure = (residual: number, fanout: number): number =>
  1 - (1 - residual) ** fanout;

/** Rates are probabilities. Anything outside [0, 1] is a bug upstream, not a signal. */
const EPSILON = 1e-9;

const clampRate = (rate: number): number =>
  Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 0;
