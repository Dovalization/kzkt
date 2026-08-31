import { declaredValues, forSegment, forSegmentOr, ratesAt } from "./by-segment";

import type { DesignIndex } from "./design-index";
import type { Flow } from "./graph";
import type { ResolvedCapacity } from "./node";
import type { Edge, RetryPolicy } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { EdgeState } from "kzkt/simulation/output";

/**
 * Everything about crossing one edge, for one segment, once.
 *
 * Four questions, answered in this order: how much of a source's load
 * actually goes down this edge (`edgeReach`/`edgeContribution`, absorbing a
 * cache's hit rate); what happens to ONE call that takes it — does it time
 * out, does it fail, how long does the caller wait, what a fallback
 * attenuates; how that shapes into the public `EdgeState`; and what none of
 * this claims to model (`toModelLimits`).
 *
 * All of it closed-form — no sampling, no clock, no RNG, because `solve()`
 * is pure (invariant 1) and a retry model that needed a random draw would
 * take run history, the solve cache and diff down with it.
 */

/**
 * Whether this edge is eligible to set the caller's wait — `sync`, or
 * `async` with `awaited` set. The single predicate
 * `DesignIndex.waitEligibleEdges` builds from, and the one
 * `criticalEdges`/`toEdgeState` below reconstruct against, so all three
 * can never drift out of agreement about which edges are on a caller's
 * budget.
 */
export const isWaitEligible = (edge: Edge): boolean =>
  edge.mode === "sync" || edge.awaited === true;

// ── Failing and trying again ─────────────────────────────────────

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
 * What share of requests a retry budget actually lets retry.
 *
 * **`RetryPolicy.budget` was declared at Phase 0 and read by nothing until
 * now**, while `solve.retry-storm`'s own `explain` told the reader that "the
 * thing that actually bounds it is a retry budget" — so the tool named the
 * repair, the schema carried the field, the file format preserved it, and
 * setting it moved no number. `docs/scoping/scope-solver-opportunities.md`.
 *
 * The field's own words are "a fraction of base load", which is the practice
 * rather than a simplification of it: a client tracks retries against base
 * requests and, once the ratio passes the budget, STOPS RETRYING. So the
 * population splits in two — some requests follow the whole policy, the rest
 * get one attempt — and this is the size of the first group.
 *
 * `1 + f(m − 1) = 1 + budget` solved for `f`, where `m` is the unbudgeted
 * multiplier. Three properties worth stating because each one is a decision:
 *
 * - **Absent means today, exactly.** No budget returns `1`, and every
 *   expression downstream collapses to the term it already was. So does a
 *   budget the failure rate never reaches: retries below the ratio are not
 *   refused, which is what a budget IS.
 * - **`budget: 0` is a policy that never retries**, not a missing value —
 *   the multiplier is exactly 1 and the residual is exactly `p`. Absence
 *   would be the wrong spelling for that, and `??` never sees a `0`.
 * - **It bounds resilience as well as load**, which is the half a cap on the
 *   multiplier alone would miss. A request refused its retry fails at `p`
 *   rather than `p^N`, so the budget cannot buy three attempts' worth of
 *   success while paying for one and a half attempts' worth of traffic.
 *
 * **Per edge, because that is what the schema can say.** The practice is
 * fleet-wide per client — one budget across every caller of a dependency —
 * and `RetryPolicy` hangs off one edge for one segment. The two agree
 * wherever a target has a single caller and diverge where it has several;
 * naming it here rather than in a milestone doc because the divergence is
 * invisible from a call site.
 */
const retriedFraction = (unbudgetedMultiplier: number, budget: number | undefined): number => {
  if (budget === undefined || !Number.isFinite(budget)) return 1;

  const retries = unbudgetedMultiplier - 1;
  if (retries <= 0) return 1;

  return Math.min(1, Math.max(0, budget) / retries);
};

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
 *
 * `retryBudget` caps it lower still, and is the whole of what honouring
 * `RetryPolicy.budget` costs on the load side — see `retriedFraction`.
 */
