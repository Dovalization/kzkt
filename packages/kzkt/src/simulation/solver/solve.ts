import { getNodeDisplayName } from "../../design/display-name";
import { toNodeStatus } from "../node-status";
import { findPastBreak } from "../past-the-break";
import { findNeverSettlingNodeIds } from "../unsettled-nodes";
import { toWriteRequestClassIds } from "../workload";
import { getRatesAt, type RequestClassRates, sumRps, writeRate } from "./by-request-class";
import {
  buildDesignIndex,
  canCeilingBind,
  findUnknownRequestClassValues,
  findUnreachedRequestClassIds,
  getCapacityAt,
  getConformingRates,
  getEntryRates,
  type KeyedField,
  type SolveWork,
  toRequestClassIds,
  type UnknownRequestClassValue,
} from "./design-index";
import { buildEdgeStates } from "./edge";
import { type Flow, propagate, type SolveStart, withScaleFloors } from "./graph";
import {
  toFileOrder,
  toFilePositions,
  toIdOrder,
  toRecordInFileOrder,
  toWorkloadInIdOrder,
} from "./id-order";
import { type BoundedValue, clampSolveInput } from "./input-bounds";
import { readLastIterations } from "./last-iterations";
import { describeFix, describeMovement } from "./last-iterations-words";
import { interpolateP95, toMean } from "./lognormal";
import { getChargedRps, getScaledReplicas, writeChargeMultiplier } from "./node";
import { findContributorsTo, type LastIterationNode, toNodeState } from "./node-state";

import type { PastBreak } from "../past-the-break";
import type { StallReading } from "./last-iterations";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Severity } from "kzkt/registry/rule";
import type {
  EdgeState,
  Issue,
  IssueSubject,
  LatencySplit,
  NodeState,
  SolveInput,
  SolveResult,
} from "kzkt/simulation/output";

export interface SolveOptions {
  components: ReadonlyMap<string, ComponentDefinition>;
  /** Not part of `SolveInput`, so a cache keyed on the input holds calm solves only. */
  from?: SolveStart;
  /** Counts of what the solve did, added to in place. For tests and the bench. */
  work?: SolveWork;
}

