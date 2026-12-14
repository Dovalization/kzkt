import { findParamKeyFor } from "kzkt/registry/component";
import { solve } from "kzkt/simulation/solver";
import { getPoolWaitMeanMs } from "kzkt/simulation/solver/closed-network";
import { getEdgeNetworkMs, isAwaited } from "kzkt/simulation/solver/edge";
import { exceedance, toMean } from "kzkt/simulation/solver/lognormal";
import {
  getChargedRps,
  getNodeLatencyMs,
  getNodeStretchFactor,
  getQueuedServiceRatio,
  hasMeasuredServiceTime,
  resolveCapacity,
  toCapacity,
  writeChargeMultiplier,
  writeCostMultiplier,
  writeServiceRatio,
} from "kzkt/simulation/solver/node";
import { toWriteRequestClassIds } from "kzkt/simulation/workload";

import { applyCommands } from "./commands";
import { getEdge, getNode } from "./lookup";

import type { Design, Edge, NodeInstance } from "./design";
import type { Command } from "./history";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Fix, NumericPredicate, Rule } from "kzkt/registry/rule";
import type { Finding, FindingSubject, SolveInput, SolveResult } from "kzkt/simulation/output";
import type { ResolvedCapacity } from "kzkt/simulation/solver/node";

/**
 * Why a fix is out of reach: the capacity search exhausted its bound without clearing, or the node
 * it would size states a rate limit, so its solved `offeredRps` is not the rate its fleet serves.
 */
export type FixUnreachableReason = "beyondCapacity" | "statedRateLimit";

/**
 * Thrown only for a fix that the design puts out of reach. Every other throw here means a rule
 * declares a `fix` shape this file was never taught to build — an authoring bug. A caller
 * resolving a fix on a user's behalf (`fix-preview.tsx`) has to tell the two apart: one is a
 * message worth showing, the other is a bug worth crashing loudly over.
 */
export class FixUnreachable extends Error {
  readonly reason: FixUnreachableReason;

  constructor(message: string, reason: FixUnreachableReason) {
    super(message);
    this.reason = reason;
  }
}

interface FieldPath {
  endpoint?: "from" | "to";
  bareField: string;
}

const parseFieldPath = (field: string): FieldPath => {
  if (field.startsWith("from."))
    return { endpoint: "from", bareField: field.slice("from.".length) };
  if (field.startsWith("to.")) return { endpoint: "to", bareField: field.slice("to.".length) };
  return { bareField: field };
};

/**
 * The raw predicate `match` already states for `field`. Only meaningful when a
 * fix derives its clearing value from `match` itself — a fix with a `valueFrom`
 * names a field the rule's `match` need not mention at all.
 *
 * `Record<string, unknown>` rather than a typed lookup because `field` is an
 * author-supplied string, not a literal known ahead of time.
 */
const getPredicateAt = (field: string, rule: Rule): unknown => {
  const { match } = rule;
  const { endpoint, bareField } = parseFieldPath(field);

  if (match.kind === "node") {
    if (endpoint) {
      throw new Error(
        `resolveFix: "${rule.id}" is node-kind, so "${field}" cannot name an edge endpoint`,
      );
    }
    return (match.where.node as Record<string, unknown>)[bareField];
  }

  if (match.kind !== "edge") {
    throw new Error(
      `resolveFix: "${rule.id}"'s match is a "${match.kind}" composition — fixes are not resolved through all/any/none yet`,
    );
  }

  const edgeWhere = match.where.edge as Record<string, unknown>;
  if (!endpoint) return edgeWhere[bareField];

  const endpointPredicate = edgeWhere[endpoint] as { node?: Record<string, unknown> } | undefined;
  if (!endpointPredicate?.node) {
    throw new Error(
      `resolveFix: "${rule.id}"'s match states no "${endpoint}" clause to read "${field}" from`,
    );
  }
  return endpointPredicate.node[bareField];
};

/**
 * The nearest value that stops the rule's own `match` matching — never one
 * invented beyond what the rule committed to. For a DISCRETE field only:
 * `eq: 3` is cleared by 4, `gt: 3` by 3 itself.
 */