export function attemptMultiplier(
  failureRate: number,
  attempts: number,
  retryBudget?: number,
): number {
  const unbudgeted = unbudgetedMultiplier(clampRate(failureRate), Math.floor(attempts));
  const permitted = retriedFraction(unbudgeted, retryBudget);

  // A mixture of two populations, and at `permitted === 1` it is the geometric
  // series itself, term for term — which is what keeps every design that
  // declares no budget bit-identical.
  return 1 + permitted * (unbudgeted - 1);
}

/** The geometric series alone, before a budget has an opinion about it. */
function unbudgetedMultiplier(probability: number, attemptBudget: number): number {
  if (attemptBudget <= 1) return 1;
  if (probability <= 0) return 1;
  // The closed form divides by `1 − p`, which is catastrophic near p = 1 long
  // before it is zero. The limit there is the budget itself, so take it early
  // rather than dividing two numbers that are both approaching nothing.
  if (probability >= 1 - EPSILON) return attemptBudget;

  return (1 - probability ** attemptBudget) / (1 - probability);
}

/**
 * What still fails once every attempt has been spent.
 *
 * `p^N` — the caller retried, and it did not help. This is the number that
 * propagates upstream as the caller's own error rate, and it is what makes
 * cascading failure emergent rather than a feature: a node whose downstream service is
 * unavailable becomes unavailable itself, without anything in the engine
 * knowing what a cascade is.
 *
 * Under a `retryBudget` it is a mixture of `p^N` and `p`, because a budget
 * takes retries away from some requests and those fail the way an unretried
 * call does. That is the direction that makes a budget a real trade rather
 * than free money: it buys back load by spending availability.
 */
export function residualFailure(
  failureRate: number,
  attempts: number,
  retryBudget?: number,
): number {
  const probability = clampRate(failureRate);
  const attemptBudget = Math.max(1, Math.floor(attempts));
  const spent = probability ** attemptBudget;

  const permitted = retriedFraction(
    unbudgetedMultiplier(probability, Math.floor(attempts)),
    retryBudget,
  );

  // The same two populations `attemptMultiplier` weighs, failing at their own
  // rates: a request that was allowed its retries fails at `p^N`, one that was
  // refused them fails at `p`. Reading the fraction from the SAME function is
  // what stops load and failure disagreeing about how many calls were made —
  // the property `edgeWaitMs` already argues for on the latency side.
  return permitted * spent + (1 - permitted) * probability;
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

/**
 * What of `residualFailure` a fallback keeps back from the caller.
 *
 * `stale_cache` and `default_value` both remove it entirely, and the same
 * amount: from the caller's side a fallback response IS a response, so what
 * is not modelled is not whether it fires but whether it is any good —
 * staleness for one, correctness for the other (`toModelLimits`, below, is
 * where that distinction actually gets said). `shed` and no fallback at all
 * leave this untouched — `shed`'s effect is on the WAIT (`edgeWaitMs`,
 * below), because "the error becomes a fast rejection" is still an error.
 */
export function attenuateResidual(residual: number, fallback: Edge["fallback"]): number {
  return fallback === "stale_cache" || fallback === "default_value" ? 0 : residual;
}

/** `0` when no breaker is declared or no fraction was asserted on it. */
export const breakerOpenFraction = (edge: Edge): number => edge.circuitBreaker?.openFraction ?? 0;

/** Rates are probabilities. Anything outside [0, 1] is a bug upstream, not a signal. */
const EPSILON = 1e-9;

const clampRate = (rate: number): number =>
  Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 0;

// ── One latency distribution, fitted to the two quantiles the walk has ────

/**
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

/**
 * Standard normal CDF, Zelen & Severo (Abramowitz & Stegun 26.2.17).
 *
 * |error| < 7.5e-8 — far below anything a latency model can claim. Chosen over
 * an `erf` dependency because the engine is dependency-free by design.
 */
export function normalCdf(z: number): number {
  if (z < 0) return 1 - normalCdf(-z);

  const t = 1 / (1 + 0.2316419 * z);
  const density = Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);
  const polynomial =
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));

  return 1 - density * polynomial;
}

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
 * One source of truth for the z-scores everything here keys on, derived from
 * the same approximation the variable-level quantiles use — two spellings of
 * z₉₉ that differ in the fifth digit would put a permanent, meaningless bias
 * between `interpolateP95` and `maxOfN`.
 */