export function solve(
  declaredInput: SolveInput,
  { components, from = "calm", work }: SolveOptions,
): SolveResult {
  const { input: boundedInput, boundedValues } = clampSolveInput(declaredInput, components);
  // Solved by id, so the order of the file changes no figure. Each list goes out in that order again.
  const input = {
    ...boundedInput,
    design: toIdOrder(boundedInput.design),
    workload: toWorkloadInIdOrder(boundedInput.workload),
  };
  const nodePositions = toFilePositions(boundedInput.design.nodes);
  const edgePositions = toFilePositions(boundedInput.design.edges);
  const declaredIndex = buildDesignIndex(
    input.design,
    components,
    toWriteRequestClassIds(input.workload),
    work,
  );
  const entries = getEntryRates(input, declaredIndex);
  const unreached = findUnreachedRequestClassIds(input, declaredIndex);
  const unknownRequestClassValues = findUnknownRequestClassValues(boundedInput, components);
  const requestClassIds = toRequestClassIds(input);
  const flow = propagate(declaredIndex, entries, requestClassIds, from);
  const isStoppedAtCap = flow.status === "oscillating" || flow.status === "unfinished";
  const lastIterations =
    flow.lastIterations && isStoppedAtCap
      ? readLastIterations(flow.lastIterations, {
          nodeIds: toFileOrder([...declaredIndex.nodes.keys()], nodePositions),
          edges: boundedInput.design.edges,
          clientNodeIds: new Set(
            [...declaredIndex.nodes]
              .filter(([, entry]) => entry.component?.archetype === "client")
              .map(([nodeId]) => nodeId),
          ),
        })
      : undefined;
  const designIndex = withScaleFloors(declaredIndex, flow.scaleFloors);

  const settledNodes = new Map<string, LastIterationNode>(
    [...designIndex.nodes.entries()].map(([nodeId, entry]) => {
      const offeredByRequestClass = getRatesAt(nodeId, flow.offered);
      const servedByRequestClass = getRatesAt(nodeId, flow.served);
      const offeredRps = sumRps(offeredByRequestClass);
      // What the node let in past its rate limit, which is all of it with no limit. The
      // fleet is busy with what it let in, and a refusal at the door costs it nothing.
      const conformingByRequestClass = getConformingRates(entry, offeredByRequestClass);
      const conformingRps = sumRps(conformingByRequestClass);
      const writeRps = writeRate(conformingByRequestClass, designIndex.writeRequestClassIds);

      // The settled fleet, which is what every reading below is about: the
      // machines this node ended up running, not the ones it was declared with.
      // `costUnits` rides on it too, which is the whole point — a fleet that
      // grew to answer the traffic is a bill that grew with it.
      const capacity = getCapacityAt(entry, conformingRps);
      const replicas = getScaledReplicas(entry.node, entry.resolved, conformingRps);

      const chargedRps = getChargedRps(
        conformingRps,
        writeRps,
        writeChargeMultiplier(entry.component?.archetype, replicas, capacity, entry.resolved),
      );

      return [
        nodeId,
        {
          node: entry.node,
          archetype: entry.component?.archetype,
          resolved: entry.resolved,
          capacity,
          replicas,
          offeredByRequestClass,
          servedByRequestClass,
          offeredRps,
          conformingRps,
          conformingByRequestClass,
          writeRps,
          throughputRps: sumRps(servedByRequestClass),
          utilisation: capacity.effectiveRps > 0 ? chargedRps / capacity.effectiveRps : 0,
          concurrencyLimit: entry.resolved.concurrency * replicas,
        },
      ] as const;
    }),
  );

  const latencyByNodeRequestClass = keepArrivingClasses(
    flow.latencyByNodeRequestClass,
    flow.offered,
  );
  const latencyP50ByNodeRequestClass = keepArrivingClasses(
    flow.latencyP50ByNodeRequestClass,
    flow.offered,
  );
  const latencySplitByNodeRequestClass = keepArrivingClasses(
    flow.latencySplitByNodeRequestClass,
    flow.offered,
  );

  /**
   * The split belonging to the request class that PRODUCED `latencyMs`, not a split
   * collapsed on its own.
   *
   * Per-term maxima would not sum to the total — the slowest request class
   * downstream need not be the one queueing hardest — so the card would show
   * three bars adding up to more than the number beside them.
   */
  const findSlowestRequestClassId = (nodeId: string): string | undefined =>
    [...(latencyByNodeRequestClass.get(nodeId)?.entries() ?? [])].reduce<
      { requestClassId: string; latencyMs: number } | undefined
    >(
      (slowest, [requestClassId, latencyMs]) =>
        slowest && slowest.latencyMs >= latencyMs ? slowest : { requestClassId, latencyMs },
      undefined,
    )?.requestClassId;

  const getLatencySplit = (nodeId: string): LatencySplit | undefined => {
    const requestClassId = findSlowestRequestClassId(nodeId);
    return requestClassId === undefined
      ? undefined
      : latencySplitByNodeRequestClass.get(nodeId)?.get(requestClassId);
  };

  /** The median of the same request class, so that the pair of a node is the pair of one request type. */
  const getLatencyP50Ms = (nodeId: string): number => {
    const requestClassId = findSlowestRequestClassId(nodeId);
    return requestClassId === undefined
      ? 0
      : (latencyP50ByNodeRequestClass.get(nodeId)?.get(requestClassId) ?? 0);
  };

  const edges = buildEdgeStates(input.design.edges, designIndex, flow);
  const getPoolCeiling = (nodeId: string) => {
    const rps = flow.ceilings.get(nodeId);
    const terms = flow.ceilingTerms.get(nodeId);
    if (rps === undefined || terms === undefined) return {};

    const waitedOn = input.design.edges
      .flatMap((edge) => {
        const state = edges[edge.id];
        if (edge.from.nodeId !== nodeId || state?.holdsCallerPool !== true) return [];

        const wait = state.callerWaitMs ?? { p50: 0, p99: 0 };
        return [{ edgeId: edge.id, threadsHeld: state.attemptedRps * toMean(wait.p50, wait.p99) }];
      })
      .reduce<{ edgeId: string; threadsHeld: number } | undefined>(
        (most, each) => (most && most.threadsHeld >= each.threadsHeld ? most : each),
        undefined,
      );
    return { ceiling: { rps, terms, waitedOnEdgeId: waitedOn?.edgeId } };
  };

  const nodes: Record<string, NodeState> = Object.fromEntries(
    [...settledNodes].map(([nodeId, settled]) => [
      nodeId,
      toNodeState(settled, {
        latencyMs: getWorstValue(latencyByNodeRequestClass, nodeId),
        latencyP50Ms: getLatencyP50Ms(nodeId),
        latencySplit: getLatencySplit(nodeId),
        errorRateByRequestClass: getRatesAt(nodeId, flow.errorRateByNodeRequestClass),
        errorBreakdownByRequestClass:
          flow.errorBreakdownByNodeRequestClass.get(nodeId) ?? new Map(),
        latencyByRequestClass: getRatesAt(nodeId, latencyByNodeRequestClass),
        latencyP50ByRequestClass: getRatesAt(nodeId, latencyP50ByNodeRequestClass),
        contributors: findContributorsTo(nodeId, designIndex, flow, edgePositions),
        canCeilingBind: canCeilingBind(designIndex, nodeId),
        isPoolAtLimit: flow.fullPoolNodeIds.includes(nodeId),
        ...getPoolCeiling(nodeId),
      }),
    ]),
  );

  const issues = solveIssues({
    flow: {
      ...flow,
      unsettledCycleNodeIds: toFileOrder(flow.unsettledCycleNodeIds, nodePositions),
      ...(flow.divergingCycle && {
        divergingCycle: {
          ...flow.divergingCycle,
          nodeIds: toFileOrder(flow.divergingCycle.nodeIds, nodePositions),
        },
      }),
    },
    unreachedRequestClassIds: unreached,
    unknownRequestClassValues,
    boundedValues,
    lastIterations,
    getNodeName: (nodeId) => getNodeDisplayName(nodeId, input.design, components),
  });

  const statusNodes = withUnconvergedStatus(nodes, issues);
  const pastBreak = findPastBreak({
    nodes: statusNodes,
    edges,
    designEdges: input.design.edges,
    entryNodeIds: [...entries.keys()],
    issues,
  });

  return {
    status: flow.status,
    iterations: flow.iterations,
    ...(flow.divergence ? { divergence: flow.divergence } : {}),
    nodes: toRecordInFileOrder(withPastBreakNodes(statusNodes, pastBreak), nodePositions),
    edges: toRecordInFileOrder(withPastBreakEdges(edges, pastBreak), edgePositions),
    system: {
      ...buildSystemMetrics(
        nodes,
        entries,
        latencyByNodeRequestClass,
        latencyP50ByNodeRequestClass,
        flow.errorRateByNodeRequestClass,
      ),
      ...(pastBreak.isSystemPastBreak && { isPastBreak: true as const }),
    },
    issues,
  };
}

