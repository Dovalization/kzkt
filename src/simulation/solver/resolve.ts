import { forClass, forClassOr } from "./by-class";
import { queueingFactor } from "./capacity";
import { addRate, type ClassRates, edgeContribution, edgeReach, totalAt } from "./class-rates";
import { type DesignIndex, servedFrom } from "./design-index";
import { attemptMultiplier, combineFailures, residualFailure } from "./failure";
import { exceedance, maxOfN } from "./quantiles";

import type { Edge, RetryPolicy } from "@/design/design";
import type { ErrorBreakdown, LatencySplit } from "@/simulation/output";

/**
 * One round of the fixed point: the post-order walk that derives latency,
 * failure and timeout rates from an `offered` map, and `advanceRound`, which
 * turns those into the next `offered`. The design itself — index and admission
 * control — lives in `design-index.ts`.
 */

export const attemptsFor = (edge: Edge, classId: string): number =>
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

interface WalkResult {
  latencyMs: number;
  /**
   * Where `latencyMs` went, and it SUMS to `latencyMs` by construction rather
   * than by a reconciliation step — every term is one of the two already on the
   * line that computes it.
   *
   * Emitted because "343ms" alone cannot answer the question a reader actually
   * has, which is whether this node is slow or merely WAITING on something slow.
   * A client with no service time of its own reads 100% downstream, which is the
   * honest reading of a source that only forwards.
   */
  breakdown: LatencySplit;
  /**
   * The same walk on the registry's stated p50.
   *
   * Carried rather than scaled from `latencyMs`, because `serviceTimeMs.p50` is
   * a number a contributor supplied and the alternative was a constant. The
   * declared pairs are not exponential — 45/12, 18/3, 4/1, against the 6.64 an
   * exponential demands — so no single ratio derives one from the other, and
   * `system.p50` was `p99 × 0.35` with nothing behind the 0.35.
   *
   * Walking both costs one more `max` per node and keeps the two consistent by
   * construction: same queueing factor, same timeout truncation, same expected
   * attempts.
   */
  latencyP50Ms: number;
  failureRate: number;
  /** Where `failureRate` came from — see `ErrorBreakdown`. Combines rather than sums. */
  failureBreakdown: ErrorBreakdown;
  /** True if this result (or any child's) was truncated by the cycle guard. */
  wasTruncatedByCycleGuard: boolean;
}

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
 */
export const waitMsFor = (
  edge: Edge,
  classId: string,
  targetLatencyMs: number,
  edgeFailureRate: number,
): number => {
  const timeoutMs = forClass<number>(edge.timeoutMs, classId);
  const perAttemptWaitMs =
    timeoutMs !== undefined ? Math.min(targetLatencyMs, timeoutMs) : targetLatencyMs;

  return attemptMultiplier(edgeFailureRate, attemptsFor(edge, classId)) * perAttemptWaitMs;
};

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
 * One node, for one class, in one round: its own latency and failure rate,
 * folded together with its synchronous callees'.
 *
 * A node's failure rate is the LAST thing computed at it, not the first —
 * `edgeTimeoutRate` needs only the target's latency, `edgeFailureRate` needs
 * that plus the target's own failure rate, and `residualFailure` feeds the
 * CALLER's failure rate one level up. Latency and failure are computed
 * together in one post-order walk (children before parent) because at each
 * node both are pure functions of children already final — sequencing them
 * as two separate walks would need a second pass with a circular dependency
 * between them.
 *
 * Latency is per-class, matching the schema: `carries` zeroes an edge's reach
 * when a class does not use it, and `timeoutMs`/`retry`/`fanout` are all
 * `ByClass`, so two classes can walk different waits through the same node.
 * `NodeState.latencyMs` still shows one number — the worst class's, taken in
 * `solve.ts` — because the board has one line, not because the walk is
 * class-blind.
 *
 * Memoized on `(nodeId, classId)`, but only when the walk did not hit its own
 * cycle guard — caching a truncated result would make a cyclic design's answer
 * depend on which path reached a node first, rather than being the same
 * regardless of path.
 *
 * Everything fixed for the whole round travels in `RoundWalk`, so the recursive
 * call carries only what actually varies down the graph: which node, which
 * class, and what is already on the stack.
 */
interface RoundWalk {
  designIndex: DesignIndex;
  offered: ReadonlyMap<string, ClassRates>;
  served: ReadonlyMap<string, ClassRates>;
  /** Shared across every node and class in the round; see the note above. */
  memo: Map<string, WalkResult>;
}

