import { forClass, forClassOr } from "./by-class";
import { type Capacity, capacityOf, queueingFactor } from "./capacity";
import { addRate, type ClassRates, edgeContribution, totalAt, totalOf } from "./class-rates";
import {
  attemptMultiplier,
  combineFailures,
  meanFromP99,
  residualFailure,
  timeoutRate,
} from "./failure";
import { resolveCapacity, type ResolvedCapacity } from "./resolve-capacity";

import type { ComponentDef, Edge, NodeInstance, RetryPolicy, Scene } from "../schema";

/**
 * One node, resolved once per `solve()` call rather than once per round.
 *
 * Before this, `propagate`'s `componentFor`/`resolvedFor`/`capacityFor`
 * closures each did `scene.nodes.find(...)` — O(V) — and `resolvedFor` ran
 * `resolveCapacity` fresh every call, even though a node's resolved capacity
 * never changes mid-solve. Called from inside a round that itself runs once
 * per node per edge, that was O(V²) per round before the per-round multiplier.
 */
export interface SceneIndexEntry {
  node: NodeInstance;
  component: ComponentDef | undefined;
  resolved: ResolvedCapacity;
  capacity: Capacity;
}

export interface SceneIndex {
  nodes: ReadonlyMap<string, SceneIndexEntry>;
  edges: readonly Edge[];
  /** Sync out-edges, grouped by source — the post-order walk's recursion set. */
  syncOutEdges: ReadonlyMap<string, readonly Edge[]>;
}

