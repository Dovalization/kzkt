import { toSegmentEntryRates } from "../workload";
import {
  addSegmentRate,
  forSegmentOr,
  ratesAt,
  type SegmentRates,
  totalRate,
  totalRateAt,
} from "./by-segment";
import {
  attemptMultiplier,
  attenuateResidual,
  breakerOpenFraction,
  combineFailures,
  edgeAttempts,
  edgeContribution,
  edgeFailureRate,
  edgeReach,
  edgeRetryBudget,
  edgeWaitMs,
  fanoutAmplifiedFailure,
  maxOfN,
  residualFailure,
} from "./edge";
import {
  type Capacity,
  queueingFactor,
  resolveCapacity,
  type ResolvedCapacity,
  toCapacity,
} from "./node";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type {
  Divergence,
  ErrorBreakdown,
  LatencySplit,
  SolveInput,
  SolveStatus,
} from "kzkt/simulation/output";

/**
 * The whole graph, resolved and settled: `DesignIndex` (the design resolved
 * once per `solve()` call, plus admission control), the post-order walk that
 * derives one round's latency and failure rates, and the fixed-point
 * iteration that repeats the walk until load stops changing.
 *
 * What one edge does to a single call — retry arithmetic, the fitted latency
 * distribution, `edgeWaitMs`, `edgeReach`/`edgeContribution` — lives in
 * `edge.ts`. What one node is — capacity, `NodeState` shaping — lives in
 * `node.ts`. This file is what ties them together across the whole graph and
 * across rounds; `solve.ts` takes the `Flow` this produces and shapes it into
 * `SolveResult`.
 */

/**
 * One node, resolved once per `solve()` call rather than once per round.
 *
 * Before this, `propagate`'s closures each did `design.nodes.find(...)` —
 * O(V) — and re-ran `resolveCapacity` fresh every call, even though a node's
 * resolved capacity never changes mid-solve. Called from inside a round that
 * itself runs once per node per edge, that was O(V²) per round.
 */
export interface DesignIndexEntry {
  node: NodeInstance;
  component: ComponentDefinition | undefined;
  resolved: ResolvedCapacity;
  capacity: Capacity;
}

export interface DesignIndex {
  nodes: ReadonlyMap<string, DesignIndexEntry>;
  edges: readonly Edge[];
  /**
   * The post-order walk's recursion set, grouped by source: every edge
   * eligible to set the CALLER's wait — every `sync` edge, plus an `async`
   * edge whose `awaited` is set. Named for what it feeds: `walkNode`'s nodeP99
   * local `waitOn` reads its children from exactly this set. Load never
   * reads it; `advanceRound` walks `edges` directly.
   */
  waitEligibleEdges: ReadonlyMap<string, readonly Edge[]>;
  /**
   * The one thing here that comes from the workload rather than the design.
   *
   * It rides along because every consumer of it already holds this index and
   * would otherwise need the workload threaded beside it — a second parameter
   * following the first through the walk, the round and the edge readings, to
   * answer one question. Ids only, so no language-layer field reaches the
   * solver (invariant 10).
   */
  writeSegmentIds: ReadonlySet<string>;
}

export function buildDesignIndex(
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  writeSegmentIds: ReadonlySet<string>,
): DesignIndex {
  const nodes = new Map<string, DesignIndexEntry>(
    design.nodes.map((node) => {
      const component = components.get(node.component);
      const resolved = resolveCapacity(node, component);
      const capacity = toCapacity(node, resolved);
      return [node.id, { node, component, resolved, capacity }];
    }),
  );

  const waitEligibleEdges = design.edges
    .filter((edge) => edge.mode === "sync" || edge.awaited === true)
    .reduce((byNode, edge) => {
      byNode.set(edge.from.node, [...(byNode.get(edge.from.node) ?? []), edge]);
      return byNode;
    }, new Map<string, Edge[]>());

  return { nodes, edges: design.edges, waitEligibleEdges, writeSegmentIds };
}

/**
 * How much of what arrived actually gets served.
 *
 * Two zeroes that mean opposite things, and conflating them was a real bug.
 * `Capacity.effectiveRps` is `0` both for a client — which declares no
 * `rpsPerReplica` and is a traffic source rather than a server — and for a node
 * that declares capacity but has been scaled to zero replicas. The original
 * guard was `effectiveRps > 0`, which read both as "no ceiling" and served
 * everything, so a node the solver reported as `down` passed 100% of its load
 * with no errors.
 *
 * Nothing caught it because nothing produced a dead node: `toStatus` has
 * returned `down` since Milestone 1 and had no caller until the `withNodeDown`
 * counterfactual (`blast-radius.tsx`) gave it one. A declared-and-never-driven
 * branch agreeing with the rest of the model turns out to be a coincidence.
 *
 * `resolved.rpsPerReplica` is the discriminator, exactly as it is in
 * `toStatus` — whether this thing has a throughput limit at all is a property
 * of the component, not of how many copies are running.
 */