function walkNode(
  round: RoundWalk,
  nodeId: string,
  classId: string,
  visiting: ReadonlySet<string>,
): WalkResult {
  const { designIndex, offered, served, memo } = round;

  const memoKey = `${nodeId} ${classId}`;
  const cached = memo.get(memoKey);
  if (cached) return cached;

  const entry = designIndex.nodes.get(nodeId);
  const offeredTotal = totalAt(offered, nodeId);
  const servedTotal = totalAt(served, nodeId);

  // The SERVED rate sets the operating point, not the offered one. A shedder
  // refuses work before saturation precisely so the requests it accepts see a
  // bounded queue — `servedFraction`'s own rationale — and dividing offered by
  // capacity here meant the survivors were charged the full clamp anyway, as
  // if the admission control they paid for did nothing. Served can never
  // exceed `effectiveRps × shedAbove`, so the congestion a shedding node shows
  // plateaus at its own declared threshold with no extra clamp: 10× for a 0.9,
  // 20× for a 0.95, and the old behaviour exactly for a `shedAbove: 1` node,
  // whose served rate runs all the way to capacity.
  const utilisation =
    entry && entry.capacity.effectiveRps > 0 ? servedTotal / entry.capacity.effectiveRps : 0;
  // Both quantiles inflate by the same queueing factor, which is exact rather
  // than convenient: M/M/1 sojourn time is exponential, so a queue stretches
  // every quantile of it by 1/(1-ρ) — not just the mean, and not just the tail.
  const congestion = queueingFactor(utilisation);

  // A bounded queue cannot hold more wait than its own drain time. At the
  // ceiling, a request's worst case is the whole declared queue ahead of it,
  // which drains at the node's full service rate: `queueDepth × replicas ÷
  // effectiveRps`. So the latency plateau past saturation is a number the
  // contributor stated rather than the arbitrary end of the 1/(1−ρ) clamp —
  // and identical latency at 133% and 533% is what a bounded queue actually
  // does: past full, latency saturates and what grows is loss. An undeclared
  // queue resolves to `Infinity` and keeps the clamp as its only ceiling.
  const queueSlots =
    entry && entry.node.replicas > 0 ? entry.resolved.queueDepth * entry.node.replicas : 0;
  const drainMs =
    entry && entry.capacity.effectiveRps > 0
      ? (queueSlots / entry.capacity.effectiveRps) * 1000
      : Infinity;

  const ownServiceP99 = entry?.resolved.serviceTimeMs.p99 ?? 0;
  const ownServiceP50 = entry?.resolved.serviceTimeMs.p50 ?? 0;
  const own = Math.min(ownServiceP99 * congestion, ownServiceP99 + drainMs);
  const ownP50 = Math.min(ownServiceP50 * congestion, ownServiceP50 + drainMs);

  const shedRate = offeredTotal > 0 ? Math.max(0, offeredTotal - servedTotal) / offeredTotal : 0;
  const ownFailureRate = combineFailures(entry?.resolved.baseErrorRate ?? 0, shedRate);

  if (visiting.has(nodeId)) {
    return {
      latencyMs: own,
      // No downstream term: the guard is what stops us walking the callees, so
      // charging any wait to them here would be inventing a number.
      breakdown: { serviceMs: ownServiceP99, queueingMs: own - ownServiceP99, downstreamMs: 0 },
      latencyP50Ms: ownP50,
      failureRate: ownFailureRate,
      failureBreakdown: { ownRate: ownFailureRate, inheritedRate: 0 },
      wasTruncatedByCycleGuard: true,
    };
  }

  const seen = new Set(visiting).add(nodeId);

  // What fraction of this node's requests, for this class, actually make the
  // call down each edge: the node's own forwarded fraction (a cache sends only
  // its misses), times the edge's share, and zero outright when `carries`
  // excludes the class. One number drives both halves below, because the wait
  // a request might suffer and the failure it might inherit are both
  // conditional on the same event — the request actually going down the edge.
  const reachOf = (edge: Edge): number =>
    edgeReach(
      edge,
      classId,
      entry?.component,
      entry?.resolved,
      designIndex.writeClassIds.has(classId),
    );

  // Each child's edge failure rate is computed once, up front, because both
  // halves of this node's answer need it: the wait, because it decides how many
  // attempts actually happen, and the residual, because it is what survives
  // them. Deriving it twice would let latency and failure disagree about how
  // often the same call failed.
  const children = (designIndex.syncOutEdges.get(nodeId) ?? []).map((edge) => {
    const result = walkNode(round, edge.to.node, classId, seen);
    return {
      edge,
      reach: reachOf(edge),
      result,
      edgeFailure: edgeFailureRate(
        edge,
        classId,
        { p50Ms: result.latencyP50Ms, p99Ms: result.latencyMs },
        result.failureRate,
      ),
    };
  });

  // The slowest synchronous child decides the wait, per quantile — but only
  // among the children enough requests actually visit. The q-quantile of a
  // mixture cannot live on a path fewer than 1−q of requests take, so each
  // track keeps a child only when its reach clears that bar. Behind an
  // 85%-hit cache the store stays in the p99 (15% of requests miss, far more
  // than 1%) and leaves the p50 — the median request is a hit and never goes
  // downstream, which is the latency a cache buys and the walk previously
  // never showed. Which child is slowest can still differ between tracks; a
  // p50 path is not the p99 path scaled down. This is a two-point reading of
  // the mixture, and its one sharp edge is stated rather than hidden: a reach
  // crossing 1−q moves that track in a step, not a slide.
  //
  // A fanned-out edge waits for the slowest of its N parallel calls, so the
  // target's latency is widened through `maxOfN` — its own two walked
  // quantiles, requantiled at q^(1/N) — before the timeout truncates it.
  // The timeout side stays per call, deliberately: each of the N calls races
  // the timeout on its own, and what fan-out multiplies about FAILURE is
  // already `fanoutAmplifiedFailure`'s to say.
  const waitOn = (q: number): number =>
    Math.max(
      0,
      ...children
        .filter(({ reach }) => reach > 1 - q)
        .map(({ edge, result, edgeFailure }) => {
          const fanout = forClassOr<number>(edge.fanout, classId, 1);
          const widened = maxOfN(result.latencyP50Ms, result.latencyMs, q, fanout);
          return waitMsFor(edge, classId, widened, edgeFailure);
        }),
    );

  const downstreamMs = waitOn(0.99);
  const latencyMs = own + downstreamMs;
  const latencyP50Ms = ownP50 + waitOn(0.5);

  const residuals = children.map(({ edge, reach, edgeFailure }) => {
    if (reach <= 0) return 0;

    const residual = residualFailure(edgeFailure, attemptsFor(edge, classId));
    const fanout = forClassOr<number>(edge.fanout, classId, 1);
    // Weighted by reach — law of total probability, since only the requests
    // that made the call can inherit its failure. This is the line that stops
    // a dead store failing the 85% of reads its cache never sent there.
    return reach * fanoutAmplifiedFailure(residual, fanout);
  });

  // Nested rather than spread directly, so `failureBreakdown` and `failureRate` cannot drift.
  const inheritedFailureRate = combineFailures(...residuals);
  const failureRate = combineFailures(ownFailureRate, inheritedFailureRate);
  const wasTruncatedByCycleGuard = children.some(({ result }) => result.wasTruncatedByCycleGuard);

  const walkResult: WalkResult = {
    latencyMs,
    breakdown: { serviceMs: ownServiceP99, queueingMs: own - ownServiceP99, downstreamMs },
    latencyP50Ms,
    failureRate,
    failureBreakdown: { ownRate: ownFailureRate, inheritedRate: inheritedFailureRate },
    wasTruncatedByCycleGuard,
  };
  if (!wasTruncatedByCycleGuard) memo.set(memoKey, walkResult);

  return walkResult;
}