const withPastBreakNodes = (
  nodes: Record<string, NodeState>,
  { nodeIds, rateNodeIds }: PastBreak,
): Record<string, NodeState> =>
  Object.fromEntries(
    Object.entries(nodes).map(([nodeId, state]) => [
      nodeId,
      {
        ...state,
        ...(nodeIds.has(nodeId) && { isPastBreak: true as const }),
        ...(rateNodeIds.has(nodeId) && { isRatePastBreak: true as const }),
      },
    ]),
  );

const withPastBreakEdges = (
  edges: Record<string, EdgeState>,
  { edgeIds, rateEdgeIds }: PastBreak,
): Record<string, EdgeState> =>
  Object.fromEntries(
    Object.entries(edges).map(([edgeId, state]) => [
      edgeId,
      {
        ...state,
        ...(edgeIds.has(edgeId) && { isPastBreak: true as const }),
        ...(rateEdgeIds.has(edgeId) && { isRatePastBreak: true as const }),
      },
    ]),
  );

/** The nodes of a cycle that never settles show `unconverged`, from the same issue the board reads. */
const withUnconvergedStatus = (
  nodes: Record<string, NodeState>,
  issues: readonly Issue[],
): Record<string, NodeState> => {
  const unconvergedNodeIds = new Set(findNeverSettlingNodeIds(issues));
  if (unconvergedNodeIds.size === 0) return nodes;

  return Object.fromEntries(
    Object.entries(nodes).map(([nodeId, state]) => [
      nodeId,
      unconvergedNodeIds.has(nodeId)
        ? { ...state, status: toNodeStatus({ ...state, isUnconverged: true }) }
        : state,
    ]),
  );
};

