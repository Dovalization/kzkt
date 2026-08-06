import { forClass } from "./by-class";
import { attemptMultiplier, combineFailures, residualFailure } from "./failure";
import { exceedance } from "./quantiles";

import type { Edge, RetryPolicy } from "@/design/design";

/**
 * What one edge, for one class, does to a single call — the arithmetic
 * `walkNode` in `resolve.ts` applies at every child, kept apart from the
 * recursive walk itself for the same reason `capacity.ts` is: this is the
 * file someone opens to argue with the model, and it should be arguable on
 * its own, with its own tests, rather than mixed into the traversal that
 * calls it.
 */

export const edgeAttempts = (edge: Edge, classId: string): number =>
  forClass<RetryPolicy>(edge.retry, classId)?.attempts ?? 1;

/** The two walked quantiles of a target's total latency, as one argument. */
export interface LatencyPair {
  p50Ms: number;
  p99Ms: number;
}

/**
 * The fraction of calls on this edge, for this class, that time out — derived
 * from the TARGET's total latency (its own work plus whatever is behind it),
 * because that is what the caller is actually waiting on.
 *
 * Both walked quantiles, not just the p99: `exceedance` fits the pair, so a
 * timeout's firing rate respects the tail the path actually has. One
 * assumption for every component was the alternative, and the registry's own
 * pairs — 45/12, 18/3, 4/1 — are three different tail shapes. A path with no
 * p50 keeps the exponential the old model assumed, and both agree at the one
 * calibration point that matters: a timeout at the p99 fires 1% of the time.
 */
export const edgeTimeoutRate = (edge: Edge, classId: string, target: LatencyPair): number => {
  const timeoutMs = forClass<number>(edge.timeoutMs, classId);
  // No timeout means the caller waits forever — a real and common
  // configuration, not a missing value (invariant 6).
  if (timeoutMs === undefined || timeoutMs <= 0) return 0;

  return exceedance(target.p50Ms, target.p99Ms, timeoutMs);
};

/** At least one of "this edge timed out" or "the target had already failed". */
export const edgeFailureRate = (
  edge: Edge,
  classId: string,
  target: LatencyPair,
  targetFailureRate: number,
): number => combineFailures(edgeTimeoutRate(edge, classId, target), targetFailureRate);

/**
 * What a retried call actually costs its caller, in wait time.
 *
 * A request that times out at T has spent T, not the callee's full latency —
 * `min(targetLatencyMs, timeoutMs)` is exact rather than an approximation on
 * the p99 track, because truncating a distribution at T caps every quantile
 * at T.
 *
 * The number of attempts is EXPECTED, not the budget. A retry only happens if
 * the previous attempt failed, so the expected count is the same geometric
 * series `attemptMultiplier` already computes for load — and it has to be the
 * same one, or a design's latency and its throughput would disagree about how
 * many times a call was made.
 *
 * Charging the budget unconditionally, which this did, meant `attempts: 3` on
 * a perfectly healthy edge tripled the callee's latency in its caller's budget.
 * That is not conservatism: it made the tool penalise the practice it exists to
 * teach, since a bounded retry policy is the fix for a storm and this reported
 * it as a threefold latency regression.
 *
 * Still first-order, and still not a p99: the p99 of a retried call is a
 * convolution of quantiles, and this has one quantile and no distribution. With
 * no retry the multiplier is exactly 1 and this collapses to `targetLatencyMs`,
 * term for term.
 *
 * `fallback: "shed"` subtracts the doomed final attempt (`residualFailure`):
 * it fails fast rather than paying `perAttemptWaitMs` for nothing. Only the
 * wait moves here — the outcome is `attenuateResidual`'s to say.
 */
export const edgeWaitMs = (
  edge: Edge,
  classId: string,
  targetLatencyMs: number,
  failureRate: number,
): number => {
  const timeoutMs = forClass<number>(edge.timeoutMs, classId);
  const perAttemptWaitMs =
    timeoutMs !== undefined ? Math.min(targetLatencyMs, timeoutMs) : targetLatencyMs;
  const attempts = edgeAttempts(edge, classId);
  const shed = edge.fallback === "shed" ? residualFailure(failureRate, attempts) : 0;

  return (attemptMultiplier(failureRate, attempts) - shed) * perAttemptWaitMs;
};

/**
 * What of `residualFailure` a fallback keeps back from the caller.
 *
 * `stale_cache` and `default_value` both remove it entirely, and the same
 * amount: from the caller's side a fallback response IS a response, so what
 * is not modelled is not whether it fires but whether it is any good —
 * staleness for one, correctness for the other. `model-limits.ts` is where
 * that distinction actually gets said; the two are one number here because
 * numerically they are the same claim.
 *
 * `shed` and no fallback at all leave this untouched. `shed`'s effect is on
 * the WAIT, not the outcome — `edgeWaitMs` above — because "the error becomes
 * a fast rejection" is still an error.
 */
export function attenuateResidual(residual: number, fallback: Edge["fallback"]): number {
  return fallback === "stale_cache" || fallback === "default_value" ? 0 : residual;
}