const servedFraction = (entry: DesignIndexEntry | undefined, offeredTotal: number): number => {
  if (!entry || entry.resolved.rpsPerReplica <= 0) return 1;

  const effectiveRps = entry.capacity.effectiveRps;
  if (effectiveRps <= 0) return 0;

  // The operating ceiling, not the physical one. `shedAbove` is described by
  // `DeclaredCapacity` as "utilisation at which it begins shedding rather than
  // queueing" — a behavioural claim, and until now nothing behaved: a store
  // declaring `shedAbove: 0.9` reported `shedding` from 90% while serving
  // every request, so the word on the board meant nothing.
  //
  // A load shedder refuses work BEFORE saturation, on purpose, to keep latency
  // bounded and the queue finite. So the rate it will accept is its shed
  // threshold, and offering more than that gets the excess refused rather than
  // queued. `shedAbove` defaults to 1, which is exactly the old behaviour —
  // shedding only once capacity is genuinely gone.
  const acceptedRps = effectiveRps * entry.resolved.shedAbove;

  // Proportional: a node under pressure drops segments evenly rather than
  // choosing between them. Picking which segment to sacrifice is a real
  // feature (priority shedding) and a different one.
  return offeredTotal > acceptedRps ? acceptedRps / offeredTotal : 1;
};

export const servedRates = (
  offered: ReadonlyMap<string, SegmentRates>,
  designIndex: DesignIndex,
): Map<string, SegmentRates> =>
  new Map(
    [...offered.entries()].map(([nodeId, rates]) => {
      const fraction = servedFraction(designIndex.nodes.get(nodeId), totalRate(rates));

      return [nodeId, new Map([...rates].map(([id, rate]) => [id, rate * fraction]))] as const;
    }),
  );

/**
 * Where each segment enters, and at what rate.
 *
 * A share scales with the traffic slider and an absolute rate does not, which
 * is the correct behaviour rather than a simplification: turning up user
 * traffic does not speed up your nightly batch job. That rule lives in
 * `../workload` because the reading above the canvas quotes the same
 * numbers; this only groups them by the node they arrive at.
 */
export const entryRates = (input: SolveInput): Map<string, SegmentRates> => {
  const entries = new Map<string, SegmentRates>();

  toSegmentEntryRates(input.workload, input.trafficFactor ?? 1).forEach((entry) => {
    const atSource = entries.get(entry.source) ?? new Map<string, number>();
    addSegmentRate(atSource, entry.segmentId, entry.rps);
    entries.set(entry.source, atSource);
  });

  return entries;
};

/** Every traffic segment id the workload declares, in declaration order. */
export const toSegmentIds = (input: SolveInput): readonly string[] =>
  input.workload.segments.map((each) => each.id);

/**
 * One node, for one segment, in one round: its nodeP99 latency and failure rate,
 * folded together with the downstream services it waits on.
 *
 * A node's failure rate is the LAST thing computed at it, not the first —
 * `edgeTimeoutRate` needs only the target's latency, `edgeFailureRate` needs
 * that plus the target's nodeP99 failure rate, and `residualFailure` feeds the
 * CALLER's failure rate one level up. Latency and failure are computed
 * together in one post-order walk (children before parent) because at each
 * node both are pure functions of children already final — sequencing them
 * as two separate walks would need a second pass with a circular dependency
 * between them.
 *
 * Latency is per-segment, matching the schema: `carries` zeroes an edge's
 * reach when a segment does not use it, and `timeoutMs`/`retry`/`fanout` are
 * all `BySegment`, so two segments can walk different waits through the
 * same node. `NodeState.latencyMs` still shows one number — the worst
 * segment's, taken in `solve.ts` — because the board has one line, not
 * because the walk is segment-blind.
 *
 * Memoized on `(nodeId, segmentId)`, but only when the walk did not hit its nodeP99
 * cycle guard — caching a truncated result would make a cyclic design's answer
 * depend on which path reached a node first, rather than being the same
 * regardless of path.
 *
 * Everything fixed for the whole round travels in `RoundWalk`, so the recursive
 * call carries only what actually varies down the graph: which node, which
 * segment, and what is already on the stack.
 */
interface WalkResult {
  latencyMs: number;
  /**
   * Where `latencyMs` went, and it SUMS to `latencyMs` by construction rather
   * than by a reconciliation step — every term is one of the two already on the
   * line that computes it.
   *
   * Emitted because "343ms" alone cannot answer the question a reader actually
   * has, which is whether this node is slow or merely WAITING on something slow.
   * A client with no service time of its nodeP99 reads 100% downstream, which is the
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

interface RoundWalk {
  designIndex: DesignIndex;
  offered: ReadonlyMap<string, SegmentRates>;
  served: ReadonlyMap<string, SegmentRates>;
  /** Shared across every node and segment in the round; see the note above. */
  memo: Map<string, WalkResult>;
}