const getClearingThreshold = (value: unknown, field: string): number => {
  const bounds: NumericPredicate =
    typeof value === "number" || (typeof value === "object" && value !== null)
      ? (value as NumericPredicate)
      : (() => {
          throw new Error(
            `resolveFix: "${field}" is not a NumericPredicate in this rule's own match`,
          );
        })();

  const asComparison = typeof bounds === "number" ? { eq: bounds } : bounds;
  if (asComparison.eq !== undefined) return asComparison.eq + 1;
  if (asComparison.gt !== undefined) return asComparison.gt;

  throw new Error(
    `resolveFix: "${field}"'s predicate isn't a shape this mechanism can clear yet (only eq/gt are handled)`,
  );
};

/**
 * The threshold a rule's own `match` states. For a CONTINUOUS field, where
 * there is no next value to step to — `utilisation` is a ratio, so the
 * threshold itself is all a search can aim under.
 */
const getPredicateThreshold = (value: unknown, field: string): number => {
  if (typeof value !== "object" || value === null) {
    throw new Error(`resolveFix: "${field}" is not a NumericPredicate in this rule's own match`);
  }
  const bounds = value as Exclude<NumericPredicate, number>;
  if (bounds.gte !== undefined) return bounds.gte;
  if (bounds.gt !== undefined) return bounds.gt;

  throw new Error(
    `resolveFix: "${field}"'s predicate isn't a shape this mechanism can invert yet (only gte/gt are handled)`,
  );
};

/** `resolved`, with the candidate's shard count in place of the declared one. */
const withShards = (resolved: ResolvedCapacity, shards: number): ResolvedCapacity => ({
  ...resolved,
  sharding: { ...resolved.sharding, shards: shards },
});

/**
 * What a node WOULD reach at a hypothetical `replicas`/`shards`, through
 * the solver's own arithmetic rather than a copy of it.
 *
 * **It was a copy until 2026-08-31, and the copy went stale the moment the
 * formula moved.** `toCapacity` changed a shard's ceiling from a share of the
 * fleet to the machine it lives on, and this file kept the old expression — so
 * the resolver and the solver disagreed about capacity, which is the one thing
 * a fix resolver must not do: it searches for a number that clears a finding
 * the solver raised, and a search against different arithmetic can return a
 * number that does not.
 *
 * Nothing caught it, because every fixture happened to sit where the two forms
 * agree. Calling `toCapacity` is the durable answer — there is one formula now,
 * and no way for the second to drift.
 */
const getEffectiveRps = (resolved: ResolvedCapacity, replicas: number, shards: number): number =>
  toCapacity(replicas, withShards(resolved, shards)).effectiveRps;

/**
 * What share of a node's offered load is writes, from the solved state.
 *
 * The walk reads a per request class map; a fix has one scalar `offeredRps` off
 * `NodeState` and the request class split beside it, so the share is what carries
 * the same fact across. Zero for a design with no write request class, which is
 * every design authored before `RequestClass.kind` and so keeps them
 * identical to the digit.
 */
const writeShareOf = (context: FixContext, nodeId: string): number => {
  const state = context.solution.nodes[nodeId];
  if (!state?.byRequestClass || state.offeredRps <= 0) return 0;

  const writeRequestClassIds = toWriteRequestClassIds(context.input.workload);
  const writes = Object.entries(state.byRequestClass).reduce(
    (sum, [requestClassId, rates]) =>
      writeRequestClassIds.has(requestClassId) ? sum + rates.offeredRps : sum,
    0,
  );

  return writes / state.offeredRps;
};

/**
 * A candidate fleet's offered load, charged for its writes — the walk's
 * `getChargedRpsAt`, for a caller that has a rate and a share rather than a map.
 *
 * Recomputed per candidate rather than once, because the multiplier moves with
 * `replicas` and `shards`: those are the two things the search is varying,
 * and a write's cost is a function of both.
 */
const getFleetChargedRps = (
  load: { offeredRps: number; writeShare: number },
  resolved: ResolvedCapacity,
  fleet: { replicas: number; shards: number },
): number =>
  getChargedRps(
    load.offeredRps,
    load.offeredRps * load.writeShare,
    writeChargeMultiplier(
      "datastore",
      fleet.replicas,
      toCapacity(fleet.replicas, withShards(resolved, fleet.shards)),
      resolved,
    ),
  );