/**
 * Each node's walked values, cut down to the request classes that actually arrive
 * there.
 *
 * The walk answers every (node, request class) pair, and has to: a retry path or a
 * cycle seed may need a request class nothing currently flows through. A node's
 * HEADLINE is over the traffic it carries. A node nothing reaches keeps every request class, so an idle
 * card still shows a service time rather than a zero.
 */
const keepArrivingClasses = <T>(
  byNodeRequestClass: ReadonlyMap<string, ReadonlyMap<string, T>>,
  offered: ReadonlyMap<string, RequestClassRates>,
): Map<string, Map<string, T>> =>
  new Map(
    [...byNodeRequestClass].map(([nodeId, walked]) => {
      const arriving = getRatesAt(nodeId, offered);
      const reaching = new Map(
        [...walked].filter(([requestClassId]) => (arriving.get(requestClassId) ?? 0) > 0),
      );
      return [nodeId, reaching.size > 0 ? reaching : new Map(walked)];
    }),
  );

/**
 * The worst request class's walk, as the node's one number.
 *
 * Latency is per request class in the ways the schema is — `carries` zeroes a
 * request class's reach down an edge, and `timeoutMs`/`retry`/`fanout` are all
 * `ByRequestClass` — so request classes can walk different waits through the same node, and
 * `NodeState.latencyP99Ms` has one line to show for it. The maximum is the honest
 * single answer: a face that showed the first-declared request class's latency would
 * go green the moment the slow traffic was declared second.
 */
const getWorstValue = (
  byNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
  nodeId: string,
): number => Math.max(0, ...getRatesAt(nodeId, byNodeRequestClass).values());

/**
 * The worst request class's p95, fitted where it was walked.
 *
 * The union of both maps rather than either one, because a request class missing
 * from one of them is a pair with a zero half, not a pair to skip — which is
 * the reading `getRatesAt`'s own `?? 0` already takes everywhere else.
 */
const getWorstLatencyP95Ms = (
  latencyByNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
  latencyP50ByNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
  nodeId: string,
): number => {
  const p99ByRequestClass = getRatesAt(nodeId, latencyByNodeRequestClass);
  const p50ByRequestClass = getRatesAt(nodeId, latencyP50ByNodeRequestClass);

  return Math.max(
    0,
    ...[...new Set([...p99ByRequestClass.keys(), ...p50ByRequestClass.keys()])].map(
      (requestClassId) =>
        interpolateP95(
          p50ByRequestClass.get(requestClassId) ?? 0,
          p99ByRequestClass.get(requestClassId) ?? 0,
        ),
    ),
  );
};

