import {
  getRatesAt,
  getRequestClassValue,
  getRequestClassValueOr,
  listDeclaredValues,
} from "./by-request-class";
import { pow } from "./correctly-rounded";
import { clampRate, EPSILON, exceedance, maxOfN, type Track, TRACKS } from "./lognormal";
import { fitRetriedWait, isRetried, type QuantileFunction } from "./retry-wait";

import type { DesignIndex, RetriedWaits } from "./design-index";
import type { Flow } from "./graph";
import type { ResolvedCapacity } from "./node";
import type { Edge, RetryPolicy } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { EdgeState } from "kzkt/simulation/output";

/**
 * Everything about crossing one edge, for one request class, once.
 *
 * Four questions, answered in this order: how much of a source's load
 * actually goes down this edge (`getEdgeReach`/`getEdgeBaseRps`, absorbing a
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
 * `DesignIndex.awaitedEdges` builds from, and the one
 * `findCriticalEdgeIds`/`toEdgeState` below reconstruct against, so all three
 * can never drift out of agreement about which edges are on a caller's
 * budget.
 */
export const isAwaited = (edge: Edge): boolean => edge.mode === "sync" || edge.awaited === true;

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
 * **`RetryPolicy.budgetShare` was declared at Phase 0 and read by nothing until
 * now**, while `retry.storm`'s own `explain` told the user that "the
 * thing that actually bounds it is a retry budget" — so the tool named the
 * repair, the schema carried the field, the file format preserved it, and
 * setting it moved no number. scope-solver-opportunities.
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
 * - **`budgetShare: 0` is a policy that never retries**, not a missing value —
 *   the multiplier is exactly 1 and the residual is exactly `p`. Absence
 *   would be the wrong spelling for that, and `??` never sees a `0`.
 * - **It bounds resilience as well as load**, which is the half a cap on the
 *   multiplier alone would miss. A request refused its retry fails at `p`
 *   rather than `p^N`, so the budget cannot buy three attempts' worth of
 *   success while paying for one and a half attempts' worth of traffic.
 *
 * **Per edge, because that is what the schema can say.** The practice is
 * fleet-wide per client — one budget across every caller of a dependency —
 * and `RetryPolicy` hangs off one edge for one request class. The two agree
 * wherever a target has a single caller and diverge where it has several;
 * naming it here rather than in a milestone doc because the divergence is
 * invisible from a call site.
 */
