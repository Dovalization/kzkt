import { findNearestGroup, getEffectiveOwners } from "kzkt/design/owners";
import { findParamKeyFor } from "kzkt/registry/component";

import { FAILING_ERROR_SHARE } from "../node-status";
import { getEdgeRefusedShare } from "../refused-share";
import { getRequestClassValue, getTimeoutMs } from "../solver/by-request-class";
import { pow } from "../solver/correctly-rounded";
import { isAwaited } from "../solver/edge";
import { resolveCapacity, toCapacity, writeServiceRatio } from "../solver/node";
import { REFUSING_STATUSES } from "./empty-caches";

import type { RuleContext } from "./context";
import type { Edge, Group, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition, Param } from "kzkt/registry/component";
import type { EdgePredicate, NodePredicate, NumericPredicate } from "kzkt/registry/rule";
import type { RequestClassKind } from "kzkt/simulation/workload";

/**
 * The leaves of the matcher: does this one node, or this one edge, satisfy this
 * one predicate.
 *
 * Composition — `all`, `any`, `none`, and turning a predicate into a set of
 * subjects — belongs to `matcher.ts`. Everything here answers a boolean about a
 * single thing, which is what keeps the set algebra above it readable.
 */

/**
 * A bare number is equality; the object form conjoins every bound present.
 *
 * `undefined` never matches anything. That matters most for `utilisation`,
 * which is absent for a node the solver did not reach — and "no number" should
 * read as "this rule has nothing to say", not as zero. A rule firing on nodes
 * that were never solved would be the worst kind of true finding.
 *
 * Note the one sharp edge, which the schema cannot prevent: a bare number and
 * `eq` are float equality. `replicas: { eq: 1 }` is exact and fine; a
 * `utilisation: 0.8` written as a bare number is a rule that will essentially
 * never fire. Bounds are the right tool for anything derived.
 */
export const matchesPredicate = (
  value: number | undefined,
  predicate: NumericPredicate,
): boolean => {
  if (value === undefined) return false;
  if (typeof predicate === "number") return value === predicate;

  return (
    (predicate.gt === undefined || value > predicate.gt) &&
    (predicate.gte === undefined || value >= predicate.gte) &&
    (predicate.lt === undefined || value < predicate.lt) &&
    (predicate.lte === undefined || value <= predicate.lte) &&
    (predicate.eq === undefined || value === predicate.eq)
  );
};

/**
 * A clause the predicate did not state is satisfied.
 *
 * Every field on `NodePredicate` and `EdgePredicate` is optional, and absence
 * means "this rule has no opinion" rather than "this rule requires nothing".
 * Spelled out, each clause reads `where.x === undefined || check(where.x, …)` —
 * twenty-two times across the two matchers, with the field named twice and the
 * narrowing done by hand. This says the same thing once, and the callback only
 * runs on a value that is there.
 */
const isClauseMet = <T>(clause: T | undefined, holds: (stated: T) => boolean): boolean =>
  clause === undefined || holds(clause);

/** `T | T[]` in the schema, so every reader would otherwise branch on it. */
const matchesAny = <T>(actual: T | undefined, expected: T | T[]): boolean =>
  actual !== undefined &&
  (Array.isArray(expected) ? expected.includes(actual) : expected === actual);

const resolveParam = (
  node: NodeInstance,
  component: ComponentDefinition | undefined,
  key: string,
): number | string | boolean | undefined => {
  const spec: Param | undefined = component?.params.find((each) => each.key === key);
  if (spec === undefined || spec.kind === "text") return undefined;

  return node.params?.[key] ?? spec.default;
};

const matchesParams = (
  node: NodeInstance,
  component: ComponentDefinition | undefined,
  expected: NonNullable<NodePredicate["node"]["params"]>,
): boolean =>
  Object.entries(expected).every(([key, want]) => {
    const actual = resolveParam(node, component, key);

    if (typeof want === "string" || typeof want === "boolean") return actual === want;
    return typeof actual === "number" && matchesPredicate(actual, want);
  });

const toOwners = (nodeId: string, context: RuleContext): ReadonlySet<string> => {
  const ownOwners = context.nodesById.get(nodeId)?.owners ?? [];
  return new Set(getEffectiveOwners(nodeId, ownOwners, context.design.groups ?? []).owners);
};