const Z95 = normalQuantile(0.95);
const Z99 = normalQuantile(0.99);

/** `p99 = mean × ln(100)` for an exponential — the fallback tail's calibration. */
const P99_OVER_MEAN_EXPONENTIAL = Math.log(100);

const isWellFormedPair = (p50: number, p99: number): boolean => p50 > 0 && p99 > p50;

const toSigma = (p50: number, p99: number): number => Math.log(p99 / p50) / Z99;

/**
 * A third quantile, from the two the walk actually produced.
 *
 * Nothing in the registry states a p95, so it is interpolated rather than
 * carried: `p95 = p50 · (p99/p50)^(z₉₅/z₉₉)`, which is `m·exp(z₉₅σ)` spelled
 * without the intermediate. Degenerate inputs fall back to the p99, which is
 * what a zero-width distribution means.
 */
export const interpolateP95 = (p50: number, p99: number): number =>
  isWellFormedPair(p50, p99) ? p50 * (p99 / p50) ** (Z95 / Z99) : p99;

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
 * Smooth everywhere, deliberately: a degenerate `p50 = p99` pair routes to the
 * exponential fallback rather than to the point mass, because a point mass
 * answers with a step at T — and a step in the middle of the traffic slider is
 * the cliff `timeoutRate` has always refused to have.
 */