export function buildSceneIndex(
  scene: Scene,
  components: ReadonlyMap<string, ComponentDef>,
): SceneIndex {
  const nodes = new Map<string, SceneIndexEntry>(
    scene.nodes.map((node) => {
      const component = components.get(node.component);
      const resolved = resolveCapacity(node, component);
      const capacity = capacityOf(node, resolved);
      return [node.id, { node, component, resolved, capacity }];
    }),
  );

  const syncOutEdges = scene.edges
    .filter((edge) => edge.mode === "sync")
    .reduce((byNode, edge) => {
      byNode.set(edge.from.node, [...(byNode.get(edge.from.node) ?? []), edge]);
      return byNode;
    }, new Map<string, Edge[]>());

  return { nodes, edges: scene.edges, syncOutEdges };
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
 * Nothing caught it because nothing produced a dead node: `statusFor` has
 * returned `down` since Milestone 1 and had no caller until the counterfactual
 * in `engine/counterfactual.ts` gave it one. A declared-and-never-driven branch
 * agreeing with the rest of the model turns out to be a coincidence.
 *
 * `resolved.rpsPerReplica` is the discriminator, exactly as it is in
 * `statusFor` — whether this thing has a throughput limit at all is a property
 * of the component, not of how many copies are running.
 */
const servedFraction = (entry: SceneIndexEntry | undefined, offeredTotal: number): number => {
  if (!entry || entry.resolved.rpsPerReplica <= 0) return 1;

  const effectiveRps = entry.capacity.effectiveRps;
  if (effectiveRps <= 0) return 0;

  // The operating ceiling, not the physical one. `shedAbove` is described by
  // `CapacitySpec` as "utilisation at which it begins shedding rather than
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

  // Proportional: a node under pressure drops classes evenly rather than
  // choosing between them. Picking which class to sacrifice is a real feature
  // (priority shedding) and a different one.
  return offeredTotal > acceptedRps ? acceptedRps / offeredTotal : 1;
};

export const servedFrom = (
  offered: ReadonlyMap<string, ClassRates>,
  sceneIndex: SceneIndex,
): Map<string, ClassRates> =>
  new Map(
    [...offered.entries()].map(([nodeId, rates]) => {
      const fraction = servedFraction(sceneIndex.nodes.get(nodeId), totalOf(rates));

      return [nodeId, new Map([...rates].map(([id, rate]) => [id, rate * fraction]))] as const;
    }),
  );

export const attemptsFor = (edge: Edge, classId: string): number =>
  forClass<RetryPolicy>(edge.retry, classId)?.attempts ?? 1;

/**
 * The fraction of calls on this edge, for this class, that time out — derived
 * from the TARGET's total latency (its own work plus whatever is behind it),
 * because that is what the caller is actually waiting on.
 */
export const edgeTimeoutRate = (edge: Edge, classId: string, targetLatencyMs: number): number =>
  timeoutRate(meanFromP99(targetLatencyMs), forClass<number>(edge.timeoutMs, classId));

/** At least one of "this edge timed out" or "the target had already failed". */
export const edgeFailureRate = (
  edge: Edge,
  classId: string,
  targetLatencyMs: number,
  targetFailureRate: number,
): number => combineFailures(edgeTimeoutRate(edge, classId, targetLatencyMs), targetFailureRate);

interface WalkResult {
  latencyMs: number;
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
 * same one, or a scene's latency and its throughput would disagree about how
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
 * is the identity, so a scene with no fan-out is unaffected.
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
 * Latency stays class-blind by construction (every sync child's latency
 * counts toward `latencyMs`, `carries` or not) — `NodeState.latencyMs` has no
 * per-class counterpart in the schema, and giving it one here would break the
 * identity constraint the moment any edge uses `carries`, even without a
 * single retry or timeout anywhere in the scene. Failure rate DOES filter by
 * `carries`, because only the classes an edge actually carries can fail on
 * it. The two live in one recursive call and one memo table regardless,
 * because they are computed from the same walk of the same children — not
 * because they share a class dependency.
 *
 * Memoized on `(nodeId, classId)`, but only when the walk did not hit its own
 * cycle guard — caching a truncated result would make a cyclic scene's answer
 * depend on which path reached a node first, rather than being the same
 * regardless of path.
 *
 * Everything fixed for the whole round travels in `RoundWalk`, so the recursive
 * call carries only what actually varies down the graph: which node, which
 * class, and what is already on the stack.
 */
interface RoundWalk {
  sceneIndex: SceneIndex;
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
  const { sceneIndex, offered, served, memo } = round;

  const memoKey = `${nodeId} ${classId}`;
  const cached = memo.get(memoKey);
  if (cached) return cached;

  const entry = sceneIndex.nodes.get(nodeId);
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
      latencyP50Ms: ownP50,
      failureRate: ownFailureRate,
      wasTruncatedByCycleGuard: true,
    };
  }

  const seen = new Set(visiting).add(nodeId);
  // Each child's edge failure rate is computed once, up front, because both
  // halves of this node's answer need it: the wait, because it decides how many
  // attempts actually happen, and the residual, because it is what survives
  // them. Deriving it twice would let latency and failure disagree about how
  // often the same call failed.
  const children = (sceneIndex.syncOutEdges.get(nodeId) ?? []).map((edge) => {
    const result = walkNode(round, edge.to.node, classId, seen);
    return {
      edge,
      result,
      edgeFailure: edgeFailureRate(edge, classId, result.latencyMs, result.failureRate),
    };
  });

  // The slowest synchronous child decides the wait, per quantile. Which child
  // is slowest can differ between the two tracks, and taking each on its own
  // terms is the honest reading — a p50 path is not the p99 path scaled down.
  const waitOn = (latencyOfChild: (result: WalkResult) => number): number =>
    Math.max(
      0,
      ...children.map(({ edge, result, edgeFailure }) =>
        waitMsFor(edge, classId, latencyOfChild(result), edgeFailure),
      ),
    );

  const latencyMs = own + waitOn((result) => result.latencyMs);
  const latencyP50Ms = ownP50 + waitOn((result) => result.latencyP50Ms);

  const residuals = children
    .filter(({ edge }) => !edge.carries || edge.carries.includes(classId))
    .map(({ edge, edgeFailure }) => {
      const residual = residualFailure(edgeFailure, attemptsFor(edge, classId));
      const fanout = forClassOr<number>(edge.fanout, classId, 1);
      return fanoutAmplifiedFailure(residual, fanout);
    });

  const failureRate = combineFailures(ownFailureRate, ...residuals);
  const wasTruncatedByCycleGuard = children.some(({ result }) => result.wasTruncatedByCycleGuard);

  const walkResult: WalkResult = {
    latencyMs,
    latencyP50Ms,
    failureRate,
    wasTruncatedByCycleGuard,
  };
  if (!wasTruncatedByCycleGuard) memo.set(memoKey, walkResult);

  return walkResult;
}