/**
 * A candidate fleet's drain plateau — the walk's, for the same caller: one
 * replica's queue at one replica's rate, stretched by how much longer the
 * average request queued at one machine takes than a read.
 */
const getDrainPlateauMs = (
  load: { offeredRps: number; writeShare: number },
  resolved: ResolvedCapacity,
  fleet: { replicas: number; shards: number },
): number => {
  const capacity = toCapacity(fleet.replicas, withShards(resolved, fleet.shards));
  const queuedRatio = getQueuedServiceRatio({
    offeredRps: load.offeredRps,
    writeRps: load.offeredRps * load.writeShare,
    replicationFactor: writeCostMultiplier("datastore", fleet.replicas, capacity),
    writeServiceRatio: writeServiceRatio(resolved),
  });

  return ((resolved.queueCapacity * fleet.replicas * queuedRatio) / capacity.nominalRps) * 1000;
};

/**
 * The mean time a request holds a thread at a node with no calls of its own,
 * when its queue is full: its own work, not inflated, over the reads and the
 * writes it serves. `getHoldingTimeMeanMs` in the walk, for that one case.
 */
const getOwnHoldMeanMs = (resolved: ResolvedCapacity, writeShare: number): number => {
  const readMs = toMean(resolved.serviceTimeMs.p50, resolved.serviceTimeMs.p99);
  const writeMs = resolved.writeServiceTimeMs
    ? toMean(resolved.writeServiceTimeMs.p50, resolved.writeServiceTimeMs.p99)
    : readMs;

  return (1 - writeShare) * readMs + writeShare * writeMs;
};

/**
 * The smallest integer `n ≥ from` for which `clears(n)` holds, given
 * `clears` is monotonic — false up to some point, true from then on, which
 * every capacity-based fix in this file satisfies: more replicas never
 * makes latency or utilisation worse. Doubles to find an upper bound, then
 * bisects within it — local and pure, no `solve()` anywhere in it, unlike
 * the search Phase 13 scopes for `retry.storm`.
 * `undefined` if `giveUpAt` is reached without `clears` ever turning true —
 * a fix genuinely out of capacity's reach, not a failure of the search.
 */
const findSmallestClearing = (
  from: number,
  clears: (candidate: number) => boolean,
  giveUpAt: number,
): number | undefined => {
  if (clears(from)) return from;

  const findUpperBound = (candidate: number): number =>
    candidate >= giveUpAt || clears(candidate) ? candidate : findUpperBound(candidate * 2);
  const upper = findUpperBound(from * 2);
  if (!clears(upper)) return undefined;

  const bisect = (low: number, high: number): number => {
    if (high - low <= 1) return high;
    const mid = Math.floor((low + high) / 2);
    return clears(mid) ? bisect(low, mid) : bisect(mid, high);
  };
  return bisect(from, upper);
};

/** High enough that reaching it means out of capacity's reach, not gave up early. */
const CAPACITY_SEARCH_GIVE_UP_AT = 100_000;

/**
 * What a capacity search concluded. The param key travels with the shard count
 * rather than being re-derived at the command site, because its existence is
 * what allowed the search to propose a shard move at all.
 */
interface CapacityFix {
  replicas: number;
  shard?: { paramKey: string; count: number };
}

/**
 * The smallest capacity that clears, in the shape every capacity-based fix here
 * shares: unbounded if the node is not sharded, `replicas` alone below the
 * leader bound, `replicas = shards = N` jointly past it — raising
 * `shards` moves `hottestShardShare` too, so the two cannot be searched
 * independently. `clearsAt` is the only thing that differs between fixes.
 *
 * Without a `shardParamKey` the joint branch has no command to issue, so the
 * honest answer past the leader bound is that no fix is within reach.
 */