export function exceedance(p50: number, p99: number, thresholdMs: number): number {
  if (p99 <= 0) return 0;
  if (thresholdMs <= 0) return 1;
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
export function maxOfN(p50: number, p99: number, q: number, n: number): number {
  const single = q <= 0.5 ? p50 : p99;
  if (n <= 1 || single <= 0) return single;
  if (p99 <= p50) return single;

  if (p50 <= 0) return single * (Math.log(1 - q ** (1 / n)) / Math.log(1 - q));

  return p50 * Math.exp(toSigma(p50, p99) * normalQuantile(q ** (1 / n)));
}

// ── What fraction of a source's load takes this edge ──────────────

/**
 * What a node passes downstream.
 *
 * A cache is the one archetype that absorbs rather than forwards: only the
 * misses reach whatever is behind it, and that single line is the difference
 * between a cache looking like a decoration and looking like the reason the
 * database survives.
 *
 * It absorbs READS. `cache.yaml` has said so since it was written — _"Does NOT
 * help writes — every write still reaches the datastore behind it"_ — and this
 * function ignored it, because `hitRate` is one number and a segment was an
 * opaque id. A cache that absorbed 85% of a write segment would have put the
 * model in direct contradiction with the registry copy the finding quotes.
 *
 * `isWriteSegment` is required rather than defaulted, so adding a call site is a
 * decision the compiler makes you state.
 */
export const forwardedFraction = (
  component: ComponentDefinition | undefined,
  resolved: ResolvedCapacity | undefined,
  isWriteSegment: boolean,
): number =>
  component?.archetype === "cache" && !isWriteSegment ? 1 - (resolved?.hitRate ?? 0) : 1;

/**
 * What fraction of a source's requests for one segment actually go down an edge.
 *
 * The forwarded fraction — a cache sends only its misses — times the edge's
 * `share`, and zero outright when `carries` excludes the segment. Deliberately
 * NOT multiplied by `fanout`: reach is the probability a request takes this
 * path, and a request that fans out to 150 calls still took the path once.
 *
 * Extracted verbatim from the walk's own `reachOf`, which is the only reason
 * the arithmetic is written in this order. Two readers now — the latency walk,
 * which uses it to decide whether a child can hold a quantile, and
 * `edgeStates`, which uses it to decide which sibling sets the caller's wait.
 * They have to agree or the number an edge reports and the number its caller
 * reports would come from different sets of children.
 *
 * `edgeContribution` below does the same multiplication inline rather than
 * calling this. That is on purpose: floating-point multiplication is not
 * associative, so factoring it out would regroup `served × forwarded × fanout ×
 * share` and could move a settled number in its last bits. This function is
 * additive; it does not get to reorder anything that already ships.
 */
export function edgeReach(
  edge: Edge,
  segmentId: string,
  sourceComponent: ComponentDefinition | undefined,
  sourceResolved: ResolvedCapacity | undefined,
  isWriteSegment: boolean,
): number {
  if (edge.carries && !edge.carries.includes(segmentId)) return 0;

  return (
    forwardedFraction(sourceComponent, sourceResolved, isWriteSegment) *
    forSegmentOr<number>(edge.share, segmentId, 1)
  );
}

/**
 * One edge's contribution to its target's offered load, for one segment —
 * forwarded fraction × fan-out × share, `0` when `carries` excludes the
 * segment. The single site the propagation round and the readings
 * (`contributorsTo`, `edgeStates`) all go through, so a cache's hit rate is
 * applied exactly once rather than risking three copies of the formula
 * drifting apart. Before this extraction, `contributorsTo` and `edgeStates`
 * omitted the forwarded fraction entirely — an edge leaving a cache with
 * `hitRate: 0.9` reported ten times the load that actually flowed.
 *
 * A declared `circuitBreaker.openFraction` removes that share before it ever
 * reaches the target: the downstream service is offered `(1 − f)` of what this edge would
 * otherwise have sent it, `f` being asserted, not derived (invariant 1).
 */
export function edgeContribution(
  edge: Edge,
  segmentId: string,
  servedFromSource: number,
  sourceComponent: ComponentDefinition | undefined,
  sourceResolved: ResolvedCapacity | undefined,
  isWriteSegment: boolean,
): number {
  if (edge.carries && !edge.carries.includes(segmentId)) return 0;

  const forwarded = forwardedFraction(sourceComponent, sourceResolved, isWriteSegment);
  const fanout = forSegmentOr<number>(edge.fanout, segmentId, 1);
  const share = forSegmentOr<number>(edge.share, segmentId, 1);

  return servedFromSource * forwarded * fanout * share * (1 - breakerOpenFraction(edge));
}

// ── What one call across this edge costs ───────────────────────────

export const edgeAttempts = (edge: Edge, segmentId: string): number =>
  forSegment<RetryPolicy>(edge.retry, segmentId)?.attempts ?? 1;

/**
 * The retry budget declared for this segment, or nothing.
 *
 * A sibling of `edgeAttempts` rather than folded into it, because the two
 * answer different questions and one of them has a meaningful `0` — see
 * `retriedFraction`. Both read through `forSegment`, so a budget can be
 * per-segment exactly as the attempt count already is: a design may cap
 * retries on analytics traffic and leave checkout alone.
 */
export const edgeRetryBudget = (edge: Edge, segmentId: string): number | undefined =>
  forSegment<RetryPolicy>(edge.retry, segmentId)?.budget;

/** The two walked quantiles of a target's total latency, as one argument. */
export interface LatencyPair {
  p50Ms: number;
  p99Ms: number;
}

/**
 * The fraction of calls on this edge, for this segment, that time out — derived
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
export const edgeTimeoutRate = (edge: Edge, segmentId: string, target: LatencyPair): number => {
  const timeoutMs = forSegment<number>(edge.timeoutMs, segmentId);
  // No timeout means the caller waits forever — a real and common
  // configuration, not a missing value (invariant 6).
  if (timeoutMs === undefined || timeoutMs <= 0) return 0;

  return exceedance(target.p50Ms, target.p99Ms, timeoutMs);
};

/** At least one of "this edge timed out" or "the target had already failed". */
export const edgeFailureRate = (
  edge: Edge,
  segmentId: string,
  target: LatencyPair,
  targetFailureRate: number,
): number => combineFailures(edgeTimeoutRate(edge, segmentId, target), targetFailureRate);

/**
 * What a retried call actually costs its caller, in wait time.
 *
 * A request that times out at T has spent T, not the downstream service's full latency —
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
 * a perfectly healthy edge tripled the downstream service's latency in its caller's budget.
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
 *
 * A declared `circuitBreaker.openFraction` discounts the whole result by
 * `(1 − f)` at the end, never inside the retry arithmetic above: `f` of calls
 * never attempt the downstream service at all, so they cost nothing rather than one
 * attempt's worth of nothing. The two populations average to `(1−f) ×`
 * the wait a call that actually goes through pays — which is exactly why the
 * caller's latency falls when a breaker is asserted open.
 */
export const edgeWaitMs = (
  edge: Edge,
  segmentId: string,
  targetLatencyMs: number,
  failureRate: number,
): number => {
  const timeoutMs = forSegment<number>(edge.timeoutMs, segmentId);
  const perAttemptWaitMs =
    timeoutMs !== undefined ? Math.min(targetLatencyMs, timeoutMs) : targetLatencyMs;
  const attempts = edgeAttempts(edge, segmentId);
  const retryBudget = edgeRetryBudget(edge, segmentId);
  const shed = edge.fallback === "shed" ? residualFailure(failureRate, attempts, retryBudget) : 0;
  const attemptedWaitMs =
    (attemptMultiplier(failureRate, attempts, retryBudget) - shed) * perAttemptWaitMs;

  return attemptedWaitMs * (1 - breakerOpenFraction(edge));
};

// ── Shaping the public EdgeState ────────────────────────────────────

/** Both quantile tracks the walk reads. Named so a caller cannot swap them. */
const TRACKS = { p50: 0.5, p99: 0.99 } as const;
type Track = keyof typeof TRACKS;

/** What one segment costs one edge: what it asked for, what it actually sent. */
interface EdgeSegmentLoad {
  segmentId: string;
  baseRps: number;
  /** `baseRps` inflated by the retries this segment's failure rate provokes. */
  attemptedRps: number;
  timeoutRate: number;
  /**
   * What the caller waits on this edge for this segment, per track.
   *
   * Reconstructed here rather than plumbed out of the recursive walk, and the
   * ingredients are the ones this function already had: the target's two walked
   * quantiles and its failure rate, both read off `flow`, through the same
   * `maxOfN` → `edgeWaitMs` the walk itself applies. `timeoutRate` and
   * `attemptedRps` above were already trusting that same equivalence, so this
   * adds a reader to a reconstruction rather than a second model. The test
   * asserts it against the walk's own `downstreamMs`.
   */
  waitMs: Record<Track, number>;
  /** Fraction of the source's requests that make this call. Decides the filter. */
  reach: number;
}

const edgeSegmentLoads = (edge: Edge, designIndex: DesignIndex, flow: Flow): EdgeSegmentLoad[] => {
  const sourceEntry = designIndex.nodes.get(edge.from.node);

  return [...ratesAt(flow.served, edge.from.node)]
    .filter(([segmentId]) => !edge.carries || edge.carries.includes(segmentId))
    .map(([segmentId, servedFromSource]) => {
      const baseRps = edgeContribution(
        edge,
        segmentId,
        servedFromSource,
        sourceEntry?.component,
        sourceEntry?.resolved,
        designIndex.writeSegmentIds.has(segmentId),
      );
      // The caller waits on the TARGET's total latency and inherits its failure
      // rate, so both come from the far end of the edge.
      const target = {
        p50Ms: ratesAt(flow.latencyP50ByNodeSegment, edge.to.node).get(segmentId) ?? 0,
        p99Ms: ratesAt(flow.latencyByNodeSegment, edge.to.node).get(segmentId) ?? 0,
      };
      const targetFailure = ratesAt(flow.failureByNodeSegment, edge.to.node).get(segmentId) ?? 0;
      const failure = edgeFailureRate(edge, segmentId, target, targetFailure);

      // A fanned-out edge waits for the slowest of its N parallel calls, so the
      // target's pair is requantiled at q^(1/N) before the timeout truncates
      // it. Same two lines as `waitOn`, in the same order, calling the same
      // functions — that is what makes the reconstruction exact rather than
      // approximate.
      const fanout = forSegmentOr<number>(edge.fanout, segmentId, 1);
      const waitAt = (q: number) =>
        edgeWaitMs(edge, segmentId, maxOfN(target.p50Ms, target.p99Ms, q, fanout), failure);

      return {
        segmentId,
        baseRps,
        attemptedRps:
          baseRps *
          attemptMultiplier(
            failure,
            edgeAttempts(edge, segmentId),
            edgeRetryBudget(edge, segmentId),
          ),
        timeoutRate: edgeTimeoutRate(edge, segmentId, target),
        waitMs: { p50: waitAt(TRACKS.p50), p99: waitAt(TRACKS.p99) },
        reach: edgeReach(
          edge,
          segmentId,
          sourceEntry?.component,
          sourceEntry?.resolved,
          designIndex.writeSegmentIds.has(segmentId),
        ),
      };
    });
};

/**
 * The segment whose wait is the edge's headline, at one track.
 *
 * The worst segment, exactly as `NodeState.latencyMs` takes the worst
 * segment's walk and `latencyBreakdownMs` takes that same segment's split.
 * The number and the critical-path flag are then read off ONE segment and
 * cannot contradict each other — an edge saying "40 ms, and not what your
 * caller waits on" is a coherent sentence about one segment, where mixing the
 * two would be a sentence about none.
 *
 * The cost used to be stated and unpayable: an edge that sets the critical
 * path for a quiet segment, while a louder segment waits longer on it and
 * loses to a sibling, reports `false` — and there was nowhere to read the
 * other answer. `bySegment` carries `waitMs` and `setsCallerWait` per segment
 * now, so the headline is a collapse rather than the only figure. One number
 * is still what a BOARD has room for; a panel has room for the rest.
 */
const worstWaitAt = (
  loads: readonly EdgeSegmentLoad[],
  track: Track,
): EdgeSegmentLoad | undefined =>
  loads.reduce<EdgeSegmentLoad | undefined>(
    (worst, load) => (worst && worst.waitMs[track] >= load.waitMs[track] ? worst : load),
    undefined,
  );

/**
 * Weighted by attempted rps rather than base: a segment being retried more
 * (because it is failing more) should dominate the edge's headline number more
 * than one contributing equal base traffic but succeeding cleanly. With no
 * `timeoutMs` anywhere every per-segment rate is `0`, so this collapses to zero.
 */
const attemptWeightedTimeoutRate = (
  loads: readonly EdgeSegmentLoad[],
  attemptedRps: number,
): number =>
  attemptedRps > 0
    ? loads.reduce((sum, load) => sum + load.timeoutRate * load.attemptedRps, 0) / attemptedRps
    : 0;

/** `(edge, segment, track)`, the grain the argmax is decided at. */
const criticalKey = (edgeId: string, segmentId: string, track: Track): string =>
  `${edgeId} ${segmentId} ${track}`;

/**
 * Which edges set their caller's downstream wait — the argmax `waitOn` throws away.
 *
 * Mirrors the walk line for line: only WAIT-ELIGIBLE children are candidates
 * (`sync`, or `async` with `awaited`), a child counts at track `q` only when its reach
 * clears `1 − q`, and the answer is a `Math.max` seeded at zero. The seed is
 * why a winning wait of zero marks nothing: `Math.max(0)` is what the walk
 * returns for a node with no children at all, so a chain that waits for
 * nothing has no critical path to name.
 *
 * Grouped by `edge.from.node`, which is exactly the set the walk compares,
 * because `waitEligibleEdges` is keyed the same way. An edge has one caller, so
 * there is no aggregation to get wrong.
 */
const criticalEdges = (
  edges: readonly Edge[],
  loadsByEdge: ReadonlyMap<string, readonly EdgeSegmentLoad[]>,
): ReadonlySet<string> => {
  const marked = new Set<string>();

  const bySource = edges
    .filter(isWaitEligible)
    .reduce<Map<string, Edge[]>>(
      (groups, edge) => groups.set(edge.from.node, [...(groups.get(edge.from.node) ?? []), edge]),
      new Map(),
    );

  bySource.forEach((siblings) => {
    const segmentIds = new Set(
      siblings.flatMap((edge) => (loadsByEdge.get(edge.id) ?? []).map((load) => load.segmentId)),
    );

    segmentIds.forEach((segmentId) => {
      (Object.keys(TRACKS) as Track[]).forEach((track) => {
        const candidates = siblings.flatMap((edge) => {
          const load = (loadsByEdge.get(edge.id) ?? []).find(
            (each) => each.segmentId === segmentId,
          );
          // `reach > 1 − q`: the q-quantile of a mixture cannot live on a path
          // fewer than 1 − q of requests take.
          return load && load.reach > 1 - TRACKS[track] ? [{ edge, load }] : [];
        });

        const worst = Math.max(0, ...candidates.map(({ load }) => load.waitMs[track]));
        if (worst <= 0) return;

        candidates
          .filter(({ load }) => load.waitMs[track] === worst)
          .forEach(({ edge }) => marked.add(criticalKey(edge.id, segmentId, track)));
      });
    });
  });

  return marked;
};

const toEdgeState = (
  edge: Edge,
  loads: readonly EdgeSegmentLoad[],
  critical: ReadonlySet<string>,
): EdgeState => {
  const baseRps = loads.reduce((sum, load) => sum + load.baseRps, 0);
  const attemptedRps = loads.reduce((sum, load) => sum + load.attemptedRps, 0);

  // An unawaited async edge is outside the caller's budget, and an edge
  // nothing reaches has no wait to report. Both are ABSENT rather than zero —
  // see `EdgeState`.
  const worstP50 = isWaitEligible(edge) ? worstWaitAt(loads, "p50") : undefined;
  const worstP99 = isWaitEligible(edge) ? worstWaitAt(loads, "p99") : undefined;

  const wait =
    worstP50 && worstP99
      ? {
          callerWaitMs: { p50: worstP50.waitMs.p50, p99: worstP99.waitMs.p99 },
          setsCallerWait: {
            p50: critical.has(criticalKey(edge.id, worstP50.segmentId, "p50")),
            p99: critical.has(criticalKey(edge.id, worstP99.segmentId, "p99")),
          },
        }
      : {};

  return {
    attemptedRps,
    baseRps,
    bySegment: Object.fromEntries(
      loads.map((load) => [
        load.segmentId,
        {
          attemptedRps: load.attemptedRps,
          baseRps: load.baseRps,
          // Already computed above and collapsed into the headline by
          // `attemptWeightedTimeoutRate`. Published rather than recomputed, so
          // the per-segment figure and the total cannot disagree about one segment.
          timeoutRate: load.timeoutRate,
          // The same two, on the same terms the headline takes them: absent on
          // an unawaited async edge, because a caller outside the budget waits
          // no amount rather than zero. `worstWaitAt` keeps ONE segment for the
          // headline and this is what it discards — the wait every other
          // segment pays, and which of them this edge is actually critical for.
          ...(isWaitEligible(edge)
            ? {
                waitMs: load.waitMs,
                setsCallerWait: {
                  p50: critical.has(criticalKey(edge.id, load.segmentId, "p50")),
                  p99: critical.has(criticalKey(edge.id, load.segmentId, "p99")),
                },
              }
            : {}),
        },
      ]),
    ),
    amplification: baseRps > 0 ? attemptedRps / baseRps : 1,
    timeoutRate: attemptWeightedTimeoutRate(loads, attemptedRps),
    ...wait,
  };
};

export const edgeStates = (
  edges: Edge[],
  designIndex: DesignIndex,
  flow: Flow,
): Record<string, EdgeState> => {
  // One pass for the loads, because the argmax is a comparison BETWEEN edges
  // and cannot be made while building one of them.
  const loadsByEdge = new Map(
    edges.map((edge) => [edge.id, edgeSegmentLoads(edge, designIndex, flow)] as const),
  );
  const critical = criticalEdges(edges, loadsByEdge);

  return Object.fromEntries(
    edges.map((edge) => [edge.id, toEdgeState(edge, loadsByEdge.get(edge.id) ?? [], critical)]),
  );
};

// ── What none of this claims to model ───────────────────────────────

/**
 * What the solver does not model about a given edge.
 *
 * These were findings once, ranked alongside real problems. They should not
 * have been: they fire on every design that has an async edge, forever, and no
 * edit clears them — a permanent entry in an advisory list is the nagging
 * `docs/DESIGN.md` rules out, and it inflates the one count the collapsed
 * surface shows. "3 findings" reads as three things wrong with your design, and
 * *we do not model backoff* is not one of them.
 *
 * Disclosing them is still required — CLAUDE.md is blunt that overclaiming
 * loses an engineering team permanently. So they moved rather than went: the
 * inspector prints them on the edge they are about, which is also where someone
 * would act on one.
 */
export interface ModelLimit {
  id: string;
  caption: string;
}

const MODELLED_BACKOFF: RetryPolicy["backoff"][] = ["none", undefined];

const declaresUnmodelledBackoff = (edge: Edge): boolean =>
  declaredValues<RetryPolicy>(edge.retry).some(
    (policy) => !MODELLED_BACKOFF.includes(policy.backoff) || policy.jitter === true,
  );

export const toModelLimits = (edge: Edge): ModelLimit[] => [
  ...(edge.circuitBreaker
    ? [
        {
          id: "circuit-breaker",
          caption:
            edge.circuitBreaker.openFraction !== undefined
              ? "A circuit breaker is declared here with an asserted open fraction — that share of calls is modelled as failing fast and shedding load off the downstream service. What stays unmodelled is the tripping itself, the half-open probes, and how it recovers: `openMs` is a duration, and this solver has no clock to run it against."
              : "A circuit breaker is declared here and none of it is modelled — not the tripping, not the fast failures while open, not the half-open probes. `openMs` is a duration, and this solver has no clock to run it against.",
        },
      ]
    : []),
  ...(edge.fallback === "stale_cache"
    ? [
        {
          id: "fallback-stale-cache",
          caption:
            "A stale-cache fallback is declared here. What this edge would have surfaced as a failure becomes a success instead — staleness is not modelled, so how old that data is stays unanswered.",
        },
      ]
    : []),
  ...(edge.fallback === "default_value"
    ? [
        {
          id: "fallback-default-value",
          caption:
            "A default-value fallback is declared here. What this edge would have surfaced as a failure becomes a success instead — the correctness cost of substituting a default is not modelled.",
        },
      ]
    : []),
  ...(edge.fallback === "shed"
    ? [
        {
          id: "fallback-shed",
          caption:
            "A shed fallback is declared here. What this edge would have surfaced as a failure now fails fast instead of waiting out its timeout — the error rate is unchanged, only the wait is.",
        },
      ]
    : []),
  ...(edge.mode === "async"
    ? [
        {
          id: "async-latency",
          caption:
            edge.awaited === true
              ? "Async, and awaited — this edge's latency and failure ARE on the caller's budget, modelled exactly as a synchronous downstream call's would be. What stays unmodelled is what a steady-state walk was never going to reach: queue depth as a bursty buffer, consistency lag, message ordering."
              : "Async, so this is outside the caller's latency budget. What it does add — queue depth, consistency lag, load on the consumer — is real and is not modelled.",
        },
      ]
    : []),
  ...(declaresUnmodelledBackoff(edge)
    ? [
        {
          id: "retry-backoff",
          caption:
            "Backoff and jitter are declared but not modelled — there is no base delay in the schema to integrate. Backoff makes a storm slower to arrive, not smaller once it does.",
        },
      ]
    : []),
];