const buildSystemMetrics = (
  nodes: Record<string, NodeState>,
  entries: Map<string, Map<string, number>>,
  latencyByNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
  latencyP50ByNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
  errorRateByNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
): SolveResult["system"] => {
  const totalRps = [...entries.values()].reduce((sum, rates) => sum + sumRps(rates), 0);

  // The longest synchronous path from any entry point, which is what a caller
  // actually waits for. Latencies already include downstream, so the entry
  // nodes carry the whole path. Each quantile takes its own maximum: the
  // slowest path at the median need not be the slowest at the tail.
  //
  // A maximum over request classes as well, because `NodeState.latencyP99Ms` is already
  // the worst request class's. Stated rather than left to be discovered: with a
  // second request class this headline is the slowest request class's tail regardless of
  // how little traffic it carries, so a nightly batch at half a percent of
  // the load owns the number the header shows.
  const entryIds = [...entries.keys()];
  const p99 = Math.max(
    0,
    ...entryIds.map((nodeId) => getWorstValue(latencyByNodeRequestClass, nodeId)),
  );
  const p50 = Math.max(
    0,
    ...entryIds.map((nodeId) => getWorstValue(latencyP50ByNodeRequestClass, nodeId)),
  );
  const p95 = Math.max(
    0,
    ...entryIds.map((nodeId) =>
      getWorstLatencyP95Ms(latencyByNodeRequestClass, latencyP50ByNodeRequestClass, nodeId),
    ),
  );

  // Each type's own pair, where it enters, so a surface that names one type
  // shows one path rather than one type's tail beside another's median.
  const byRequestClass = Object.fromEntries(
    [...new Set([...entries.values()].flatMap((rates) => [...rates.keys()]))].map(
      (requestClassId) => {
        const entersAt = entryIds.filter(
          (nodeId) => entries.get(nodeId)?.has(requestClassId) ?? false,
        );
        const getHighestEntryRps = (
          byNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
        ): number =>
          Math.max(
            0,
            ...entersAt.map(
              (nodeId) => getRatesAt(nodeId, byNodeRequestClass).get(requestClassId) ?? 0,
            ),
          );

        return [
          requestClassId,
          {
            p50: getHighestEntryRps(latencyP50ByNodeRequestClass),
            p99: getHighestEntryRps(latencyByNodeRequestClass),
          },
        ];
      },
    ),
  );

  // The chance a request that ENTERED the system ultimately failed — the
  // walked failure rate at each entry point, weighted by how much traffic
  // enters there. The same quantity the node panel calls `errorRate`, at the
  // same boundary a user means by "availability".
  const weightedEntryErrorRate = [...entries.entries()].reduce(
    (sum, [nodeId, rates]) =>
      sum +
      [...rates].reduce(
        (nodeSum, [requestClassId, rps]) =>
          nodeSum +
          rps * (getRatesAt(nodeId, errorRateByNodeRequestClass).get(requestClassId) ?? 0),
        0,
      ),
    0,
  );
  const errorRate = totalRps > 0 ? weightedEntryErrorRate / totalRps : 0;

  // A straight sum, unlike everything above it: cost is provisioned rather
  // than served, so it has no entry point to weight by and no path to walk —
  // every node counts once, whether or not any traffic reaches it.
  const costUnits = Object.values(nodes).reduce((sum, node) => sum + node.costUnits, 0);

  return {
    totalRps,
    p50,
    p95,
    p99,
    byRequestClass,
    errorRate,
    availability: 1 - errorRate,
    costUnits,
  };
};

/**
 * Facts about the ITERATION, and nothing else.
 * Every entry names a node when
 * `getDivergence` found one and fires regardless — `when` is the firing test,
 * `subjects` is what gets named, and for these two the distinction is real.
 */

/** Everything an iteration fact may look at. Read-only: nothing here changes a number. */
interface SolveFacts {
  flow: Flow;
  /** Request classes whose `entryNodeId` names no node in this design — see `getEntryRates`. */
  unreachedRequestClassIds: readonly string[];
  unknownRequestClassValues: readonly UnknownRequestClassValue[];
  /** Values the solve read differently from the design — see `boundSolveInput`. */
  boundedValues: readonly BoundedValue[];
  /** What the last iterations did, for a solve that stopped at the iteration cap and did not grow. */
  lastIterations: StallReading | undefined;
  getNodeName: (nodeId: string) => string;
}

interface SolveIssue {
  ruleId: string;
  /** Whether a config file can stop it from blocking a build. */
  isSwitchable: boolean;
  severity: Severity;
  title: string;
  /**
   * A function of the facts, not a fixed string. These are claims about ONE
   * solve, and the specific number is most of what makes them useful — "load
   * keeps growing" is a category, "at 4.2× its own capacity" is an issue.
   * Entries with nothing to quote spell it `() =>`, which keeps one shape.
   */
  message: (facts: SolveFacts) => string;
  /** The two texts are static on purpose: they explain the CLASS. See `Issue`. */
  meaning: string;
  howToFix: string;
  /** The fix for this design, with its names, where one can be found. `kzkt explain` shows `howToFix`. */
  describeFixInDesign?: (facts: SolveFacts) => string | undefined;
  /** Whether this applies at all. The firing test, and the only one. */
  when: (facts: SolveFacts) => boolean;
  /**
   * What it names. Legitimately empty — a solve that never settles is worth
   * reporting whether or not `getDivergence` could pick a node to blame, so
   * `when` has already decided it fires.
   */
  subjects: (facts: SolveFacts) => IssueSubject[];
}