const findClearingCapacity = (
  rule: Rule,
  subjectId: string,
  shards: number,
  shardParamKey: string | undefined,
  clearsAt: (replicas: number, atShards: number) => boolean,
): CapacityFix => {
  const buildOutOfReachError = (): Error =>
    new FixUnreachable(
      `resolveFix: "${rule.id}" has no capacity fix within reach for "${subjectId}" — the offered load exceeds what any amount of capacity here can serve`,
      "beyondCapacity",
    );

  if (shards <= 1) {
    const unbounded = findSmallestClearing(
      1,
      (n) => clearsAt(n, shards),
      CAPACITY_SEARCH_GIVE_UP_AT,
    );
    if (unbounded === undefined) throw buildOutOfReachError();
    return { replicas: unbounded };
  }

  const belowLeaderBound = findSmallestClearing(1, (n) => clearsAt(n, shards), shards);
  if (belowLeaderBound !== undefined) return { replicas: belowLeaderBound };

  if (shardParamKey === undefined) throw buildOutOfReachError();

  const joint = findSmallestClearing(shards + 1, (n) => clearsAt(n, n), CAPACITY_SEARCH_GIVE_UP_AT);
  if (joint === undefined) throw buildOutOfReachError();
  return { replicas: joint, shard: { paramKey: shardParamKey, count: joint } };
};

/**
 * Everything a value source may read, gathered once.
 *
 * Passed whole rather than positionally because the five resolvers below each
 * need a different four of these six, and a `solution` landing where an `input`
 * was meant is the kind of mistake five same-shaped parameter lists invite.
 */
interface FixContext {
  rule: Rule;
  subject: FindingSubject;
  design: Design;
  components: ReadonlyMap<string, ComponentDefinition>;
  solution: SolveResult;
  input: SolveInput;
  /** The design solved at another traffic factor, once per factor for every subject of a finding. */
  solveAtTraffic: (trafficFactor: number) => SolveResult;
}

/** The edge a finding named, or a throw. */
const requireEdgeNamedBy = (design: Design, edgeId: string): Edge => {
  const edge = getEdge(design, edgeId);
  if (!edge) {
    throw new Error(`resolveFix: edge "${edgeId}" named by the finding is not in this design`);
  }
  return edge;
};

interface EdgeSubject {
  edge: Edge;
  toNode: NodeInstance;
}

/**
 * The edge a `valueFrom` was pointed at, and the node on the receiving end of
 * it — which is the node every edge-subject fix actually changes.
 *
 * `valueSource` only shapes the message, so a rule that pairs one of the three
 * with a node subject is told which one it was.
 */
const requireEdgeSubject = (context: FixContext, valueSource: string): EdgeSubject => {
  const { rule, subject, design } = context;

  if (subject.kind !== "edge") {
    throw new Error(`resolveFix: "${rule.id}"'s ${valueSource} value source needs an edge subject`);
  }

  const edge = requireEdgeNamedBy(design, subject.id);
  const toNode = getNode(design, edge.to.nodeId);
  if (!toNode) {
    throw new Error(
      `resolveFix: "${rule.id}"'s edge "${subject.id}" points at "${edge.to.nodeId}", which is not in this design`,
    );
  }

  return { edge, toNode };
};

/** A stated rate limit admits less than the solved `offeredRps`, so a replay of that rate is not what the fleet serves. */
const assertNoStatedRateLimit = (rule: Rule, subjectId: string, node: NodeInstance): void => {
  if (node.rateLimitRps !== undefined) {
    throw new FixUnreachable(
      `resolveFix: "${rule.id}" cannot fix "${subjectId}" — "${node.id}" states a rate limit, so the rate it was offered is not the rate its fleet serves`,
      "statedRateLimit",
    );
  }
};

/**
 * The minimum `replicas` — and, past the leader bound, `shards` too — that
 * brings a node's `utilisation` under the threshold its rule states.
 *
 * Reading the solved `offeredRps` once is safe because it is
 * upstream-determined, not inflated by this node's own saturation.
 * Phase 13 has the derivation, and why capacity can never clear
 * the `skewPenalty` conjunct.
 */