const isCrossingOwnership = (from: ReadonlySet<string>, to: ReadonlySet<string>): boolean =>
  (from.size > 0 || to.size > 0) && ![...from].some((owner) => to.has(owner));

/**
 * `NodePredicate.declaredOutboundShare`: the largest sum, over the types that arrive at this node,
 * of the shares that its outgoing edges declare for one type. Absent when no type arrives, so it
 * matches nothing.
 */
const getDeclaredOutboundShare = (nodeId: string, context: RuleContext): number | undefined => {
  const arriving = [...(context.requestClassesArriving.get(nodeId) ?? [])];
  if (arriving.length === 0) return undefined;

  const outgoing = context.outgoingEdges.get(nodeId) ?? [];
  return Math.max(
    ...arriving.map((requestClassId) =>
      outgoing
        .filter((edge) => context.requestClassesReaching.get(edge.id)?.has(requestClassId) ?? false)
        .reduce(
          (sum, edge) =>
            sum + (getRequestClassValue<number>(edge.trafficShare, requestClassId) ?? 0),
          0,
        ),
    ),
  );
};

/**
 * `NodePredicate.sizeCanTakeWrites`. A replica of a store takes every write of its shard, so with
 * any number of replicas the busiest one still carries the writes of the busiest shard. More shards
 * divide them, where the component has that setting.
 */
const getSizeCanTakeWrites = (
  node: NodeInstance,
  component: ComponentDefinition | undefined,
  context: RuleContext,
): boolean | undefined => {
  const state = context.solution.nodes[node.id];
  if (!state || component?.archetype !== "datastore") return undefined;
  if (findParamKeyFor(component, "shards") !== undefined) return true;

  const resolved = resolveCapacity(node, component);
  const writeRps = Object.entries(state.byRequestClass ?? {})
    .filter(([requestClassId]) => context.requestClassKinds.get(requestClassId) === "write")
    .reduce((sum, [, rates]) => sum + (rates.conformingRps ?? rates.offeredRps), 0);
  const writeLoad =
    writeRps * writeServiceRatio(resolved) * toCapacity(node.replicas, resolved).hottestShardShare;

  return writeLoad <= resolved.replicaCapacityRps * resolved.shedAbove;
};

/** `refusesCalls` of `NodePredicate`. */
const isRefusingCalls = (state: { offeredRps: number; throughputRps: number }): boolean =>
  state.offeredRps > 0 &&
  state.offeredRps - state.throughputRps >= state.offeredRps * FAILING_ERROR_SHARE;

export const matchesNode = (
  node: NodeInstance,
  predicate: NodePredicate,
  context: RuleContext,
): boolean => {
  const where = predicate.node;
  const component = context.components.get(node.componentId);
  // Absent for a node the solver did not reach. Every clause below reads
  // through `matchesPredicate`, which never matches `undefined`, so an unsolved node
  // silently fails a solved-state clause rather than matching it at zero.
  const state = context.solution.nodes[node.id];

  return (
    isClauseMet(where.archetype, (want) => matchesAny(component?.archetype, want)) &&
    isClauseMet(where.component, (want) => matchesAny(node.componentId, want)) &&
    isClauseMet(where.replicas, (want) => matchesPredicate(node.replicas, want)) &&
    isClauseMet(where.utilisation, (want) => matchesPredicate(state?.utilisation, want)) &&
    isClauseMet(where.status, (want) => matchesAny(state?.loadStatus, want)) &&
    isClauseMet(
      where.refusesCalls,
      (want) => state !== undefined && isRefusingCalls(state) === want,
    ) &&
    isClauseMet(where.skewPenalty, (want) => matchesPredicate(state?.skewPenalty, want)) &&
    isClauseMet(where.hitRate, (want) => matchesPredicate(state?.hitRate, want)) &&
    isClauseMet(
      where.ownErrorRate,
      (want) =>
        component !== undefined &&
        matchesPredicate(resolveCapacity(node, component).baseErrorRate, want),
    ) &&
    isClauseMet(where.params, (want) => matchesParams(node, component, want)) &&
    isClauseMet(
      where.inGroup,
      (want) =>
        findNearestGroup(node.id, context.design.groups ?? [], (group) =>
          group.tags.includes(want.tag),
        ) !== undefined,
    ) &&
    // Topology rather than solved state, so an unreached node still answers
    // with the edges it was drawn with — see `NodePredicate.hasDownstream`.
    isClauseMet(where.hasDownstream, (want) => context.nodesWithDownstream.has(node.id) === want) &&
    // The document's own answer, for the same reason: a policy to grow is
    // something a design states, not something a solve derives.
    isClauseMet(where.autoscales, (want) => (node.autoscale !== undefined) === want) &&
    isClauseMet(
      where.receivesTraffic,
      (want) => (context.requestClassesArriving.get(node.id)?.size ?? 0) > 0 === want,
    ) &&
    isClauseMet(
      where.atMaxReplicas,
      (want) =>
        (node.autoscale !== undefined &&
          state !== undefined &&
          state.replicas >= node.autoscale.maxReplicas) === want,
    ) &&
    isClauseMet(where.waitsOnCall, (want) => (state?.waitedOnEdgeId !== undefined) === want) &&
    isClauseMet(where.heldByStorm, (want) => (state?.isHeldByStorm === true) === want) &&
    isClauseMet(where.declaredOutboundShare, (want) =>
      matchesPredicate(getDeclaredOutboundShare(node.id, context), want),
    ) &&
    isClauseMet(
      where.sizeCanTakeWrites,
      (want) => getSizeCanTakeWrites(node, component, context) === want,
    ) &&
    // Last, so the second solve runs only for a node that meets each other clause.
    isClauseMet(
      where.refusesWithoutCaches,
      (want) =>
        state !== undefined &&
        (!REFUSING_STATUSES.has(state.loadStatus) &&
          context.getRefusingWithoutCaches().has(node.id)) === want,
    )
  );
};