export interface RoundFacts {
  latencyByNodeClass: Map<string, Map<string, number>>;
  /** The same walk on the registry's stated p50 — see `WalkResult`. */
  latencyP50ByNodeClass: Map<string, Map<string, number>>;
  failureByNodeClass: Map<string, Map<string, number>>;
  /**
   * Nodes whose walk, this round, was cut short by the cycle guard on the
   * way in — the signature of a genuine synchronous cycle. For each, every
   * `latencyMs` and `failureRate` the walk produced is a floor, not a
   * settled figure: the guard returns a node's own latency on re-entry
   * rather than walking its callees again, which under-reports latency,
   * therefore timeout rate, therefore retries — in exactly the topology
   * most likely to have a storm. Empty when the scene has no synchronous
   * cycle at all.
   */
  truncatedCycleNodeIds: readonly string[];
}

/** Writes into a node→class→number table, creating the inner map on first use. */
const record = (
  table: Map<string, Map<string, number>>,
  nodeId: string,
  classId: string,
  value: number,
): void => {
  const forNode = table.get(nodeId) ?? new Map<string, number>();
  forNode.set(classId, value);
  table.set(nodeId, forNode);
};

/** Every node, every class, walked once — the derived facts one round produces. */
export function resolveRoundFacts(
  sceneIndex: SceneIndex,
  offered: ReadonlyMap<string, ClassRates>,
  served: ReadonlyMap<string, ClassRates>,
  classIds: readonly string[],
): RoundFacts {
  const round: RoundWalk = { sceneIndex, offered, served, memo: new Map<string, WalkResult>() };
  const latencyByNodeClass = new Map<string, Map<string, number>>();
  const latencyP50ByNodeClass = new Map<string, Map<string, number>>();
  const failureByNodeClass = new Map<string, Map<string, number>>();
  const truncatedCycleNodeIds = new Set<string>();

  sceneIndex.nodes.forEach((_entry, nodeId) => {
    classIds.forEach((classId) => {
      const result = walkNode(round, nodeId, classId, new Set());
      if (result.wasTruncatedByCycleGuard) truncatedCycleNodeIds.add(nodeId);

      record(latencyByNodeClass, nodeId, classId, result.latencyMs);
      record(latencyP50ByNodeClass, nodeId, classId, result.latencyP50Ms);
      record(failureByNodeClass, nodeId, classId, result.failureRate);
    });
  });

  return {
    latencyByNodeClass,
    latencyP50ByNodeClass,
    failureByNodeClass,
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
 * multiplier exactly `1` for any failure rate, so a scene with no retries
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
 * `SceneIndex.syncOutEdges` excluding them from the walk's own recursion,
 * not a check here.
 */
export function advanceRound(
  offered: ReadonlyMap<string, ClassRates>,
  sceneIndex: SceneIndex,
  entries: ReadonlyMap<string, ClassRates>,
  classIds: readonly string[],
): Map<string, ClassRates> {
  const served = servedFrom(offered, sceneIndex);
  const { latencyByNodeClass, failureByNodeClass } = resolveRoundFacts(
    sceneIndex,
    offered,
    served,
    classIds,
  );

  const next = new Map<string, ClassRates>(
    [...sceneIndex.nodes.keys()].map((nodeId) => [nodeId, new Map(entries.get(nodeId) ?? [])]),
  );

  sceneIndex.edges.forEach((edge) => {
    const sourceServed = served.get(edge.from.node);
    const target = next.get(edge.to.node);
    if (!sourceServed || !target) return;

    const sourceEntry = sceneIndex.nodes.get(edge.from.node);

    sourceServed.forEach((rate, classId) => {
      const base = edgeContribution(
        edge,
        classId,
        rate,
        sourceEntry?.component,
        sourceEntry?.resolved,
      );
      if (base === 0) return;

      const targetLatency = latencyByNodeClass.get(edge.to.node)?.get(classId) ?? 0;
      const targetFailure = failureByNodeClass.get(edge.to.node)?.get(classId) ?? 0;
      const failure = edgeFailureRate(edge, classId, targetLatency, targetFailure);
      const multiplier = attemptMultiplier(failure, attemptsFor(edge, classId));

      addRate(target, classId, base * multiplier);
    });
  });

  return next;
}