const getReplicasForUtilisation = (context: FixContext): CapacityFix => {
  const { rule, subject, design, components, solution } = context;

  if (subject.kind !== "node") {
    throw new Error(
      `resolveFix: "${rule.id}"'s replicasForUtilisation value source needs a node subject`,
    );
  }
  const node = getNode(design, subject.id);
  if (!node) {
    throw new Error(`resolveFix: node "${subject.id}" named by the finding is not in this design`);
  }
  assertNoStatedRateLimit(rule, subject.id, node);
  const offeredRps = solution.nodes[subject.id]?.offeredRps;
  if (offeredRps === undefined) {
    throw new Error(`resolveFix: node "${subject.id}" has no solved state to read offeredRps from`);
  }

  const threshold = getPredicateThreshold(getPredicateAt("utilisation", rule), "utilisation");
  const component = components.get(node.componentId);
  const resolved = resolveCapacity(node, component);
  // Charged, because `NodeState.utilisation` is — the number the finding fired
  // on. Searching the raw rate would clear a threshold the board still shows
  // crossed, which is the shape scope-sharding §8 records
  // between two copies of one formula.
  const writeShare = writeShareOf(context, node.id);
  const clearsAt = (replicas: number, atShards: number): boolean =>
    getFleetChargedRps({ offeredRps, writeShare }, resolved, {
      replicas,
      shards: atShards,
    }) /
      getEffectiveRps(resolved, replicas, atShards) <
    threshold;

  return findClearingCapacity(
    rule,
    subject.id,
    resolved.sharding.shards,
    findParamKeyFor(component, "shards"),
    clearsAt,
  );
};

/**
 * The minimum `replicas` on an edge's `to` node — and, past the leader bound,
 * `shards` too — that brings the edge's own `timeoutRate` under the
 * threshold its rule states. Searched rather than inverted: every stage is easy
 * to evaluate forward, hard to invert as one expression, and the composition
 * stays monotonic (Phase 13).
 *
 * The three guards below all protect one assumption — that the solved
 * `offeredRps` stays true across every candidate searched.
 */
const getReplicasForTimeoutRate = (context: FixContext): CapacityFix => {
  const { rule, subject, design, components, solution } = context;

  const { edge, toNode } = requireEdgeSubject(context, "replicasForTimeoutRate");

  if (edge.retry !== undefined) {
    throw new Error(
      `resolveFix: "${rule.id}" cannot fix "${subject.id}" — a declared retry makes its offered load depend on the very capacity this fix would change`,
    );
  }
  if (typeof edge.timeoutMs !== "number") {
    throw new Error(
      `resolveFix: "${rule.id}" cannot fix "${subject.id}" — its timeoutMs is declared per request class, not as one uniform value`,
    );
  }
  const timeoutMs = edge.timeoutMs;

  const hasCallWait = design.edges.some(
    (candidate) => candidate.from.nodeId === toNode.id && isAwaited(candidate),
  );
  if (hasCallWait) {
    throw new Error(
      `resolveFix: "${rule.id}" cannot fix "${subject.id}" — "${toNode.id}" waits on something of its own, so this fix cannot attribute latency past its own capacity`,
    );
  }

  assertNoStatedRateLimit(rule, subject.id, toNode);
  const offeredRps = solution.nodes[toNode.id]?.offeredRps;
  if (offeredRps === undefined) {
    throw new Error(`resolveFix: node "${toNode.id}" has no solved state to read offeredRps from`);
  }

  const threshold = getPredicateThreshold(getPredicateAt("timeoutRate", rule), "timeoutRate");
  const resolved = resolveCapacity(toNode, components.get(toNode.componentId));
  const writeShare = writeShareOf(context, toNode.id);
  const ownHoldMs = getOwnHoldMeanMs(resolved, writeShare);

  if (resolved.concurrency * 1000 < resolved.replicaCapacityRps * ownHoldMs) {
    throw new Error(
      `resolveFix: "${rule.id}" cannot fix "${subject.id}" — the thread pool of "${toNode.id}" fills before its rate, so a candidate's rate is not what it serves`,
    );
  }

  // `walkNode`'s own congestion multiplier and bounded-queue drain cap,
  // replayed for a candidate. `shedAbove` still applies: a shedding node's
  // SERVED rate sets the operating point, as in the real walk — and the load is
  // charged for its writes there too, so a write-heavy target is replayed at
  // the utilisation the board shows it at rather than at its raw rate.
  const clearsAt = (replicas: number, atShards: number): boolean => {
    const effectiveRps = getEffectiveRps(resolved, replicas, atShards);
    if (effectiveRps <= 0) return false;
    const charged = getFleetChargedRps({ offeredRps, writeShare }, resolved, {
      replicas,
      shards: atShards,
    });
    const admittedRps = Math.min(charged, effectiveRps * resolved.shedAbove);
    const stretchFactor = getNodeStretchFactor(
      resolved,
      admittedRps / effectiveRps,
      hasMeasuredServiceTime(toNode, components.get(toNode.componentId)),
    );
    const drainMs = getDrainPlateauMs({ offeredRps, writeShare }, resolved, {
      replicas,
      shards: atShards,
    });
    const isQueueFull = charged >= effectiveRps;
    const poolWait = isQueueFull
      ? getPoolWaitMeanMs(
          resolved.concurrency * replicas,
          toCapacity(replicas, withShards(resolved, atShards)).nominalRps,
          ownHoldMs,
        )
      : 0;
    const nodeP99 = getNodeLatencyMs(
      resolved.serviceTimeMs.p99,
      stretchFactor,
      drainMs,
      isQueueFull,
      poolWait,
    );
    const nodeP50 = getNodeLatencyMs(
      resolved.serviceTimeMs.p50,
      stretchFactor,
      drainMs,
      isQueueFull,
      poolWait,
    );

    return exceedance(nodeP50, nodeP99, timeoutMs) < threshold;
  };

  return findClearingCapacity(
    rule,
    subject.id,
    resolved.sharding.shards,
    findParamKeyFor(components.get(toNode.componentId), "shards"),
    clearsAt,
  );
};