export interface RoundFacts {
  latencyByNodeClass: Map<string, Map<string, number>>;
  /**
   * Per node per class, so the split shown beside a node's `latencyMs` comes from
   * the SAME class that produced it. Collapsing to the worst class here instead
   * would let one class's total carry another's attribution.
   */
  latencySplitByNodeClass: Map<string, Map<string, LatencySplit>>;
  /** The same walk on the registry's stated p50 — see `WalkResult`. */
  latencyP50ByNodeClass: Map<string, Map<string, number>>;
  failureByNodeClass: Map<string, Map<string, number>>;
  /** Per node per class, same reasoning as `latencySplitByNodeClass`. */
  failureBreakdownByNodeClass: Map<string, Map<string, ErrorBreakdown>>;
  /**
   * Nodes whose walk, this round, was cut short by the cycle guard — the
   * signature of a genuine synchronous cycle. `latencyMs`/`failureRate` for
   * these are a floor, not settled: the guard skips re-walking callees on
   * re-entry, under-reporting latency and therefore retries — in exactly the
   * topology most likely to have a storm.
   */
  truncatedCycleNodeIds: readonly string[];
}

/** Writes into a node→class→value table, creating the inner map on first use. */
const record = <T>(
  table: Map<string, Map<string, T>>,
  nodeId: string,
  classId: string,
  value: T,
): void => {
  const forNode = table.get(nodeId) ?? new Map<string, T>();
  forNode.set(classId, value);
  table.set(nodeId, forNode);
};