export const getRetriedShare = (
  unbudgetedMultiplier: number,
  budgetShare: number | undefined,
): number => {
  if (budgetShare === undefined || !Number.isFinite(budgetShare)) return 1;

  const retries = unbudgetedMultiplier - 1;
  if (retries <= 0) return 1;

  return Math.min(1, Math.max(0, budgetShare) / retries);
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
 * `retryBudgetShare` caps it lower still, and is the whole of what honouring
 * `RetryPolicy.budgetShare` costs on the load side — see `getRetriedShare`.
 */
export function getAmplification(
  failureRate: number,
  attempts: number,
  retryBudgetShare?: number,
): number {
  const unbudgeted = unbudgetedMultiplier(clampRate(failureRate), Math.floor(attempts));
  const permitted = getRetriedShare(unbudgeted, retryBudgetShare);

  // A mixture of two populations, and at `permitted === 1` it is the geometric
  // series itself, term for term — which is what keeps every design that
  // declares no budget bit-identical.
  return 1 + permitted * (unbudgeted - 1);
}

/** The geometric series alone, before a budget has an opinion about it. */
function unbudgetedMultiplier(probability: number, attempts: number): number {
  if (attempts <= 1) return 1;
  if (probability <= 0) return 1;
  // The closed form divides by `1 − p`, which is catastrophic near p = 1 long
  // before it is zero. The limit there is the budget itself, so take it early
  // rather than dividing two numbers that are both approaching nothing.
  if (probability >= 1 - EPSILON) return attempts;

  return (1 - pow(probability, attempts)) / (1 - probability);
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
 * Under a `retryBudgetShare` it is a mixture of `p^N` and `p`, because a budget
 * takes retries away from some requests and those fail the way an unretried
 * call does. That is the direction that makes a budget a real trade rather
 * than free money: it buys back load by spending availability.
 */
export function getResidualErrorRate(
  failureRate: number,
  attempts: number,
  retryBudgetShare?: number,
): number {
  const probability = clampRate(failureRate);
  const wholeAttempts = Math.max(1, Math.floor(attempts));
  const spent = pow(probability, wholeAttempts);

  const permitted = getRetriedShare(
    unbudgetedMultiplier(probability, Math.floor(attempts)),
    retryBudgetShare,
  );

  // The same two populations `getAmplification` weighs, failing at their own
  // rates: a request that was allowed its retries fails at `p^N`, one that was
  // refused them fails at `p`. Reading the fraction from the SAME function is
  // what stops load and failure disagreeing about how many calls were made —
  // the property `getEdgeWaitMs` already argues for on the latency side.
  return permitted * spent + (1 - permitted) * probability;
}

/**
 * Fan-out does not multiply latency — parallel calls, not serial ones — but
 * it does multiply failure: a request needing `fanout` responses fails if
 * ANY one of them fails entirely, so the caller's exposure is `1 − (1 −
 * residual)^fanout`, not the single-call residual alone. At `fanout: 1` this
 * is the identity, so a design with no fan-out is unaffected.
 */
export const getFanoutErrorRate = (residual: number, fanout: number): number =>
  1 - pow(1 - residual, fanout);

/**
 * What of `getResidualErrorRate` a fallback keeps back from the caller.
 *
 * `stale-cache` and `default-value` both remove it entirely, and the same
 * amount: from the caller's side a fallback response IS a response, so what
 * is not modelled is not whether it fires but whether it is any good —
 * staleness for one, correctness for the other (`toModelLimits`, below, is
 * where that distinction actually gets said). `shed` and no fallback at all
 * leave this untouched — `shed`'s effect is on the WAIT (`getEdgeWaitMs`,
 * below), because "the error becomes a fast rejection" is still an error.
 */
export function attenuateResidual(residual: number, fallback: Edge["fallback"]): number {
  return fallback === "stale-cache" || fallback === "default-value" ? 0 : residual;
}

/** `0` when no breaker is declared or no fraction was asserted on it. */
export const getBreakerOpenShare = (edge: Edge): number => edge.circuitBreaker?.openShare ?? 0;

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
 * function ignored it, because `hitRate` is one number and a request class was an
 * opaque id. A cache that absorbed 85% of a write request class would have put the
 * model in direct contradiction with the registry copy the finding quotes.
 *
 * `isWriteRequestClass` is required rather than defaulted, so adding a call site is a
 * decision the compiler makes you state.
 */
export const getForwardedShare = (
  component: ComponentDefinition | undefined,
  resolved: ResolvedCapacity | undefined,
  isWriteRequestClass: boolean,
): number =>
  component?.archetype === "cache" && !isWriteRequestClass ? 1 - (resolved?.hitRate ?? 0) : 1;

/**
 * What fraction of a source's requests for one request class actually go down an edge.
 *
 * The forwarded fraction — a cache sends only its misses — times the edge's
 * `share`, and zero outright when `carries` excludes the request class. Deliberately
 * NOT multiplied by `fanout`: reach is the probability a request takes this
 * path, and a request that fans out to 150 calls still took the path once.
 *
 * Extracted verbatim from the walk, where it was inline — which is the only
 * reason the arithmetic is written in this order. Two readers now — the latency walk,
 * which uses it to decide whether a child can hold a quantile, and
 * `buildEdgeStates`, which uses it to decide which sibling sets the caller's wait.
 * They have to agree or the number an edge reports and the number its caller
 * reports would come from different sets of children.
 *
 * `getEdgeBaseRps` below does the same multiplication inline rather than
 * calling this. That is on purpose: floating-point multiplication is not
 * associative, so factoring it out would regroup `served × forwarded × fanout ×
 * share` and could move a settled number in its last bits. This function is
 * additive; it does not get to reorder anything that already ships.
 */
export function getEdgeReach(
  edge: Edge,
  requestClassId: string,
  sourceComponent: ComponentDefinition | undefined,
  sourceResolved: ResolvedCapacity | undefined,
  isWriteRequestClass: boolean,
): number {
  if (edge.carries && !edge.carries.includes(requestClassId)) return 0;

  return (
    getForwardedShare(sourceComponent, sourceResolved, isWriteRequestClass) *
    getRequestClassValueOr<number>(edge.trafficShare, requestClassId, 1)
  );
}

/**
 * One edge's contribution to its target's offered load, for one request class —
 * forwarded fraction × fan-out × share, `0` when `carries` excludes the
 * request class. The single site the propagation round and the readings
 * (`findContributorsTo`, `buildEdgeStates`) all go through, so a cache's hit rate is
 * applied exactly once rather than risking three copies of the formula
 * drifting apart. Before this extraction, `findContributorsTo` and `buildEdgeStates`
 * omitted the forwarded fraction entirely — an edge leaving a cache with
 * `hitRate: 0.9` reported ten times the load that actually flowed.
 *
 * A declared `circuitBreaker.openShare` removes that share before it ever
 * reaches the target: the downstream service is offered `(1 − f)` of what this edge would
 * otherwise have sent it, `f` being asserted, not derived (invariant 1).
 */
export function getEdgeBaseRps(
  edge: Edge,
  requestClassId: string,
  servedFromSource: number,
  sourceComponent: ComponentDefinition | undefined,
  sourceResolved: ResolvedCapacity | undefined,
  isWriteRequestClass: boolean,
): number {
  if (edge.carries && !edge.carries.includes(requestClassId)) return 0;

  const forwarded = getForwardedShare(sourceComponent, sourceResolved, isWriteRequestClass);
  const fanout = getRequestClassValueOr<number>(edge.fanout, requestClassId, 1);
  const share = getRequestClassValueOr<number>(edge.trafficShare, requestClassId, 1);

  return servedFromSource * forwarded * fanout * share * (1 - getBreakerOpenShare(edge));
}

// ── What one call across this edge costs ───────────────────────────

export const getEdgeAttempts = (edge: Edge, requestClassId: string): number =>
  getRequestClassValue<RetryPolicy>(edge.retry, requestClassId)?.attempts ?? 1;

/**
 * The retry budget declared for this request class, or nothing.
 *
 * A sibling of `getEdgeAttempts` rather than folded into it, because the two
 * answer different questions and one of them has a meaningful `0` — see
 * `getRetriedShare`. Both read through `getRequestClassValue`, so a budget can be
 * per request class exactly as the attempt count already is: a design may cap
 * retries on analytics traffic and leave checkout alone.
 */
export const getEdgeRetryBudgetShare = (edge: Edge, requestClassId: string): number | undefined =>
  getRequestClassValue<RetryPolicy>(edge.retry, requestClassId)?.budgetShare;

/**
 * What the wire costs before the target has done anything, in milliseconds.
 *
 * Absent is zero, which is the same-rack default and what keeps every design
 * written before this field identical to the digit. Not `getRequestClassValue`: it is a
 * property of the link rather than of the traffic, argued on `Edge.networkMs`.
 */
export const getEdgeNetworkMs = (edge: Edge): number => Math.max(0, edge.networkMs ?? 0);

/** The two walked quantiles of a target's total latency, as one argument. */
export interface LatencyPair {
  p50Ms: number;
  p99Ms: number;
}

/**
 * The fraction of calls on this edge, for this request class, that time out — derived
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
export const getEdgeTimeoutRate = (
  edge: Edge,
  requestClassId: string,
  target: LatencyPair,
): number => {
  const timeoutMs = getRequestClassValue<number>(edge.timeoutMs, requestClassId);
  // No timeout means the caller waits forever — a real and common
  // configuration, not a missing value (invariant 6).
  if (timeoutMs === undefined || timeoutMs <= 0) return 0;

  /*
   * The timer starts when the caller sends, so what it bounds is the ROUND TRIP
   * and the target only ever gets what the wire leaves. Subtracting the network
   * cost from the threshold is exact rather than an approximation —
   * `P(rtt + X > T) = P(X > T − rtt)` for a constant `rtt` — which is the whole
   * reason the shift is applied to the threshold rather than to the pair: a
   * log-normal refitted to a shifted pair is a different distribution, and this
   * is the same one read at a different point.
   *
   * A timeout inside the round trip is not a misconfiguration to be forgiven.
   * It is the real failure mode of a budget set from a same-region measurement
   * and then deployed across an ocean, and everything times out.
   */
  const forTheTarget = timeoutMs - getEdgeNetworkMs(edge);
  if (forTheTarget <= 0) return 1;

  return exceedance(target.p50Ms, target.p99Ms, forTheTarget);
};

/** At least one of "this edge timed out" or "the target had already failed". */
export const getEdgeErrorRate = (
  edge: Edge,
  requestClassId: string,
  target: LatencyPair,
  targetFailureRate: number,
): number => combineFailures(getEdgeTimeoutRate(edge, requestClassId, target), targetFailureRate);

/**
 * What a retried call actually costs its caller, in wait time.
 *
 * A request that times out at T has spent T, not the downstream service's full latency —
 * `min(targetLatencyMs, timeoutMs)` is exact rather than an approximation on
 * the p99 track, because truncating a distribution at T caps every quantile
 * at T. The network cost is inside that truncation and not added after it, for
 * the same reason: a call that spent its whole budget crossing the Atlantic and
 * timed out waited T, not `rtt + T`.
 *
 * The number of attempts is EXPECTED, not the budget. A retry only happens if
 * the previous attempt failed, so the expected count is the same geometric
 * series `getAmplification` already computes for load — and it has to be the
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
 * **A breaker, a budget and a `shed` fallback each change WHO waits, not how
 * long the waiting takes** — and each used to be applied as a ratio of expected
 * attempts multiplied into the quantile, which is the mean-times-quantile error
 * `retry-wait.ts` exists to remove, reintroduced one line after it. The p99 of a
 * population half of which waits nothing is the 98th percentile of the other
 * half, not half its 99th: a breaker at `openShare: 0.5` reported 20ms where
 * a mixture of 400k draws says 34.
 * scope-simulation-audit E1.
 *
 * Two of them are populations inside the mixture now — `getRetriedShare` splits
 * the attempt law and `shed` moves the doomed final attempt down a slot. The
 * breaker is the third and stays here, because it is exact and needs no fit: a
 * rejected call costs nothing, so the total is a point mass at zero with weight
 * `f` beside the attempted distribution, and the q-quantile of that is the
 * attempted distribution read at `(q − f) / (1 − f)`. At or below `f` the answer
 * is the mass itself — if six calls in ten are refused outright, the median
 * caller waits nothing, which the old form could not say at any input.
 */
export const getEdgeWaitMsByQuantile = (
  edge: Edge,
  requestClassId: string,
  call: {
    target: LatencyPair;
    failureRate: number;
    /** How many of these the caller makes at once and waits for all of. */
    parallelCalls: number;
  },
  retriedWaits: RetriedWaits,
): QuantileFunction => {
  const { target, failureRate, parallelCalls } = call;
  const timeoutMs = getRequestClassValue<number>(edge.timeoutMs, requestClassId);
  const attempts = getEdgeAttempts(edge, requestClassId);
  const networkMs = getEdgeNetworkMs(edge);
  const rejected = getBreakerOpenShare(edge);
  const parallel = Math.max(1, parallelCalls);

  const hasShedFallback = edge.fallback === "fail";
  const permitted = getRetriedShare(
    getAmplification(failureRate, attempts),
    getEdgeRetryBudgetShare(edge, requestClassId),
  );

  // One attempt, no shedding fallback, or a failure rate of zero, and the
  // answer is exact: the target's own quantile, truncated. No distribution to
  // convolve and nothing to approximate — which is what keeps every design
  // without a live retry identical to the bit, breaker or no breaker, since
  // `quantileAt` returns a stated level as stated. Everything else fits the
  // mixture ONCE, here, and reads it at each level below.
  const retried =
    isRetried(attempts, failureRate) || hasShedFallback
      ? getCachedFit(retriedWaits, { edgeId: edge.id, requestClassId, target, failureRate }, () =>
          fitRetriedWait({
            target,
            networkMs,
            timeoutMs,
            failureRate,
            attempts,
            permitted,
            hasShedFallback,
          }),
        )
      : undefined;

  return (quantile) => {
    // At or below the rejected share the quantile lands inside the point mass: if
    // six calls in ten are refused outright, the median caller waits nothing.
    if (quantile <= rejected) return 0;

    /*
     * One level, and everything about WHICH request is being asked about folds
     * into it. The breaker's rejected share shifts it up into the surviving
     * population's own tail; fan-out roots it, because a caller needing all `N`
     * responses waits for the slowest and `P(max ≤ t) = P(single ≤ t)^N` inverts
     * to reading one call at `q^(1/N)`.
     *
     * The breaker goes first because it gates the LOGICAL request once rather
     * than each of the fanned-out calls — the same reading `breakerResiduals`
     * takes on the failure side.
     *
     * Fan-out used to be applied by widening the target PAIR before this function
     * saw it, which retried the BATCH: one attempt was a max of N, and that whole
     * thing was retried. Load and failure have always retried each of the N calls
     * independently (`advanceIteration`, `getFanoutErrorRate`), so the wait was
     * the one axis modelling something else. Measured against a simulation of the
     * per-call process, the batch reading ran p50 −14% and p99 +12%.
     * scope-simulation-audit E3.
     */
    const surviving = (quantile - rejected) / (1 - rejected);

    if (!retried) {
      const singleWaitMs =
        networkMs +
        maxOfN(target.p50Ms, target.p99Ms, { quantile: surviving, parallelCalls: parallel });
      return timeoutMs === undefined ? singleWaitMs : Math.min(singleWaitMs, timeoutMs);
    }

    return retried(pow(surviving, 1 / parallel));
  };
};

/** The child under `key`, made on first use. */
const readOrMakeChild = <Key, Value>(map: Map<Key, Value>, key: Key, make: () => Value): Value => {
  const found = map.get(key);
  if (found !== undefined) return found;
  const made = make();
  map.set(key, made);
  return made;
};

/** `read`, with each level it is asked for kept. A map's key cannot tell −0 from 0, so −0 is read fresh. */
const memoiseByLevel = (read: (level: number) => number): QuantileFunction => {
  const waitByLevel = new Map<number, number>();
  return (level) =>
    Object.is(level, -0) ? read(level) : readOrMakeChild(waitByLevel, level, () => read(level));
};

/**
 * The fit of one retried call, made once for one solve. Within one design, the edge, the request class,
 * the target's pair and the failure rate fix everything the fit reads. The numbers are keys as
 * they are, so a hit needs the same double, and a −0 is fitted fresh.
 */
const getCachedFit = (
  retriedWaits: RetriedWaits,
  call: { edgeId: string; requestClassId: string; target: LatencyPair; failureRate: number },
  fit: () => (level: number) => number,
): QuantileFunction => {
  const { target, failureRate } = call;
  const hasNegativeZero = [target.p50Ms, target.p99Ms, failureRate].some((value) =>
    Object.is(value, -0),
  );
  if (hasNegativeZero) return fit();

  const byP50 = readOrMakeChild(
    retriedWaits,
    `${call.edgeId}\u0000${call.requestClassId}`,
    () => new Map(),
  );
  const byP99 = readOrMakeChild(byP50, target.p50Ms, () => new Map());
  const byFailure = readOrMakeChild(byP99, target.p99Ms, () => new Map());
  return readOrMakeChild(byFailure, failureRate, () => memoiseByLevel(fit()));
};

/** `edgeWaitByQuantile` read at one level, for a caller that needs one. */
export const getEdgeWaitMs = (
  edge: Edge,
  requestClassId: string,
  call: {
    target: LatencyPair;
    failureRate: number;
    quantile: number;
    parallelCalls: number;
  },
): number => getEdgeWaitMsByQuantile(edge, requestClassId, call, new Map())(call.quantile);

// ── Shaping the public EdgeState ────────────────────────────────────

/** What one request class costs one edge: what it asked for, what it actually sent. */
interface EdgeRequestClassLoad {
  requestClassId: string;
  baseRps: number;
  /** `baseRps` inflated by the retries this request class's failure rate provokes. */
  attemptedRps: number;
  timeoutRate: number;
  /**
   * What the caller waits on this edge for this request class, per track.
   *
   * Reconstructed here rather than plumbed out of the recursive walk, and the
   * ingredients are the ones this function already had: the target's two walked
   * quantiles and its failure rate, both read off `flow`, through the same
   * `maxOfN` → `edgeWaitMs` the walk itself applies. `timeoutRate` and
   * `attemptedRps` above were already trusting that same equivalence, so this
   * adds a reader to a reconstruction rather than a second model. The test
   * asserts it against the walk's own `callWaitMs`.
   */
  waitMs: Record<Track, number>;
  /** Fraction of the source's requests that make this call. Decides the filter. */
  reach: number;
}

const buildLoads = (edge: Edge, designIndex: DesignIndex, flow: Flow): EdgeRequestClassLoad[] => {
  const sourceEntry = designIndex.nodes.get(edge.from.nodeId);

  return [...getRatesAt(edge.from.nodeId, flow.served)]
    .filter(([requestClassId]) => !edge.carries || edge.carries.includes(requestClassId))
    .map(([requestClassId, servedFromSource]) => {
      const baseRps = getEdgeBaseRps(
        edge,
        requestClassId,
        servedFromSource,
        sourceEntry?.component,
        sourceEntry?.resolved,
        designIndex.writeRequestClassIds.has(requestClassId),
      );
      // The caller waits on the TARGET's total latency and inherits its failure
      // rate, so both come from the far end of the edge.
      const stepWaitMs = flow.stepWaits.get(edge.id) ?? 0;
      const target = {
        p50Ms:
          (getRatesAt(edge.to.nodeId, flow.latencyP50ByNodeRequestClass).get(requestClassId) ?? 0) +
          stepWaitMs,
        p99Ms:
          (getRatesAt(edge.to.nodeId, flow.latencyByNodeRequestClass).get(requestClassId) ?? 0) +
          stepWaitMs,
      };
      const targetFailure =
        getRatesAt(edge.to.nodeId, flow.errorRateByNodeRequestClass).get(requestClassId) ?? 0;
      const failure = getEdgeErrorRate(edge, requestClassId, target, targetFailure);

      // A fanned-out edge waits for the slowest of its N parallel calls, so the
      // target's pair is requantiled at q^(1/N) before the timeout truncates
      // it. The same call the walk makes for each child, read at the same two levels — that is
      // what makes the reconstruction exact rather than approximate.
      const waitAt = getEdgeWaitMsByQuantile(
        edge,
        requestClassId,
        {
          target,
          failureRate: failure,
          parallelCalls: getRequestClassValueOr<number>(edge.fanout, requestClassId, 1),
        },
        designIndex.retriedWaits,
      );

      return {
        requestClassId,
        baseRps,
        attemptedRps:
          baseRps *
          getAmplification(
            failure,
            getEdgeAttempts(edge, requestClassId),
            getEdgeRetryBudgetShare(edge, requestClassId),
          ),
        timeoutRate: getEdgeTimeoutRate(edge, requestClassId, target),
        waitMs: { p50: waitAt(TRACKS.p50), p99: waitAt(TRACKS.p99) },
        reach: getEdgeReach(
          edge,
          requestClassId,
          sourceEntry?.component,
          sourceEntry?.resolved,
          designIndex.writeRequestClassIds.has(requestClassId),
        ),
      };
    });
};

/**
 * The request class whose wait is the edge's headline, at one track.
 *
 * The worst request class, exactly as `NodeState.latencyP99Ms` takes the worst
 * request class's walk and `latencyP99BreakdownMs` takes that same request class's split.
 * The number and the critical-path flag are then read off ONE request class and
 * cannot contradict each other — an edge saying "40 ms, and not what your
 * caller waits on" is a coherent sentence about one request class, where mixing the
 * two would be a sentence about none.
 *
 * The cost used to be stated and unpayable: an edge that sets the critical
 * path for a quiet request class, while a louder request class waits longer on it and
 * loses to a sibling, reports `false` — and there was nowhere to read the
 * other answer. `byRequestClass` carries `waitMs` and `setsCallerWait` per request class
 * now, so the headline is a collapse rather than the only figure. One number
 * is still what a BOARD has room for; a panel has room for the rest.
 */
const findWorstLoad = (
  loads: readonly EdgeRequestClassLoad[],
  track: Track,
): EdgeRequestClassLoad | undefined =>
  loads.reduce<EdgeRequestClassLoad | undefined>(
    (worst, load) => (worst && worst.waitMs[track] >= load.waitMs[track] ? worst : load),
    undefined,
  );

/**
 * Weighted by attempted rps rather than base: a request class being retried more
 * (because it is failing more) should dominate the edge's headline number more
 * than one contributing equal base traffic but succeeding cleanly. With no
 * `timeoutMs` anywhere every per request class rate is `0`, so this collapses to zero.
 */
const getWeightedTimeoutRate = (
  loads: readonly EdgeRequestClassLoad[],
  attemptedRps: number,
): number =>
  attemptedRps > 0
    ? loads.reduce((sum, load) => sum + load.timeoutRate * load.attemptedRps, 0) / attemptedRps
    : 0;

/** `(edge, request class, track)`, the grain the argmax is decided at. */
const buildCriticalKey = (edgeId: string, requestClassId: string, track: Track): string =>
  `${edgeId} ${requestClassId} ${track}`;

/**
 * Which edges set their caller's downstream wait — the argmax `getLongestWaitMs` throws away.
 *
 * Mirrors the walk line for line: only WAIT-ELIGIBLE children are candidates
 * (`sync`, or `async` with `awaited`), a child counts at track `q` only when its reach
 * clears `1 − q`, and the answer is a `Math.max` seeded at zero. The seed is
 * why a winning wait of zero marks nothing: `Math.max(0)` is what the walk
 * returns for a node with no children at all, so a chain that waits for
 * nothing has no critical path to name.
 *
 * Grouped by `edge.from.node`, which is exactly the set the walk compares,
 * because `awaitedEdges` is keyed the same way. An edge has one caller, so
 * there is no aggregation to get wrong.
 */
const findCriticalEdgeIds = (
  edges: readonly Edge[],
  loadsByEdge: ReadonlyMap<string, readonly EdgeRequestClassLoad[]>,
): ReadonlySet<string> => {
  const marked = new Set<string>();

  const bySource = edges
    .filter(isAwaited)
    .reduce<Map<string, Edge[]>>(
      (groups, edge) =>
        groups.set(edge.from.nodeId, [...(groups.get(edge.from.nodeId) ?? []), edge]),
      new Map(),
    );

  bySource.forEach((siblings) => {
    const requestClassIds = new Set(
      siblings.flatMap((edge) =>
        (loadsByEdge.get(edge.id) ?? []).map((load) => load.requestClassId),
      ),
    );

    requestClassIds.forEach((requestClassId) => {
      (Object.keys(TRACKS) as Track[]).forEach((track) => {
        const candidates = siblings.flatMap((edge) => {
          const load = (loadsByEdge.get(edge.id) ?? []).find(
            (each) => each.requestClassId === requestClassId,
          );
          // `reach > 1 − q`: the q-quantile of a mixture cannot live on a path
          // fewer than 1 − q of requests take.
          return load && load.reach > 1 - TRACKS[track] ? [{ edge, load }] : [];
        });

        const worst = Math.max(0, ...candidates.map(({ load }) => load.waitMs[track]));
        if (worst <= 0) return;

        candidates
          .filter(({ load }) => load.waitMs[track] === worst)
          .forEach(({ edge }) => marked.add(buildCriticalKey(edge.id, requestClassId, track)));
      });
    });
  });

  return marked;
};

const toEdgeState = (
  edge: Edge,
  loads: readonly EdgeRequestClassLoad[],
  critical: ReadonlySet<string>,
  isCallerPoolBound: boolean,
): EdgeState => {
  const baseRps = loads.reduce((sum, load) => sum + load.baseRps, 0);
  const attemptedRps = loads.reduce((sum, load) => sum + load.attemptedRps, 0);

  // An unawaited async edge is outside the caller's budget, and an edge
  // nothing reaches has no wait to report. Both are ABSENT rather than zero —
  // see `EdgeState`.
  const worstP50 = isAwaited(edge) ? findWorstLoad(loads, "p50") : undefined;
  const worstP99 = isAwaited(edge) ? findWorstLoad(loads, "p99") : undefined;

  const wait =
    worstP50 && worstP99
      ? {
          callerWaitMs: { p50: worstP50.waitMs.p50, p99: worstP99.waitMs.p99 },
          setsCallerWait: {
            p50: critical.has(buildCriticalKey(edge.id, worstP50.requestClassId, "p50")),
            p99: critical.has(buildCriticalKey(edge.id, worstP99.requestClassId, "p99")),
          },
        }
      : {};

  return {
    attemptedRps,
    baseRps,
    byRequestClass: Object.fromEntries(
      loads.map((load) => [
        load.requestClassId,
        {
          attemptedRps: load.attemptedRps,
          baseRps: load.baseRps,
          // Already computed above and collapsed into the headline by
          // `attemptWeightedTimeoutRate`. Published rather than recomputed, so
          // the per request class figure and the total cannot disagree about one request class.
          timeoutRate: load.timeoutRate,
          // The same two, on the same terms the headline takes them: absent on
          // an unawaited async edge, because a caller outside the budget waits
          // no amount rather than zero. `worstWaitAt` keeps ONE request class for the
          // headline and this is what it discards — the wait every other
          // request class pays, and which of them this edge is actually critical for.
          ...(isAwaited(edge)
            ? {
                waitMs: load.waitMs,
                setsCallerWait: {
                  p50: critical.has(buildCriticalKey(edge.id, load.requestClassId, "p50")),
                  p99: critical.has(buildCriticalKey(edge.id, load.requestClassId, "p99")),
                },
              }
            : {}),
        },
      ]),
    ),
    amplification: baseRps > 0 ? attemptedRps / baseRps : 1,
    timeoutRate: getWeightedTimeoutRate(loads, attemptedRps),
    ...wait,
    holdsCallerPool:
      isCallerPoolBound && (wait.setsCallerWait?.p50 === true || wait.setsCallerWait?.p99 === true),
  };
};

export const buildEdgeStates = (
  edges: Edge[],
  designIndex: DesignIndex,
  flow: Flow,
): Record<string, EdgeState> => {
  // One pass for the loads, because the argmax is a comparison BETWEEN edges
  // and cannot be made while building one of them.
  const loadsByEdge = new Map(
    edges.map((edge) => [edge.id, buildLoads(edge, designIndex, flow)] as const),
  );
  const critical = findCriticalEdgeIds(edges, loadsByEdge);

  return Object.fromEntries(
    edges.map((edge) => [
      edge.id,
      toEdgeState(
        edge,
        loadsByEdge.get(edge.id) ?? [],
        critical,
        flow.ceilings.has(edge.from.nodeId),
      ),
    ]),
  );
};

// ── What none of this claims to model ───────────────────────────────

/**
 * What the solver does not model about a given edge.
 *
 * These were findings once, ranked alongside real problems. They should not
 * have been: they fire on every design that has an async edge, forever, and no
 * edit clears them — a permanent entry in an advisory list is the nagging
 * ADR-033 rules out, and it inflates the one count the collapsed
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
  listDeclaredValues<RetryPolicy>(edge.retry).some(
    (policy) => !MODELLED_BACKOFF.includes(policy.backoff) || policy.jitter === true,
  );

export const toModelLimits = (edge: Edge): ModelLimit[] => [
  ...(edge.circuitBreaker
    ? [
        {
          id: "circuit-breaker",
          caption:
            edge.circuitBreaker.openShare !== undefined
              ? "A circuit breaker is declared here with a stated open share — that share of calls is modelled as failing fast and shedding load off the downstream service. What stays unmodelled is the tripping itself, the half-open probes, and how it recovers: its open time is a duration, and this solver has no clock to run it against."
              : "A circuit breaker is declared here and none of it is modelled — not the tripping, not the fast failures while open, not the half-open probes. Its open time is a duration, and this solver has no clock to run it against.",
        },
      ]
    : []),
  ...(edge.fallback === "stale-cache"
    ? [
        {
          id: "fallback-stale-cache",
          caption:
            "A stale-cache fallback is declared here. What this edge would have surfaced as a failure becomes a success instead — staleness is not modelled, so how old that data is stays unanswered.",
        },
      ]
    : []),
  ...(edge.fallback === "default-value"
    ? [
        {
          id: "fallback-default-value",
          caption:
            "A default-value fallback is declared here. What this edge would have surfaced as a failure becomes a success instead — the correctness cost of substituting a default is not modelled.",
        },
      ]
    : []),
  ...(edge.fallback === "fail"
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
              ? "Async, and awaited — this edge's latency and failure ARE in the caller's call wait, modelled exactly as a synchronous downstream call's would be. What stays unmodelled is what a steady-state walk was never going to reach: backlog as a bursty buffer, consistency lag, message ordering."
              : "Async, so the caller does not wait on this. What it does add — backlog, consistency lag, load on the consumer — is real and is not modelled.",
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