/**
 * The minimum `replicas` on an edge's `to` node — and, past the leader bound,
 * `shards` too — that brings the edge's own `amplification` under the
 * threshold its rule states.
 *
 * The one `valueFrom` kind that calls `solve()`: `amplification` is a genuine
 * fixed-point output with no local formula to search instead, so a candidate is
 * evaluated by building the design this fix would produce and solving it.
 * Phase 13 has why the other two fixes' preconditions do not
 * apply here, and why an unsettled solve never counts as clearing.
 */
const findCapacityBySearch = (context: FixContext): CapacityFix => {
  const { rule, subject, design, components, input } = context;

  const { toNode } = requireEdgeSubject(context, "scaleOutSearch");

  const threshold = getPredicateThreshold(getPredicateAt("amplification", rule), "amplification");
  const component = components.get(toNode.componentId);
  const resolved = resolveCapacity(toNode, component);
  const shardParamKey = findParamKeyFor(component, "shards");

  const clearsAt = (replicas: number, atShards: number): boolean => {
    const commands: Command[] = [{ op: "setReplicas", nodeId: toNode.id, replicas }];
    if (shardParamKey !== undefined && atShards !== resolved.sharding.shards) {
      commands.push({
        op: "setParam",
        nodeId: toNode.id,
        key: shardParamKey,
        value: atShards,
      });
    }
    const { design: candidateDesign } = applyCommands(design, commands);
    const candidateSolution = solve({ ...input, design: candidateDesign }, { components });
    if (candidateSolution.status !== "converged") return false;

    const amplification = candidateSolution.edges[subject.id]?.amplification;
    return amplification !== undefined && amplification < threshold;
  };

  return findClearingCapacity(rule, subject.id, resolved.sharding.shards, shardParamKey, clearsAt);
};

/**
 * A timeout a margin above how long the caller waits on this edge at a higher traffic factor.
 * ADR-049 has why a solved wait replaced Phase 12's declared service time.
 *
 * The wait already holds the edge's network time and every call below the target. An unawaited
 * async edge has no caller wait, so its timeout covers the target's own latency and the hop.
 */