function walkNode(
  round: RoundWalk,
  nodeId: string,
  segmentId: string,
  visiting: ReadonlySet<string>,
): WalkResult {
  const { designIndex, offered, served, memo } = round;

  const memoKey = `${nodeId} ${segmentId}`;
  const cached = memo.get(memoKey);
  if (cached) return cached;

  const entry = designIndex.nodes.get(nodeId);
  const offeredTotal = totalRateAt(offered, nodeId);
  const servedTotal = totalRateAt(served, nodeId);

  // The SERVED rate sets the operating point, not the offered one. A shedder
  // refuses work before saturation precisely so the requests it accepts see a
  // bounded queue — `servedFraction`'s nodeP99 rationale — and dividing offered by
  // capacity here meant the survivors were charged the full clamp anyway, as
  // if the admission control they paid for did nothing. Served can never
  // exceed `effectiveRps × shedAbove`, so the congestion a shedding node shows
  // plateaus at its nodeP99 declared threshold with no extra clamp: 10× for a 0.9,
  // 20× for a 0.95, and the old behaviour exactly for a `shedAbove: 1` node,
  // whose served rate runs all the way to capacity.
  const utilisation =
    entry && entry.capacity.effectiveRps > 0 ? servedTotal / entry.capacity.effectiveRps : 0;
  // Both quantiles inflate by the same queueing factor, which is exact rather
  // than convenient: M/M/1 sojourn time is exponential, so a queue stretches
  // every quantile of it by 1/(1-ρ) — not just the mean, and not just the tail.
  const congestion = queueingFactor(utilisation);

  // A bounded queue cannot hold more wait than its nodeP99 drain time. At the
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

  const serviceP99 = entry?.resolved.serviceTimeMs.p99 ?? 0;
  const serviceP50 = entry?.resolved.serviceTimeMs.p50 ?? 0;
  const nodeP99 = Math.min(serviceP99 * congestion, serviceP99 + drainMs);
  const nodeP50 = Math.min(serviceP50 * congestion, serviceP50 + drainMs);

  const shedRate = offeredTotal > 0 ? Math.max(0, offeredTotal - servedTotal) / offeredTotal : 0;
  const nodeFailureRate = combineFailures(entry?.resolved.baseErrorRate ?? 0, shedRate);

  if (visiting.has(nodeId)) {
    return {
      latencyMs: nodeP99,
      // No downstream term: the guard is what stops us walking downstream, so
      // charging any wait to them here would be inventing a number.
      breakdown: { serviceMs: serviceP99, queueingMs: nodeP99 - serviceP99, downstreamMs: 0 },
      latencyP50Ms: nodeP50,
      failureRate: nodeFailureRate,
      failureBreakdown: { nodeRate: nodeFailureRate, inheritedRate: 0, breakerRejectedRate: 0 },
      wasTruncatedByCycleGuard: true,
    };
  }

  const seen = new Set(visiting).add(nodeId);

  // Each child's edge failure rate is computed once, up front, because both
  // halves of this node's answer need it: the wait, because it decides how many
  // attempts actually happen, and the residual, because it is what survives
  // them. Deriving it twice would let latency and failure disagree about how
  // often the same call failed.
  const children = (designIndex.waitEligibleEdges.get(nodeId) ?? []).map((edge) => {
    const result = walkNode(round, edge.to.node, segmentId, seen);
    return {
      edge,
      // What fraction of this node's requests, for this segment, actually make
      // the call down this edge: the node's nodeP99 forwarded fraction (a cache
      // sends only its misses), times the edge's share, and zero outright when
      // `carries` excludes the segment. One number drives both halves below,
      // because the wait a request might suffer and the failure it might
      // inherit are both conditional on the same event — the request actually
      // going down the edge.
      reach: edgeReach(
        edge,
        segmentId,
        entry?.component,
        entry?.resolved,
        designIndex.writeSegmentIds.has(segmentId),
      ),
      result,
      edgeFailure: edgeFailureRate(
        edge,
        segmentId,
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
  // target's latency is widened through `maxOfN` — its nodeP99 two walked
  // quantiles, requantiled at q^(1/N) — before the timeout truncates it.
  // The timeout side stays per call, deliberately: each of the N calls races
  // the timeout on its nodeP99, and what fan-out multiplies about FAILURE is
  // already `fanoutAmplifiedFailure`'s to say.
  const waitOn = (q: number): number =>
    Math.max(
      0,
      ...children
        .filter(({ reach }) => reach > 1 - q)
        .map(({ edge, result, edgeFailure }) => {
          const fanout = forSegmentOr<number>(edge.fanout, segmentId, 1);
          const widened = maxOfN(result.latencyP50Ms, result.latencyMs, q, fanout);
          return edgeWaitMs(edge, segmentId, widened, edgeFailure);
        }),
    );

  const downstreamMs = waitOn(0.99);
  const latencyMs = nodeP99 + downstreamMs;
  const latencyP50Ms = nodeP50 + waitOn(0.5);

  const residuals = children.map(({ edge, reach, edgeFailure }) => {
    if (reach <= 0) return 0;

    // A declared breaker's nodeP99 guaranteed rejection is combined in BEFORE
    // `attenuateResidual`, so a fallback declared alongside it also catches
    // what the breaker itself rejects. `combineFailures` reads as "two
    // independent chances the same attempt fails", but its algebra —
    // `f + r − fr` — is exactly "certain failure with probability f, else r"
    // too: conditioning on whether the breaker rejected the call collapses to
    // the same expression either way, so this is not a coincidental reuse.
    const residual = attenuateResidual(
      combineFailures(
        breakerOpenFraction(edge),
        residualFailure(
          edgeFailure,
          edgeAttempts(edge, segmentId),
          edgeRetryBudget(edge, segmentId),
        ),
      ),
      edge.fallback,
    );
    const fanout = forSegmentOr<number>(edge.fanout, segmentId, 1);
    // Weighted by reach — law of total probability, since only the requests
    // that made the call can inherit its failure. This is the line that stops
    // a dead store failing the 85% of reads its cache never sent there.
    return reach * fanoutAmplifiedFailure(residual, fanout);
  });

  // The SAME shape as `residuals` above, isolating just the breaker's nodeP99
  // guaranteed-fail share — `ErrorBreakdown.breakerRejectedRate`'s working. No
  // `fanoutAmplifiedFailure` here: a breaker gates the logical request once,
  // not each of its fanned-out calls independently, so the probability this
  // request was rejected does not compound with fan-out the way a genuine
  // per-call failure does.
  const breakerResiduals = children.map(({ edge, reach }) => {
    const openFraction = breakerOpenFraction(edge);
    if (reach <= 0 || openFraction <= 0) return 0;

    return reach * attenuateResidual(openFraction, edge.fallback);
  });

  // Nested rather than spread directly, so `failureBreakdown` and `failureRate` cannot drift.
  const inheritedFailureRate = combineFailures(...residuals);
  const failureRate = combineFailures(nodeFailureRate, inheritedFailureRate);
  const wasTruncatedByCycleGuard = children.some(({ result }) => result.wasTruncatedByCycleGuard);

  const walkResult: WalkResult = {
    latencyMs,
    breakdown: { serviceMs: serviceP99, queueingMs: nodeP99 - serviceP99, downstreamMs },
    latencyP50Ms,
    failureRate,
    failureBreakdown: {
      nodeRate: nodeFailureRate,
      inheritedRate: inheritedFailureRate,
      breakerRejectedRate: combineFailures(...breakerResiduals),
    },
    wasTruncatedByCycleGuard,
  };
  if (!wasTruncatedByCycleGuard) memo.set(memoKey, walkResult);

  return walkResult;
}

export interface RoundFacts {
  latencyByNodeSegment: Map<string, Map<string, number>>;
  /**
   * Per node per segment, so the split shown beside a node's `latencyMs`
   * comes from the SAME segment that produced it. Collapsing to the worst
   * segment here instead would let one segment's total carry another's
   * attribution.
   */
  latencySplitByNodeSegment: Map<string, Map<string, LatencySplit>>;
  /** The same walk on the registry's stated p50 — see `WalkResult`. */
  latencyP50ByNodeSegment: Map<string, Map<string, number>>;
  failureByNodeSegment: Map<string, Map<string, number>>;
  /** Per node per segment, same reasoning as `latencySplitByNodeSegment`. */
  failureBreakdownByNodeSegment: Map<string, Map<string, ErrorBreakdown>>;
  /**
   * Nodes whose walk, this round, was cut short by the cycle guard — the
   * signature of a genuine synchronous cycle. `latencyMs`/`failureRate` for
   * these are a floor, not settled: the guard skips re-walking downstream on
   * re-entry, under-reporting latency and therefore retries — in exactly the
   * topology most likely to have a storm.
   */
  truncatedCycleNodeIds: readonly string[];
}

/** Writes into a node→segment→value table, creating the inner map on first use. */
const record = <T>(
  table: Map<string, Map<string, T>>,
  nodeId: string,
  segmentId: string,
  value: T,
): void => {
  const forNode = table.get(nodeId) ?? new Map<string, T>();
  forNode.set(segmentId, value);
  table.set(nodeId, forNode);
};

/** Every node, every segment, walked once — the derived facts one round produces. */
export function resolveRoundFacts(
  designIndex: DesignIndex,
  offered: ReadonlyMap<string, SegmentRates>,
  served: ReadonlyMap<string, SegmentRates>,
  segmentIds: readonly string[],
): RoundFacts {
  const round: RoundWalk = { designIndex, offered, served, memo: new Map<string, WalkResult>() };
  const latencyByNodeSegment = new Map<string, Map<string, number>>();
  const latencySplitByNodeSegment = new Map<string, Map<string, LatencySplit>>();
  const latencyP50ByNodeSegment = new Map<string, Map<string, number>>();
  const failureByNodeSegment = new Map<string, Map<string, number>>();
  const failureBreakdownByNodeSegment = new Map<string, Map<string, ErrorBreakdown>>();
  const truncatedCycleNodeIds = new Set<string>();

  designIndex.nodes.forEach((_entry, nodeId) => {
    segmentIds.forEach((segmentId) => {
      const result = walkNode(round, nodeId, segmentId, new Set());
      if (result.wasTruncatedByCycleGuard) truncatedCycleNodeIds.add(nodeId);

      record(latencyByNodeSegment, nodeId, segmentId, result.latencyMs);
      record(latencySplitByNodeSegment, nodeId, segmentId, result.breakdown);
      record(latencyP50ByNodeSegment, nodeId, segmentId, result.latencyP50Ms);
      record(failureByNodeSegment, nodeId, segmentId, result.failureRate);
      record(failureBreakdownByNodeSegment, nodeId, segmentId, result.failureBreakdown);
    });
  });

  return {
    latencyByNodeSegment,
    latencySplitByNodeSegment,
    latencyP50ByNodeSegment,
    failureByNodeSegment,
    failureBreakdownByNodeSegment,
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
 * "I tried, it didn't land, I try again." Because a shedding node's nodeP99
 * failure rate feeds every caller's edge failure rate and therefore that
 * caller's nodeP99 multiplier, a saturated node's rejections cause MORE retried
 * load to land back on it next round — the loop that makes cascading
 * failure and retry storms emergent rather than scripted.
 *
 * No branch on `edge.mode` here. Async edges get exactly the same
 * `attemptMultiplier` treatment as sync ones — a producer retrying a failed
 * publish is real load — sourced from `resolveRoundFacts`, which computes a
 * result for every node regardless of how (or whether) it's walk-reachable.
 * What keeps an UNAWAITED async edge out of the caller's latency and failure
 * rate is `DesignIndex.waitEligibleEdges` excluding it from the walk's nodeP99
 * recursion, not a check here. `awaited: true` puts it back in that set —
 * see `Edge.awaited` — and this function needs no change to honour that,
 * because it was never looking at `mode` to begin with.
 */
export function advanceRound(
  offered: ReadonlyMap<string, SegmentRates>,
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, SegmentRates>,
  segmentIds: readonly string[],
): Map<string, SegmentRates> {
  const served = servedRates(offered, designIndex);
  const { latencyByNodeSegment, latencyP50ByNodeSegment, failureByNodeSegment } = resolveRoundFacts(
    designIndex,
    offered,
    served,
    segmentIds,
  );

  const next = new Map<string, SegmentRates>(
    [...designIndex.nodes.keys()].map((nodeId) => [nodeId, new Map(entries.get(nodeId) ?? [])]),
  );

  designIndex.edges.forEach((edge) => {
    const sourceServed = served.get(edge.from.node);
    const target = next.get(edge.to.node);
    if (!sourceServed || !target) return;

    const sourceEntry = designIndex.nodes.get(edge.from.node);

    sourceServed.forEach((rate, segmentId) => {
      const base = edgeContribution(
        edge,
        segmentId,
        rate,
        sourceEntry?.component,
        sourceEntry?.resolved,
        designIndex.writeSegmentIds.has(segmentId),
      );
      if (base === 0) return;

      const target99 = latencyByNodeSegment.get(edge.to.node)?.get(segmentId) ?? 0;
      const target50 = latencyP50ByNodeSegment.get(edge.to.node)?.get(segmentId) ?? 0;
      const targetFailure = failureByNodeSegment.get(edge.to.node)?.get(segmentId) ?? 0;
      const failure = edgeFailureRate(
        edge,
        segmentId,
        { p50Ms: target50, p99Ms: target99 },
        targetFailure,
      );
      const multiplier = attemptMultiplier(
        failure,
        edgeAttempts(edge, segmentId),
        edgeRetryBudget(edge, segmentId),
      );

      addSegmentRate(target, segmentId, base * multiplier);
    });
  });

  return next;
}

/**
 * Load propagates until it stops changing, rather than in one topological
 * sweep.
 *
 * A sweep needs a DAG, and nothing stops someone drawing a cycle — a retry
 * loop, a service calling back into its caller. Iterating handles both: an
 * acyclic graph settles in as many rounds as it is deep, and a cyclic one
 * either settles or does not. Not settling is not an error. It is reported as
 * a finding rather than thrown.
 *
 * Graph depth plus a geometric tail near criticality — the docs estimate
 * ~50, and 64 costs nothing against a loop that always settled well inside
 * the old cap of 24.
 */
const MAX_ITERATIONS = 64;

/**
 * Relative and per-segment rather than absolute and segment-blind, over the
 * union of both rounds' segment keys. `0.0001` is chosen so its crossover
 * against the old flat `0.5` sits at exactly 5,000 rps — tighter below that,
 * looser above it, which is the tradeoff `tests/solver-parity.test.ts` exists
 * to check. The floor exists only so the check stays finite near zero
 * traffic; at this magnitude it never binds inside the fixture range.
 *
 * Tested against the UNDAMPED next round — the residual `F(x) − x` — never
 * the damped step. A damped step is the residual times α, so testing it
 * quietly loosens ε by 1/α exactly when damping is active: at the 0.125
 * floor, a solve could declare itself settled while still 8ε from the fixed
 * point. Measured on the residual, ε means the same thing damped or not,
 * and with α = 1 the two tests are bit-identical.
 */
const RELATIVE_CONVERGENCE_EPSILON = 0.0001;
const CONVERGENCE_FLOOR_RPS = 0.001;

const hasConverged = (
  before: ReadonlyMap<string, SegmentRates>,
  after: ReadonlyMap<string, SegmentRates>,
  nodeIds: readonly string[],
): boolean =>
  nodeIds.every((nodeId) => {
    const beforeRates = before.get(nodeId) ?? new Map<string, number>();
    const afterRates = after.get(nodeId) ?? new Map<string, number>();
    const segmentIds = new Set([...beforeRates.keys(), ...afterRates.keys()]);

    return [...segmentIds].every((segmentId) => {
      const beforeValue = beforeRates.get(segmentId) ?? 0;
      const afterValue = afterRates.get(segmentId) ?? 0;
      return (
        Math.abs(afterValue - beforeValue) / Math.max(beforeValue, CONVERGENCE_FLOOR_RPS) <
        RELATIVE_CONVERGENCE_EPSILON
      );
    });
  });

/**
 * Damping state, threaded through the recursion so detection history and the
 * current factor ride along without growing `settle`'s parameter list.
 *
 * `alpha` starts at 1 (no damping) and only ever ratchets down. Every
 * feedback signal in this model is a function of node totals and every stage
 * is non-decreasing, so started from the minimum state a design that never
 * oscillates reaches a non-decreasing, convergent sequence on its nodeP99 —
 * damping exists only for the one non-monotonicity this model has:
 * per-segment `fanout`/`share`/`carries` combined with proportional
 * shedding, where one segment's growth can push another's served share down
 * enough that a downstream total falls while an upstream one rises.
 */
interface SettleState {
  readonly alpha: number;
  readonly previousDelta: ReadonlyMap<string, SegmentRates> | undefined;
}

const INITIAL_SETTLE_STATE: SettleState = { alpha: 1, previousDelta: undefined };

/**
 * A sign flip in any node's, for any segment's, round-over-round delta.
 *
 * Per segment rather than on node totals, because the model's one
 * oscillation source IS per-segment — share/`carries`/fan-out against
 * proportional shedding — and that mechanism can flip two segments in
 * antiphase while their node's total holds perfectly flat. Watching totals
 * would let exactly the oscillation damping exists for walk past the
 * detector, and the cap would then misreport it as `unfinished` rather than
 * `oscillating`.
 */
export const isOscillating = (
  previous: ReadonlyMap<string, SegmentRates> | undefined,
  current: ReadonlyMap<string, SegmentRates>,
): boolean =>
  previous !== undefined &&
  [...current].some(([nodeId, deltas]) =>
    [...deltas].some(([segmentId, delta]) => {
      const previousValue = previous.get(nodeId)?.get(segmentId) ?? 0;
      return previousValue !== 0 && delta !== 0 && Math.sign(delta) !== Math.sign(previousValue);
    }),
  );

/**
 * `0.5` is the right first value for a reason worth stating: the damped
 * eigenvalue is `1 + α(λ−1)`, a clean period-2 alternation is `λ = −1`, and
 * `α = 0.5` maps that to exactly 0. Halves again on persistent oscillation,
 * floored at `0.125` so damping can never fully stall the iteration.
 */
const nextAlpha = (current: number, oscillating: boolean): number =>
  oscillating ? Math.max(0.125, current === 1 ? 0.5 : current / 2) : current;

const toUndampedDelta = (
  offered: ReadonlyMap<string, SegmentRates>,
  undamped: ReadonlyMap<string, SegmentRates>,
  nodeIds: readonly string[],
): Map<string, SegmentRates> =>
  new Map(
    nodeIds.map((nodeId) => {
      const before = ratesAt(offered, nodeId);
      const after = ratesAt(undamped, nodeId);
      const segmentIds = new Set([...before.keys(), ...after.keys()]);

      return [
        nodeId,
        new Map(
          [...segmentIds].map((segmentId) => [
            segmentId,
            (after.get(segmentId) ?? 0) - (before.get(segmentId) ?? 0),
          ]),
        ),
      ] as const;
    }),
  );

/**
 * `offered + α(F(offered) − offered)`, elementwise over every node and segment.
 *
 * The `α === 1` fast path in `settle` below — using `undamped` directly rather
 * than routing it through this arithmetic — is load-bearing, not a style
 * choice: `before + 1×(after−before)` is not always bit-identical to `after`
 * in floating point, so without that branch a design that never oscillates
 * could still drift in its last digit from the damping algebra alone,
 * breaking parity silently.
 */
const applyDamping = (
  offered: ReadonlyMap<string, SegmentRates>,
  undamped: ReadonlyMap<string, SegmentRates>,
  alpha: number,
  nodeIds: readonly string[],
  segmentIds: readonly string[],
): Map<string, SegmentRates> =>
  new Map(
    nodeIds.map((nodeId) => {
      const before = offered.get(nodeId) ?? new Map<string, number>();
      const after = undamped.get(nodeId) ?? new Map<string, number>();
      const damped: SegmentRates = new Map(
        segmentIds.map((segmentId) => {
          const beforeValue = before.get(segmentId) ?? 0;
          const afterValue = after.get(segmentId) ?? 0;
          return [segmentId, beforeValue + alpha * (afterValue - beforeValue)];
        }),
      );
      return [nodeId, damped] as const;
    }),
  );

/**
 * How much the total offered load is still moving, round over round, as a
 * fraction of the total itself — the signal that tells a stalled iteration
 * apart from a merely slow one.
 */
const GROWTH_THRESHOLD_RATIO = 0.01;

/**
 * Which of the three ways an iteration can fail to settle within budget.
 *
 * `alpha < 1` first: damping only ever engages on a detected sign flip, so if
 * it is still active at the cap the iteration was oscillating, whether or not
 * it also happens to be trending in one direction. Otherwise, compare the
 * final round's movement against the current total — still growing by more
 * than `GROWTH_THRESHOLD_RATIO` is `growing`; anything smaller is `unfinished`,
 * a design that is basically flat but has not yet crossed the (deliberately
 * strict) relative-epsilon threshold.
 */
export const classifyStalledOutcome = (
  alpha: number,
  offered: ReadonlyMap<string, SegmentRates>,
  previousDelta: ReadonlyMap<string, SegmentRates> | undefined,
  nodeIds: readonly string[],
): Exclude<SolveStatus, "settled"> => {
  if (alpha < 1) return "oscillating";

  const totalFromfered = nodeIds.reduce((sum, nodeId) => sum + totalRateAt(offered, nodeId), 0);
  // Net per node — the growth question is about load still arriving, and a
  // per-segment rebalance that cancels within a node is not growth.
  const totalDelta = previousDelta
    ? [...previousDelta.values()].reduce((sum, deltas) => sum + Math.abs(totalRate(deltas)), 0)
    : 0;

  return totalFromfered > 0 && totalDelta / totalFromfered > GROWTH_THRESHOLD_RATIO
    ? "growing"
    : "unfinished";
};

/**
 * The highest-scoring node, or nothing when none scores above zero.
 *
 * Absence is `undefined` rather than a `{ nodeId: "" }` sentinel: an empty id
 * reads as a node, and the "did anything win" test then hides inside a falsy
 * string check that a real id could in principle fail.
 */
const highestScoring = (
  nodeIds: readonly string[],
  score: (nodeId: string) => number,
): { nodeId: string; score: number } | undefined =>
  nodeIds.reduce<{ nodeId: string; score: number } | undefined>((best, nodeId) => {
    const value = score(nodeId);
    if (value <= 0) return best;
    return best && best.score >= value ? best : { nodeId, score: value };
  }, undefined);

/**
 * The worst node to name when the iteration did not settle.
 *
 * Furthest past its nodeP99 ceiling, when any node has one. That measure reads `0`
 * for every capacity-less node, so a cycle where NOTHING declares a ceiling —
 * the design that most often reaches this function — scores zero everywhere and
 * picks nobody; the finding used to ship naming no node at all. The fallback
 * closes that with the only signal such a design has: the node carrying the most
 * load, and how fast that load is still moving.
 *
 * The two answers are different quantities, so `Divergence` is a union and each
 * arm names its nodeP99. See the note there.
 */
export const divergenceAt = (
  designIndex: DesignIndex,
  offered: ReadonlyMap<string, SegmentRates>,
  previousDelta: ReadonlyMap<string, SegmentRates> | undefined,
): Divergence | undefined => {
  const nodeIds = [...designIndex.nodes.keys()];

  const mostOverCapacity = highestScoring(nodeIds, (nodeId) => {
    const capacity = designIndex.nodes.get(nodeId)?.capacity;
    if (!capacity || capacity.effectiveRps <= 0) return 0;
    return totalRateAt(offered, nodeId) / capacity.effectiveRps;
  });

  if (mostOverCapacity) {
    return {
      kind: "over-capacity",
      nodeId: mostOverCapacity.nodeId,
      utilisation: mostOverCapacity.score,
    };
  }

  const busiest = highestScoring(nodeIds, (nodeId) => totalRateAt(offered, nodeId));
  if (!busiest) return undefined;

  // `busiest.score` is its offered total, positive by construction — so this
  // needs no divide-by-zero guard.
  const movedThisRound = previousDelta ? Math.abs(totalRateAt(previousDelta, busiest.nodeId)) : 0;

  return {
    kind: "growth-per-round",
    nodeId: busiest.nodeId,
    growthPerRound: movedThisRound / busiest.score,
  };
};

/**
 * Where the iteration stopped, and why. All `settle` can answer on its nodeP99:
 * everything derived FROM the fixed point — served rates, latency, failure —
 * is walked once afterwards, by `propagate`.
 */
export interface Settled {
  offered: Map<string, SegmentRates>;
  iterations: number;
  outcome: SolveStatus;
  /** Which node to blame, and in what sense. Absent when it settled. */
  divergence?: Divergence;
}

/** The fixed point, plus everything derived from it in one post-settle walk. */
export interface Flow extends Settled {
  served: Map<string, SegmentRates>;
  latencyByNodeSegment: Map<string, Map<string, number>>;
  latencySplitByNodeSegment: Map<string, Map<string, LatencySplit>>;
  latencyP50ByNodeSegment: Map<string, Map<string, number>>;
  failureByNodeSegment: Map<string, Map<string, number>>;
  failureBreakdownByNodeSegment: Map<string, Map<string, ErrorBreakdown>>;
  truncatedCycleNodeIds: readonly string[];
}

const settle = (
  designIndex: DesignIndex,
  entries: Map<string, SegmentRates>,
  segmentIds: readonly string[],
  offered: Map<string, SegmentRates>,
  iteration: number,
  state: SettleState,
): Settled => {
  const nodeIds = [...designIndex.nodes.keys()];

  if (iteration >= MAX_ITERATIONS) {
    const outcome = classifyStalledOutcome(state.alpha, offered, state.previousDelta, nodeIds);
    const divergence = divergenceAt(designIndex, offered, state.previousDelta);

    return {
      offered,
      iterations: iteration,
      outcome,
      ...(divergence ? { divergence } : {}),
    };
  }

  const undamped = advanceRound(offered, designIndex, entries, segmentIds);
  const undampedDelta = toUndampedDelta(offered, undamped, nodeIds);
  const wasOscillating = isOscillating(state.previousDelta, undampedDelta);
  const alpha = nextAlpha(state.alpha, wasOscillating);
  const next = alpha === 1 ? undamped : applyDamping(offered, undamped, alpha, nodeIds, segmentIds);

  // Converged means the RESIDUAL is small — offered against F(offered), not
  // against the damped step. See the note on the epsilon above.
  return hasConverged(offered, undamped, nodeIds)
    ? { offered: next, iterations: iteration + 1, outcome: "settled" }
    : settle(designIndex, entries, segmentIds, next, iteration + 1, {
        alpha,
        previousDelta: undampedDelta,
      });
};

export function propagate(
  designIndex: DesignIndex,
  entries: Map<string, SegmentRates>,
  segmentIds: readonly string[],
): Flow {
  const start = new Map<string, SegmentRates>(
    [...designIndex.nodes.keys()].map((nodeId) => [nodeId, new Map(entries.get(nodeId) ?? [])]),
  );

  const result = settle(designIndex, entries, segmentIds, start, 0, INITIAL_SETTLE_STATE);
  const served = servedRates(result.offered, designIndex);
  const {
    latencyByNodeSegment,
    latencySplitByNodeSegment,
    latencyP50ByNodeSegment,
    failureByNodeSegment,
    failureBreakdownByNodeSegment,
    truncatedCycleNodeIds,
  } = resolveRoundFacts(designIndex, result.offered, served, segmentIds);

  return {
    ...result,
    served,
    latencyByNodeSegment,
    latencySplitByNodeSegment,
    latencyP50ByNodeSegment,
    failureByNodeSegment,
    failureBreakdownByNodeSegment,
    truncatedCycleNodeIds,
  };
}