/** Endpoint lookup that tolerates a dangling reference rather than throwing. */
const matchesEndpoint = (
  nodeId: string,
  predicate: NodePredicate | undefined,
  context: RuleContext,
): boolean => {
  if (predicate === undefined) return true;

  const node = context.nodesById.get(nodeId);
  return node !== undefined && matchesNode(node, predicate, context);
};

/**
 * Whether one request type that reaches this edge meets every clause about types.
 *
 * One type, and all of the clauses together, so a finding is about traffic that exists. Read over
 * every declared type, a write that the workload declared made an edge that no write reaches read
 * as a write path (A34), and a timeout on a type that never arrives silenced
 * `retry.without-timeout` for the type that does (A42). `scope-product-audit.md` has both.
 *
 * A timeout of 0 or less is no timeout, as the solver reads it: the caller waits forever.
 */
const matchesType = (
  edge: Edge,
  requestClassId: string,
  where: EdgePredicate["edge"],
  requestClassKinds: ReadonlyMap<string, RequestClassKind>,
): boolean =>
  isClauseMet(where.carries, (want) =>
    (Array.isArray(want) ? want : [want]).includes(requestClassId),
  ) &&
  isClauseMet(where.carriesKind, (want) => requestClassKinds.get(requestClassId) === want) &&
  isClauseMet(where.fanout, (want) =>
    matchesPredicate(getRequestClassValue<number>(edge.fanout, requestClassId), want),
  ) &&
  isClauseMet(
    where.hasRetry,
    (want) => (getRequestClassValue(edge.retry, requestClassId) !== undefined) === want,
  ) &&
  isClauseMet(
    where.hasTimeout,
    (want) => (getTimeoutMs(edge.timeoutMs, requestClassId) !== undefined) === want,
  ) &&
  // Read off the DOCUMENT rather than the solve, so it fires on a design
  // nobody has run — the arithmetic is `timeoutMs − networkMs` and needs no
  // fixed point to be true.
  isClauseMet(where.timeoutHeadroomMs, (want) => {
    const timeoutMs = getTimeoutMs(edge.timeoutMs, requestClassId);
    return timeoutMs !== undefined && matchesPredicate(timeoutMs - (edge.networkMs ?? 0), want);
  });

/** A predicate with no clause about types has nothing to ask of the types that arrive. */
const asksAboutTypes = (where: EdgePredicate["edge"]): boolean =>
  [
    where.carries,
    where.carriesKind,
    where.fanout,
    where.hasRetry,
    where.hasTimeout,
    where.timeoutHeadroomMs,
  ].some((clause) => clause !== undefined);

/** The share of calls that fail, from which the failures are the target's and not the fanout's. */
const RARE_CALL_FAILURE = 0.01;