const toNodeSubjects = (ids: readonly string[]): IssueSubject[] =>
  ids.map((id) => ({ kind: "node", id }));

const listDivergentSubjects = ({ flow }: SolveFacts): IssueSubject[] =>
  toNodeSubjects(flow.divergence ? [flow.divergence.nodeId] : []);

const listLoopSubjects = (facts: SolveFacts): IssueSubject[] =>
  facts.flow.divergingCycle
    ? toNodeSubjects(facts.flow.divergingCycle.nodeIds)
    : listDivergentSubjects(facts);

const formatNameList = (names: readonly string[]): string => {
  const rest = [...names];
  const last = rest.pop() ?? "";
  return rest.length === 0 ? last : `${rest.join(", ")} and ${last}`;
};

/**
 * Past this, a capacity ratio is quoted as a bound rather than a figure.
 *
 * A runaway loop reaches ratios like 4e18 by the iteration cap — the load is
 * doubling every round and the cap is 64. Printing those digits would claim a
 * precision the last pass does not have, in an issue whose own `meaning` says
 * the numbers are not a settled answer. "Past 1000×" is the honest amount of
 * detail, and it is the same thing a user would take from the digits anyway.
 */
const MAX_QUOTED_MULTIPLE = 1000;

/**
 * `toFixed` rather than `toLocaleString`: `solve()` must not read a locale.
 * Non-finite lands in the bounded branch too — an overflowed ratio is still
 * "enormous", and `NaN×` would read as a crash.
 */
const formatMultiple = (ratio: number): string =>
  Number.isFinite(ratio) && ratio < MAX_QUOTED_MULTIPLE
    ? `at ${ratio.toFixed(1)}×`
    : `past ${String(MAX_QUOTED_MULTIPLE)}×`;

/** The node furthest past its capacity, by name. A growth per pass is about the method, so it is not quoted. */
const formatWorstClause = ({ flow, getNodeName }: SolveFacts): string =>
  flow.divergence?.kind === "over-capacity"
    ? ` ${getNodeName(flow.divergence.nodeId)} is ${formatMultiple(flow.divergence.trafficIntensity)} its capacity.`
    : "";

const describeGrowth = ({ flow, getNodeName }: SolveFacts): string => {
  const cycle = flow.divergingCycle;
  if (!cycle) {
    return "The chain of calls is too long to follow to its end, so the load does not come to one figure.";
  }
  const names = formatNameList(cycle.nodeIds.map(getNodeName));
  if (cycle.kind === "limited") {
    return `${names} send load to each other, and the load grows faster than their capacity limits stop it.`;
  }
  const noneOfThem = cycle.nodeIds.length === 2 ? "neither" : "none of them";
  return `${names} send load to each other, and ${noneOfThem} has a capacity limit, so the load grows with no end.`;
};

/** The nodes that the text of "Figures keep moving" names. */
const listMovingSubjects = ({ lastIterations }: SolveFacts): IssueSubject[] => {
  const cause = lastIterations?.cause;
  const causeIds =
    cause === undefined
      ? []
      : cause.kind === "retried-into-refusing"
        ? [cause.callerId, cause.targetId]
        : cause.kind === "loop"
          ? cause.nodeIds
          : [cause.nodeId];
  const mostMovingIds = lastIterations?.movement ? [lastIterations.movement.nodeId] : [];
  return toNodeSubjects([...new Set([...mostMovingIds, ...causeIds])]);
};

/** Stopped at the iteration cap with no load that grows, and no wait cycle with no end to say instead. */
const isStalled = ({ flow }: SolveFacts): boolean =>
  (flow.status === "oscillating" || flow.status === "unfinished") &&
  flow.unsettledCycleNodeIds.length === 0;