/** Every node, every class, walked once — the derived facts one round produces. */
export function resolveRoundFacts(
  designIndex: DesignIndex,
  offered: ReadonlyMap<string, ClassRates>,
  served: ReadonlyMap<string, ClassRates>,
  classIds: readonly string[],
): RoundFacts {
  const round: RoundWalk = { designIndex, offered, served, memo: new Map<string, WalkResult>() };
  const latencyByNodeClass = new Map<string, Map<string, number>>();
  const latencySplitByNodeClass = new Map<string, Map<string, LatencySplit>>();
  const latencyP50ByNodeClass = new Map<string, Map<string, number>>();
  const failureByNodeClass = new Map<string, Map<string, number>>();
  const failureBreakdownByNodeClass = new Map<string, Map<string, ErrorBreakdown>>();
  const truncatedCycleNodeIds = new Set<string>();

  designIndex.nodes.forEach((_entry, nodeId) => {
    classIds.forEach((classId) => {
      const result = walkNode(round, nodeId, classId, new Set());
      if (result.wasTruncatedByCycleGuard) truncatedCycleNodeIds.add(nodeId);

      record(latencyByNodeClass, nodeId, classId, result.latencyMs);
      record(latencySplitByNodeClass, nodeId, classId, result.breakdown);
      record(latencyP50ByNodeClass, nodeId, classId, result.latencyP50Ms);
      record(failureByNodeClass, nodeId, classId, result.failureRate);
      record(failureBreakdownByNodeClass, nodeId, classId, result.failureBreakdown);
    });
  });

  return {
    latencyByNodeClass,
    latencySplitByNodeClass,
    latencyP50ByNodeClass,
    failureByNodeClass,
    failureBreakdownByNodeClass,
    truncatedCycleNodeIds: [...truncatedCycleNodeIds],
  };
}

/**
 * One fixed-point step, `F(offered)`. Everything downstream of `offered` —
 * served, latency, failure and timeout rates, attempt multipliers — is
 * derived fresh within the round rather than carried from the last one, so
 * the fixed point stays well-defined over `offered` alone.
 *
 * The seam retries actually circulate through: each edge's contribution is
 * multiplied by `attemptMultiplier`, sourced from the TARGET's derived
 * failure rate this round. `attempts: 1` (the default when no `retry` is
 * set — invariant 3/6, never resolved from a registry default) makes the
 * multiplier exactly `1` for any failure rate, so a design with no retries
 * anywhere reproduces today's plain fan-out × share forwarding bit for bit.
 *
 * Shedding and retrying are two separate, stacked multipliers, not one
 * combined factor. Shedding happens once, at the SOURCE, baked into `served`
 * before an edge is even considered — admission control: "I refuse to try."
 * Retrying happens AT THE EDGE, on top of that already-shed value —
 * "I tried, it didn't land, I try again." Because a shedding node's own
 * failure rate feeds every caller's edge failure rate and therefore that
 * caller's own multiplier, a saturated node's rejections cause MORE retried
 * load to land back on it next round — the loop that makes cascading
 * failure and retry storms emergent rather than scripted.
 *
 * No branch on `edge.mode` here. Async edges get exactly the same
 * `attemptMultiplier` treatment as sync ones — a producer retrying a failed
 * publish is real load — sourced from `resolveRoundFacts`, which computes a
 * result for every node regardless of how (or whether) it's sync-reachable.
 * What keeps async edges out of the caller's latency and failure rate is
 * `DesignIndex.syncOutEdges` excluding them from the walk's own recursion,
 * not a check here.
 */
export function advanceRound(
  offered: ReadonlyMap<string, ClassRates>,
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, ClassRates>,
  classIds: readonly string[],
): Map<string, ClassRates> {
  const served = servedFrom(offered, designIndex);
  const { latencyByNodeClass, latencyP50ByNodeClass, failureByNodeClass } = resolveRoundFacts(
    designIndex,
    offered,
    served,
    classIds,
  );

  const next = new Map<string, ClassRates>(
    [...designIndex.nodes.keys()].map((nodeId) => [nodeId, new Map(entries.get(nodeId) ?? [])]),
  );

  designIndex.edges.forEach((edge) => {
    const sourceServed = served.get(edge.from.node);
    const target = next.get(edge.to.node);
    if (!sourceServed || !target) return;

    const sourceEntry = designIndex.nodes.get(edge.from.node);

    sourceServed.forEach((rate, classId) => {
      const base = edgeContribution(
        edge,
        classId,
        rate,
        sourceEntry?.component,
        sourceEntry?.resolved,
        designIndex.writeClassIds.has(classId),
      );
      if (base === 0) return;

      const target99 = latencyByNodeClass.get(edge.to.node)?.get(classId) ?? 0;
      const target50 = latencyP50ByNodeClass.get(edge.to.node)?.get(classId) ?? 0;
      const targetFailure = failureByNodeClass.get(edge.to.node)?.get(classId) ?? 0;
      const failure = edgeFailureRate(
        edge,
        classId,
        { p50Ms: target50, p99Ms: target99 },
        targetFailure,
      );
      const multiplier = attemptMultiplier(failure, attemptsFor(edge, classId));

      addRate(target, classId, base * multiplier);
    });
  });

  return next;
}