const getCallerWaitTimeoutMs = (
  context: FixContext,
  valueFrom: Extract<NonNullable<Fix["valueFrom"]>, { kind: "callerWait" }>,
): number => {
  const { edge, toNode } = requireEdgeSubject(context, "callerWait");
  const atTraffic = context.solveAtTraffic(valueFrom.trafficFactor);

  const callerWaitMs = atTraffic.edges[edge.id]?.callerWaitMs?.[valueFrom.percentile];
  const target = atTraffic.nodes[toNode.id];
  const targetLatencyMs =
    valueFrom.percentile === "p99" ? target?.latencyP99Ms : target?.latencyP50Ms;
  const waitMs = callerWaitMs ?? (targetLatencyMs ?? 0) + getEdgeNetworkMs(edge);
  return Math.round(waitMs * valueFrom.marginFactor);
};

type MutationTarget = { kind: "node"; nodeId: string } | { kind: "edge"; edgeId: string };

/** The node or edge a fix mutates, resolved from one subject of the fired finding. */
const resolveMutationTarget = (context: FixContext, field: string): MutationTarget => {
  const { rule, subject, design } = context;
  const { endpoint } = parseFieldPath(field);

  if (rule.match.kind === "node") {
    if (subject.kind !== "node") {
      throw new Error(`resolveFix: "${rule.id}" is node-kind but its finding named an edge`);
    }
    return { kind: "node", nodeId: subject.id };
  }

  if (subject.kind !== "edge") {
    throw new Error(`resolveFix: "${rule.id}" is edge-kind but its finding named a node`);
  }
  if (!endpoint) return { kind: "edge", edgeId: subject.id };

  const edge = requireEdgeNamedBy(design, subject.id);
  return { kind: "node", nodeId: endpoint === "from" ? edge.from.nodeId : edge.to.nodeId };
};

/** Which capacity search a `valueFrom` names, for a fix that moves `replicas`. */
const getFixedCapacity = (
  context: FixContext,
  valueFrom: NonNullable<Fix["valueFrom"]>,
): CapacityFix => {
  switch (valueFrom.kind) {
    case "replicasForUtilisation":
      return getReplicasForUtilisation(context);
    case "replicasForTimeoutRate":
      return getReplicasForTimeoutRate(context);
    case "scaleOutSearch":
      return findCapacityBySearch(context);
    default:
      // `callerWait` is the only remaining kind, and it names `timeoutMs`
      // rather than `replicas`.
      throw new Error(
        `resolveFix: "${context.rule.id}" fixes "replicas" from a "${valueFrom.kind}" value source, which resolveFix cannot build a command for yet`,
      );
  }
};

/**
 * What a fix on a node changes. `replicas` is the only node field any shipped
 * rule names, and a capacity search may raise `shards` with it when the
 * leader bound puts the answer past what replicas alone can reach.
 */
const planNodeFix = (context: FixContext, fix: Fix, nodeId: string): readonly Command[] => {
  const { rule } = context;
  const { bareField } = parseFieldPath(fix.field);

  if (bareField !== "replicas") {
    throw new Error(
      `resolveFix: "${rule.id}" fixes node field "${bareField}", which resolveFix cannot build a command for yet`,
    );
  }

  // No `valueFrom` is Tier 1a: the clearing value comes straight off this
  // rule's own `match` threshold.
  if (fix.valueFrom === undefined) {
    const stated = getPredicateAt(fix.field, rule);
    return [{ op: "setReplicas", nodeId, replicas: getClearingThreshold(stated, fix.field) }];
  }

  const capacity = getFixedCapacity(context, fix.valueFrom);
  const commands: Command[] = [{ op: "setReplicas", nodeId, replicas: capacity.replicas }];
  if (capacity.shard) {
    commands.push({
      op: "setParam",
      nodeId,
      key: capacity.shard.paramKey,
      value: capacity.shard.count,
    });
  }
  return commands;
};