const SOLVE_ISSUES: readonly SolveIssue[] = [
  {
    ruleId: "solve.did-not-converge",
    isSwitchable: false,
    severity: "error",
    title: "Load never settles",
    message: (facts) => `${describeGrowth(facts)}${formatWorstClause(facts)}`,
    meaning:
      "The figures for these nodes have no end value, so do not rely on them. Each one shows “—” until the load settles.",
    howToFix:
      "Remove one edge in the cycle, or give one of its nodes a capacity limit, such as a rate limit. If the design is a long chain, make the chain shorter.",
    when: ({ flow }) => flow.status === "diverging",
    subjects: listLoopSubjects,
  },
  {
    ruleId: "solve.request-class-source-missing",
    isSwitchable: false,
    severity: "error",
    title: "Traffic that enters nowhere",
    message: ({ unreachedRequestClassIds }) =>
      `${unreachedRequestClassIds.length === 1 ? "A request class enters" : `${String(unreachedRequestClassIds.length)} request classes enter`} at a node this design does not have, so ${unreachedRequestClassIds.length === 1 ? "it adds" : "they add"} no load: ${unreachedRequestClassIds.join(", ")}.`,
    meaning:
      "The traffic of this request class is not in any figure. So the design looks less busy than your traffic settings say.",
    howToFix:
      'Open the request classes, and under "Enters at" choose a node that is in this design. Or remove the request class.',
    when: ({ unreachedRequestClassIds }) => unreachedRequestClassIds.length > 0,
    subjects: () => [],
  },
  {
    ruleId: "solve.unknown-request-class",
    isSwitchable: true,
    severity: "warn",
    title: "Request class not declared",
    message: ({ unknownRequestClassValues }) =>
      unknownRequestClassValues.map(describeUnknownRequestClassValue).join(" "),
    meaning:
      "The solve skips a value for a request class that does not exist. So the figures do not include that value.",
    howToFix:
      "Change the name to a request class of this design, or remove the value. The old name usually comes from a file that someone edited or merged.",
    when: ({ unknownRequestClassValues }) => unknownRequestClassValues.length > 0,
    subjects: ({ unknownRequestClassValues }) => [
      ...new Map(
        unknownRequestClassValues.map(({ subject }) => [`${subject.kind}:${subject.id}`, subject]),
      ).values(),
    ],
  },
  {
    ruleId: "solve.oscillates",
    isSwitchable: false,
    severity: "error",
    title: "Figures keep moving",
    message: ({ lastIterations, getNodeName }) => describeMovement(lastIterations, getNodeName),
    meaning: "No final value was found, so do not rely on these figures.",
    howToFix:
      "Find what keeps the figures moving: a node that adds and removes replicas, a call that is tried again while its target refuses calls, or nodes that call each other. Change it, and see if the figures settle.",
    describeFixInDesign: ({ lastIterations, getNodeName }) =>
      describeFix(lastIterations?.cause, getNodeName),
    // Both stand down for `solve.sync-cycle-latency-unbounded`, which reaches the cap the same way
    // and says why. `supersededBy` is the registry's spelling of this; the solver's own issues
    // are a fixed list, so it is spelled in `when`.
    when: (facts) => isStalled(facts) && facts.lastIterations?.isClose !== true,
    subjects: listMovingSubjects,
  },
  {
    ruleId: "solve.still-converging",
    isSwitchable: true,
    severity: "info",
    title: "Figures close, not exact",
    message: () => "The figures still moved by 1% or less at the end.",
    meaning: "You can use them. They are close to the final value, but not exact.",
    howToFix: "You do not need to change anything.",
    when: (facts) => isStalled(facts) && facts.lastIterations?.isClose === true,
    subjects: listDivergentSubjects,
  },
  {
    ruleId: "solve.sync-cycle-latency-unbounded",
    isSwitchable: false,
    severity: "error",
    title: "Synchronous cycle with no timeout",
    // Nothing to quote: the subjects ARE the answer, and a number would be the
    // last iteration of something that has no last iteration.
    message: () =>
      "These services call each other in a synchronous cycle with no timeout, so the wait never ends.",
    meaning:
      "Each service waits for the next one, and the last waits for the first. So the latency on the board is only the last try of the solve.",
    howToFix:
      "Set a timeout on one call in the cycle, which limits the wait. Or break the cycle, so that the calls go one way.",
    when: ({ flow }) => flow.unsettledCycleNodeIds.length > 0,
    subjects: ({ flow }) => toNodeSubjects(flow.unsettledCycleNodeIds),
  },
  {
    ruleId: "solve.value-out-of-range",
    isSwitchable: true,
    severity: "warn",
    title: "Value outside its range",
    message: ({ boundedValues }) =>
      `The solve read ${boundedValues.length === 1 ? "a value" : `${String(boundedValues.length)} values`} differently from the design: ${boundedValues.map(describeBoundedValue).join("; ")}.`,
    meaning: "The figures use the value that the solve read, and not the one in your design.",
    howToFix: "Change the setting to a value inside its range.",
    when: ({ boundedValues }) => boundedValues.length > 0,
    subjects: ({ boundedValues }) => listUniqueSubjects(boundedValues),
  },
];