/** `EdgePredicate.manyCallsFailureShare`, the largest over the request types that arrive. */
const getManyCallsFailureShare = (
  edge: Edge,
  context: RuleContext,
  requestClassIds: readonly string[],
): number | undefined => {
  const state = context.solution.edges[edge.id];
  if (!state) return undefined;

  const shares = requestClassIds.flatMap((requestClassId) => {
    const fanout = getRequestClassValue<number>(edge.fanout, requestClassId) ?? 1;
    const failing = state.byRequestClass?.[requestClassId]?.errorRate ?? state.errorRate;
    const isRare = fanout > 1 && failing < RARE_CALL_FAILURE;
    return isRare ? [1 - pow(1 - failing, fanout)] : [];
  });
  return shares.length === 0 ? undefined : Math.max(...shares);
};

/** The breaker threshold that a rule reads where the edge states none. ADR-058. */
export const DEFAULT_BREAKER_THRESHOLD_SHARE = 0.2;

/** The share of failed calls at which the edge's breaker opens, as a rule reads it. */
export const getBreakerThresholdShare = (edge: Edge): number =>
  edge.circuitBreaker?.errorRateThreshold ?? DEFAULT_BREAKER_THRESHOLD_SHARE;

const isBreakerThresholdReached = (edge: Edge, timeoutRate: number | undefined): boolean =>
  edge.circuitBreaker !== undefined &&
  timeoutRate !== undefined &&
  timeoutRate >= getBreakerThresholdShare(edge);

export const matchesEdge = (
  edge: Edge,
  predicate: EdgePredicate,
  context: RuleContext,
): boolean => {
  const where = predicate.edge;
  const groups = context.design.groups ?? [];
  // Absent for an edge the solver did not reach. `matchesPredicate` never matches
  // `undefined`, so such an edge fails an amplification clause rather than
  // matching it at zero — the same reading `matchesNode` gives solved state.
  const state = context.solution.edges[edge.id];
  const reachingRequestClassIds = [...(context.requestClassesReaching.get(edge.id) ?? [])];

  return (
    isClauseMet(where.mode, (want) => edge.mode === want) &&
    (!asksAboutTypes(where) ||
      reachingRequestClassIds.some((requestClassId) =>
        matchesType(edge, requestClassId, where, context.requestClassKinds),
      )) &&
    // The solver's own predicate, not a second reading of the same two fields.
    isClauseMet(where.awaited, (want) => isAwaited(edge) === want) &&
    isClauseMet(where.hasCircuitBreaker, (want) => (edge.circuitBreaker !== undefined) === want) &&
    isClauseMet(where.breakerOpenShare, (want) =>
      matchesPredicate(edge.circuitBreaker?.openShare, want),
    ) &&
    isClauseMet(
      where.breakerThresholdReached,
      (want) => isBreakerThresholdReached(edge, state?.timeoutRate) === want,
    ) &&
    isClauseMet(where.hasNetworkTime, (want) => (edge.networkMs !== undefined) === want) &&
    isClauseMet(where.amplification, (want) => matchesPredicate(state?.amplification, want)) &&
    isClauseMet(where.timeoutRate, (want) => matchesPredicate(state?.timeoutRate, want)) &&
    isClauseMet(where.retryStorm, (want) => state?.retryStorm === want) &&
    isClauseMet(where.manyCallsFailureShare, (want) =>
      matchesPredicate(getManyCallsFailureShare(edge, context, reachingRequestClassIds), want),
    ) &&
    isClauseMet(where.refusedShare, (want) => {
      const target = context.solution.nodes[edge.to.nodeId];
      return matchesPredicate(
        state && target ? getEdgeRefusedShare(state, target) : undefined,
        want,
      );
    }) &&
    isClauseMet(where.crossesGroup, (tag) => {
      const hasTag = (group: Group): boolean => group.tags.includes(tag);
      return (
        findNearestGroup(edge.from.nodeId, groups, hasTag) !==
        findNearestGroup(edge.to.nodeId, groups, hasTag)
      );
    }) &&
    isClauseMet(
      where.crossesOwnership,
      (want) =>
        isCrossingOwnership(
          toOwners(edge.from.nodeId, context),
          toOwners(edge.to.nodeId, context),
        ) === want,
    ) &&
    isClauseMet(where.repeatsCall, (want) => context.repeatedCallEdgeIds.has(edge.id) === want) &&
    matchesEndpoint(edge.from.nodeId, where.from, context) &&
    matchesEndpoint(edge.to.nodeId, where.to, context)
  );
};