/** What a fix on an edge changes, by the field it names. */
const planEdgeFix = (context: FixContext, fix: Fix, edgeId: string): readonly Command[] => {
  const { rule } = context;
  const { bareField } = parseFieldPath(fix.field);

  switch (bareField) {
    /*
     * Taking an edge OFF the caller's budget, which is two fields rather than
     * one — `mode: async` and no `awaited`.
     *
     * Its own arm rather than `mode`'s, because `mode`'s reads the rule's own
     * `mode` predicate to know which way to flip and a rule matching the
     * `awaited` condition states none. It also has to clear the edge's own
     * `awaited`: an `async` edge that still declares `awaited: true` is on the
     * budget exactly as a `sync` one is, so flipping the mode alone would
     * leave the finding standing and the fix button proving nothing.
     *
     * `undefined` REMOVES the key rather than storing `false` — `patchEdge`
     * reads a missing key back as `undefined` and `clearedBy` treats that as a
     * clear, which is also what keeps the design sparse (invariant 3).
     */
    case "awaited":
      return [{ op: "patchEdge", edgeId, patch: { mode: "async", awaited: undefined } }];

    case "mode": {
      const stated = getPredicateAt(fix.field, rule);
      if (stated !== "sync" && stated !== "async") {
        throw new Error(`resolveFix: "${rule.id}" states a non-mode value for "mode"`);
      }
      return [{ op: "patchEdge", edgeId, patch: { mode: stated === "sync" ? "async" : "sync" } }];
    }

    case "fanout": {
      const stated = getPredicateAt(fix.field, rule);
      return [
        { op: "patchEdge", edgeId, patch: { fanout: getClearingThreshold(stated, fix.field) } },
      ];
    }

    case "timeoutMs": {
      if (!fix.valueFrom) {
        throw new Error(
          `resolveFix: "${rule.id}" fixes "timeoutMs" but declares no valueFrom to compute it from`,
        );
      }
      if (fix.valueFrom.kind !== "callerWait") {
        throw new Error(
          `resolveFix: "${rule.id}" fixes "timeoutMs" from a "${fix.valueFrom.kind}" value source, which resolveFix cannot build a command for yet`,
        );
      }
      return [
        {
          op: "patchEdge",
          edgeId,
          patch: { timeoutMs: getCallerWaitTimeoutMs(context, fix.valueFrom) },
        },
      ];
    }

    default:
      throw new Error(
        `resolveFix: "${rule.id}" fixes edge field "${bareField}", which resolveFix cannot build a command for yet`,
      );
  }
};

/** Solves the design at each traffic factor once, however many subjects ask for it. */
const buildTrafficSolver = (
  design: Design,
  input: SolveInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): FixContext["solveAtTraffic"] => {
  const solved = new Map<number, SolveResult>();
  return (trafficFactor) => {
    const known = solved.get(trafficFactor);
    if (known) return known;
    const result = solve({ ...input, design, trafficFactor }, { components });
    solved.set(trafficFactor, result);
    return result;
  };
};

export const resolveFix = (
  rule: Rule,
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  solution: SolveResult,
  input: SolveInput,
  solveAtTraffic = buildTrafficSolver(design, input, components),
): readonly Command[] => {
  const { fix } = rule;
  if (!fix) throw new Error(`resolveFix: "${rule.id}" declares no fix`);

  const context: FixContext = {
    rule,
    subject,
    design,
    components,
    solution,
    input,
    solveAtTraffic,
  };
  const target = resolveMutationTarget(context, fix.field);

  return target.kind === "node"
    ? planNodeFix(context, fix, target.nodeId)
    : planEdgeFix(context, fix, target.edgeId);
};

/**
 * `resolveFix` for every subject one finding names, as the single `Command`
 * that applying "the fix" for that finding actually is.
 *
 * One rule firing on four edges is one claim, so it is one history entry —
 * `batch`, rather than N edits a single undo would only half reverse.
 * Flattened before deduplicating because `resolveFix` returns more than one
 * command for a single subject when the leader bound forces `shards` to
 * move too, and two subjects can resolve to the identical `setReplicas`.
 */
export const resolveFixForFinding = (
  rule: Rule,
  finding: Pick<Finding, "subjects">,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  solution: SolveResult,
  input: SolveInput,
): Command => {
  const seen = new Set<string>();
  const solveAtTraffic = buildTrafficSolver(design, input, components);
  const commands = finding.subjects
    .flatMap((subject) =>
      resolveFix(rule, subject, design, components, solution, input, solveAtTraffic),
    )
    .filter((command) => {
      const key = JSON.stringify(command);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  const [only, ...rest] = commands;
  if (!only) throw new Error(`resolveFixForFinding: "${rule.id}"'s finding named no subjects`);
  return rest.length === 0 ? only : { op: "batch", label: rule.title, commands };
};