const describeFallingValue: Record<KeyedField, (value: number) => string> = {
  fanout: (value) => `its fan-out of ${String(value)}`,
  trafficShare: (value) => `its share of ${String(value)}`,
  timeoutMs: (value) => `its timeout of ${String(value)}ms`,
  retry: (value) => `its retry of ${String(value)} attempts`,
  rateLimitRps: (value) => `its rate limit of ${String(value)} rps`,
};

const formatRequestClassList = (requestClassIds: readonly string[]): string => {
  const quoted = requestClassIds.map((id) => `“${id}”`);
  const last = quoted.pop() ?? "";
  return quoted.length === 0 ? last : `${quoted.join(", ")} and ${last}`;
};

const describeUnknownRequestClassValue = (unknown: UnknownRequestClassValue): string => {
  const kind = unknown.subject.kind;
  const owner = kind === "node" ? "Node" : "Edge";
  if (unknown.field !== "carries") {
    return `${owner} ${unknown.name} names request class “${unknown.requestClassId}”, which no longer exists, so ${describeFallingValue[unknown.field](unknown.value)} falls back to the ${kind}'s default.`;
  }

  const named =
    unknown.requestClassIds.length === 1
      ? `request class ${formatRequestClassList(unknown.requestClassIds)}, which no longer exists`
      : `request classes ${formatRequestClassList(unknown.requestClassIds)}, which no longer exist`;
  return `${owner} ${unknown.name} names ${named}${unknown.isCarryingNothing ? ", so it carries no traffic" : ""}.`;
};

const describeBoundedValue = ({ subject, field, given, used }: BoundedValue): string =>
  `${field}${subject === undefined ? "" : ` on ${subject.id}`} is ${String(given)}, and the solve used ${used === undefined ? "the default" : String(used)}`;

const listUniqueSubjects = (boundedValues: readonly BoundedValue[]): IssueSubject[] => [
  ...new Map(
    boundedValues.flatMap(({ subject }) =>
      subject ? [[`${subject.kind}:${subject.id}`, subject] as const] : [],
    ),
  ).values(),
];

/** What each of the solver's own issues is, with no solve: `kzkt explain` reads it. */
export const SOLVE_ISSUE_CATALOGUE = SOLVE_ISSUES.map(
  ({ ruleId, isSwitchable, severity, title, meaning, howToFix }) => ({
    ruleId,
    isSwitchable,
    severity,
    title,
    meaning,
    howToFix,
  }),
);

const solveIssues = (facts: SolveFacts): Issue[] =>
  SOLVE_ISSUES.filter((spec) => spec.when(facts)).map(
    ({ ruleId, severity, title, message, meaning, howToFix, describeFixInDesign, subjects }) => ({
      ruleId,
      severity,
      title,
      message: message(facts),
      meaning,
      howToFix: describeFixInDesign?.(facts) ?? howToFix,
      subjects: subjects(facts),
    }),
  );
