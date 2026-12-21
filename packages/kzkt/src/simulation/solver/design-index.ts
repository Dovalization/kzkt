import { toRequestClassEntryRates } from "../workload";
import {
  addRequestClassRate,
  type ByRequestClass,
  getRatesAt,
  getRequestClassValue,
  isByRequestClassWrapped,
  type RequestClassRates,
  scaleRates,
  sumRps,
  writeRate,
} from "./by-request-class";
import { getBurstDropShare } from "./finite-queue";
import {
  type Capacity,
  getChargedRps,
  getQueuedServiceRatio,
  getScaledReplicas,
  hasMeasuredServiceTime,
  resolveCapacity,
  type ResolvedCapacity,
  toCapacity,
  writeChargeMultiplier,
  writeCostMultiplier,
  writeServiceRatio,
} from "./node";

import type { PoolWaits } from "./closed-network";
import type { Means } from "./lognormal";
import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { FindingSubject, SolveInput } from "kzkt/simulation/output";

export interface DesignIndexEntry {
  node: NodeInstance;
  component: ComponentDefinition | undefined;
  resolved: ResolvedCapacity;
  capacity: Capacity;
  hasMeasuredServiceTime: boolean;
  stretchFactorByUtilisation: Map<number, number>;
}

/** Retried waits by edge and request class, then by the target's p50, its p99, and the failure rate. */
export type RetriedWaits = Map<
  string,
  Map<number, Map<number, Map<number, (level: number) => number>>>
>;

export interface DesignIndex {
  nodes: ReadonlyMap<string, DesignIndexEntry>;
  edges: readonly Edge[];
  /**
   * A caller that a full shared node holds back keeps the ceiling of its own
   * search. Only the last pass of a solve that ended `oscillating` sets it.
   * `MODEL.md` §8 item 32.
   */
  shouldKeepSearchCeilingAtFullNode: boolean;
  /**
   * The post-order walk's recursion set, grouped by source: every edge
   * eligible to set the CALLER's wait — every `sync` edge, plus an `async`
   * edge whose `awaited` is set. Named for what it feeds: the walk reads the
   * children whose wait it takes from exactly this set. Load never
   * reads it; `advanceIteration` walks `edges` directly.
   */
  awaitedEdges: ReadonlyMap<string, readonly Edge[]>;
  /**
   * Every edge, grouped by the node it lands on, in declaration order — for the
   * readings that ask what fed a node. `findContributorsTo` filtered `design.edges`
   * per node, which is every edge for every node.
   */
  incomingEdges: ReadonlyMap<string, readonly Edge[]>;
  /**
   * The one thing here that comes from the workload rather than the design.
   *
   * It rides along because every consumer of it already holds this index and
   * would otherwise need the workload threaded beside it — a second parameter
   * following the first through the walk, the round and the edge readings, to
   * answer one question. Ids only, so no language-layer field reaches the
   * solver (invariant 10).
   */
  writeRequestClassIds: ReadonlySet<string>;
  /** Every node after each node that sends it load, or nothing where the edges form a cycle. */
  callersFirst: readonly string[] | undefined;
  /** Each node after every node it waits on. */
  calleesFirst: readonly string[];
  /**
   * Each retried call's wait, fitted once for one solve and read at each level it was asked for.
   * The fit and its search are pure functions of the key, so a hit returns the same bits that a
   * fresh fit would, and a new index starts empty.
   */
  retriedWaits: RetriedWaits;
  /**
   * The pool wait of each pool below its limit, found once for one solve. The trial walks of the
   * ceiling searches ask again for most of the same pools at the same load.
   */
  poolWaits: PoolWaits;
  /** The mean of each (p50, p99) pair. The holding time asks for the same few pairs in each walk. */
  means: Means;
  /** The nodes that wait on themselves through a synchronous cycle. */
  waitCycleNodeIds: ReadonlySet<string>;
  /** Added to only when the caller of `solve` passed one. */
  work?: SolveWork;
  /**
   * The nodes that are plainly the only source of load for every node they wait
   * on: each of those nodes, at any depth, has one edge into it.
   */
  subtreeOwnerNodeIds: ReadonlySet<string>;
}

/**
 * What one solve did, counted where the caller asks for it: a node walked (a miss of the walk
 * memo), a retried call fitted (a miss of the fit cache), and a trial of a ceiling search. It is
 * instrumentation for tests and the bench. A machine cannot move a count, so a test can bound it
 * exactly where a bound on a time would fail on a slow runner.
 */
export interface SolveWork {
  nodeWalkCount: number;
  fitCount: number;
  trialCount: number;
}

type Graph = Pick<DesignIndex, "nodes" | "awaitedEdges" | "incomingEdges">;

const toCallersFirst = ({ nodes, incomingEdges }: Graph): string[] | undefined => {
  const order: string[] = [];
  const done = new Set<string>();
  const open = new Set<string>();
  const visit = (nodeId: string): boolean => {
    if (done.has(nodeId)) return true;
    if (open.has(nodeId)) return false;
    open.add(nodeId);
    const isAcyclic = (incomingEdges.get(nodeId) ?? []).every((edge) => visit(edge.from.nodeId));
    open.delete(nodeId);
    done.add(nodeId);
    order.push(nodeId);
    return isAcyclic;
  };

  return [...nodes.keys()].every(visit) ? order : undefined;
};

const toCalleesFirst = ({ nodes, awaitedEdges }: Graph): string[] => {
  const order: string[] = [];
  const visited = new Set<string>();
  const visit = (nodeId: string): void => {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    (awaitedEdges.get(nodeId) ?? []).forEach((edge) => visit(edge.to.nodeId));
    order.push(nodeId);
  };
  nodes.forEach((_entry, nodeId) => visit(nodeId));

  return order;
};

const toSubtreeOwnerNodeIds = (
  { awaitedEdges, incomingEdges }: Graph,
  calleesFirst: readonly string[],
): Set<string> => {
  const owners = new Set<string>();
  calleesFirst.forEach((nodeId) => {
    const isSubtreeOwner = (awaitedEdges.get(nodeId) ?? []).every(
      (edge) => owners.has(edge.to.nodeId) && incomingEdges.get(edge.to.nodeId)?.length === 1,
    );
    if (isSubtreeOwner) owners.add(nodeId);
  });

  return owners;
};

/**
 * Tarjan's strongly connected components, in one pass over the awaited edges. A node waits on
 * itself when its component holds another node, or when it calls itself.
 */
const toWaitCycleNodeIds = ({ nodes, awaitedEdges }: Graph): Set<string> => {
  const indexById = new Map<string, number>();
  const lowestReachable = new Map<string, number>();
  const open: string[] = [];
  const onOpen = new Set<string>();
  const cycling = new Set<string>();

  const visit = (nodeId: string): void => {
    const index = indexById.size;
    indexById.set(nodeId, index);
    lowestReachable.set(nodeId, index);
    open.push(nodeId);
    onOpen.add(nodeId);

    for (const edge of awaitedEdges.get(nodeId) ?? []) {
      const targetId = edge.to.nodeId;
      if (targetId === nodeId) cycling.add(nodeId);
      if (!indexById.has(targetId)) {
        visit(targetId);
        lowestReachable.set(
          nodeId,
          Math.min(lowestReachable.get(nodeId) ?? index, lowestReachable.get(targetId) ?? index),
        );
      } else if (onOpen.has(targetId)) {
        lowestReachable.set(
          nodeId,
          Math.min(lowestReachable.get(nodeId) ?? index, indexById.get(targetId) ?? index),
        );
      }
    }

    if (lowestReachable.get(nodeId) !== index) return;
    const component = open.splice(open.lastIndexOf(nodeId));
    component.forEach((member) => onOpen.delete(member));
    if (component.length > 1) component.forEach((member) => cycling.add(member));
  };

  for (const nodeId of nodes.keys()) if (!indexById.has(nodeId)) visit(nodeId);
  return new Set([...cycling].filter((nodeId) => nodes.has(nodeId)));
};

export function buildDesignIndex(
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  writeRequestClassIds: ReadonlySet<string>,
  work?: SolveWork,
): DesignIndex {
  const nodes = new Map<string, DesignIndexEntry>(
    design.nodes.map((node) => {
      const component = components.get(node.componentId);
      const resolved = resolveCapacity(node, component);
      const capacity = toCapacity(node.replicas, resolved);
      return [
        node.id,
        {
          node,
          component,
          resolved,
          capacity,
          hasMeasuredServiceTime: hasMeasuredServiceTime(node, component),
          stretchFactorByUtilisation: new Map<number, number>(),
        },
      ];
    }),
  );

  const awaitedEdges = design.edges
    .filter((edge) => edge.mode === "sync" || edge.awaited === true)
    .reduce((byNode, edge) => {
      byNode.set(edge.from.nodeId, [...(byNode.get(edge.from.nodeId) ?? []), edge]);
      return byNode;
    }, new Map<string, Edge[]>());

  const incomingEdges = design.edges.reduce((byTarget, edge) => {
    const intoTarget = byTarget.get(edge.to.nodeId);
    if (intoTarget) intoTarget.push(edge);
    else byTarget.set(edge.to.nodeId, [edge]);
    return byTarget;
  }, new Map<string, Edge[]>());

  const graph = { nodes, awaitedEdges, incomingEdges };
  const callersFirst = toCallersFirst(graph);
  const calleesFirst = toCalleesFirst(graph);

  return {
    ...graph,
    edges: design.edges,
    writeRequestClassIds,
    callersFirst,
    calleesFirst,
    waitCycleNodeIds: callersFirst ? new Set<string>() : toWaitCycleNodeIds(graph),
    subtreeOwnerNodeIds: toSubtreeOwnerNodeIds(graph, calleesFirst),
    retriedWaits: new Map(),
    poolWaits: new Map(),
    means: new Map(),
    ...(work && { work }),
    shouldKeepSearchCeilingAtFullNode: false,
  };
}

const getThroughputShare = (
  entry: DesignIndexEntry | undefined,
  rates: RequestClassRates,
  writeRequestClassIds: ReadonlySet<string>,
): number => {
  if (!entry || entry.resolved.replicaCapacityRps <= 0) return 1;

  const offeredTotal = sumRps(rates);
  const effectiveRps = getCapacityAt(entry, offeredTotal).effectiveRps;
  if (effectiveRps <= 0) return 0;

  const admittedRps = effectiveRps * entry.resolved.shedAbove;

  const chargedOffered = getChargedRpsAt(entry, rates, writeRequestClassIds, offeredTotal);

  const admittedShare = chargedOffered > admittedRps ? admittedRps / chargedOffered : 1;
  const burstDropShare = getBurstDropShare(entry.resolved, chargedOffered / effectiveRps);
  return Math.min(admittedShare, 1 - burstDropShare);
};

export const getChargedRpsAt = (
  entry: DesignIndexEntry,
  rates: RequestClassRates,
  writeRequestClassIds: ReadonlySet<string>,
  offeredTotal: number,
): number =>
  getChargedRps(
    sumRps(rates),
    writeRate(rates, writeRequestClassIds),
    writeChargeMultiplier(
      entry.component?.archetype,
      getScaledReplicas(entry.node, entry.resolved, offeredTotal),
      getCapacityAt(entry, offeredTotal),
      entry.resolved,
    ),
  );

export const getQueuedServiceRatioAt = (
  entry: DesignIndexEntry,
  rates: RequestClassRates,
  writeRequestClassIds: ReadonlySet<string>,
  offeredTotal: number,
): number =>
  getQueuedServiceRatio({
    offeredRps: sumRps(rates),
    writeRps: writeRate(rates, writeRequestClassIds),
    replicationFactor: writeCostMultiplier(
      entry.component?.archetype,
      getScaledReplicas(entry.node, entry.resolved, offeredTotal),
      getCapacityAt(entry, offeredTotal),
    ),
    writeServiceRatio: writeServiceRatio(entry.resolved),
  });

export const getCapacityAt = (entry: DesignIndexEntry, offeredRps: number): Capacity =>
  entry.node.autoscale === undefined
    ? entry.capacity
    : toCapacity(getScaledReplicas(entry.node, entry.resolved, offeredRps), entry.resolved);

/**
 * What a node lets in of the rates offered to it: each request class up to its stated rate
 * limit, and the rest refused at once. A bare limit is shared across the classes in
 * proportion. With no limit, the rates themselves, so the arithmetic is unchanged.
 */
export const getConformingRates = (
  entry: DesignIndexEntry | undefined,
  rates: RequestClassRates,
): RequestClassRates => {
  const rateLimitRps = entry?.node.rateLimitRps;
  if (rateLimitRps === undefined) return rates;

  if (!isByRequestClassWrapped(rateLimitRps)) {
    const offeredTotal = sumRps(rates);
    return offeredTotal > rateLimitRps ? scaleRates(rates, rateLimitRps / offeredTotal) : rates;
  }

  return new Map(
    [...rates].map(([requestClassId, rate]) => {
      const classLimitRps = getRequestClassValue(rateLimitRps, requestClassId);
      return [requestClassId, classLimitRps === undefined ? rate : Math.min(rate, classLimitRps)];
    }),
  );
};

export const sumConformingRpsAt = (
  entry: DesignIndexEntry | undefined,
  nodeId: string,
  byNode: ReadonlyMap<string, RequestClassRates>,
): number => sumRps(getConformingRates(entry, getRatesAt(nodeId, byNode)));

export const getThroughputAt = (
  nodeId: string,
  designIndex: DesignIndex,
  rates: RequestClassRates,
): RequestClassRates => {
  const entry = designIndex.nodes.get(nodeId);
  const conforming = getConformingRates(entry, rates);
  const fraction = getThroughputShare(entry, conforming, designIndex.writeRequestClassIds);

  return new Map([...conforming].map(([id, rate]) => [id, rate * fraction]));
};

export const getThroughputByNode = (
  offered: ReadonlyMap<string, RequestClassRates>,
  designIndex: DesignIndex,
): Map<string, RequestClassRates> =>
  new Map(
    [...offered.entries()].map(
      ([nodeId, rates]) => [nodeId, getThroughputAt(nodeId, designIndex, rates)] as const,
    ),
  );

export const getEntryRates = (
  input: SolveInput,
  designIndex: DesignIndex,
): Map<string, RequestClassRates> => {
  const entries = new Map<string, RequestClassRates>();

  toRequestClassEntryRates(input.workload, input.trafficFactor ?? 1)
    .filter((entry) => designIndex.nodes.has(entry.source))
    .forEach((entry) => {
      const atSource = entries.get(entry.source) ?? new Map<string, number>();
      addRequestClassRate(atSource, entry.requestClassId, entry.rps);
      entries.set(entry.source, atSource);
    });

  return entries;
};

export const findUnreachedRequestClassIds = (
  input: SolveInput,
  designIndex: DesignIndex,
): readonly string[] =>
  input.workload.requestClasses
    .filter((requestClass) => !designIndex.nodes.has(requestClass.entryNodeId))
    .map((requestClass) => requestClass.id);

/** Every request class id the workload declares, in declaration order. */
export const toRequestClassIds = (input: SolveInput): readonly string[] =>
  input.workload.requestClasses.map((each) => each.id);

/** A per request class field whose value a message can quote. */
export type KeyedField = "fanout" | "trafficShare" | "timeoutMs" | "retry" | "rateLimitRps";

/** A node or edge value that names a request class the workload does not declare. */
export type UnknownRequestClassValue =
  | {
      subject: FindingSubject;
      name: string;
      field: "carries";
      requestClassIds: readonly string[];
      /** Every entry of the list is undeclared, so the edge carries nothing. */
      isCarryingNothing: boolean;
    }
  | {
      subject: FindingSubject;
      name: string;
      field: KeyedField;
      requestClassId: string;
      /** The value stated for that class. For `retry`, its attempts. */
      value: number;
    };

const listKeyedValues = <T>(value: ByRequestClass<T> | undefined): (readonly [string, T])[] =>
  value !== undefined && isByRequestClassWrapped(value) ? Object.entries(value.byRequestClass) : [];

const toNodeName = (
  nodeId: string,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const node = design.nodes.find((each) => each.id === nodeId);
  return node?.label ?? components.get(node?.componentId ?? "")?.title ?? nodeId.slice(0, 8);
};

const toEdgeName = (
  edge: Edge,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): string =>
  edge.label ??
  `${toNodeName(edge.from.nodeId, design, components)} → ${toNodeName(edge.to.nodeId, design, components)}`;

export const findUnknownRequestClassValues = (
  input: SolveInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): UnknownRequestClassValue[] => {
  const declaredIds = new Set(toRequestClassIds(input));
  const isUnknown = (requestClassId: string): boolean => !declaredIds.has(requestClassId);

  const nodeValues = input.design.nodes.flatMap((node): UnknownRequestClassValue[] =>
    listKeyedValues(node.rateLimitRps)
      .filter(([requestClassId]) => isUnknown(requestClassId))
      .map(([requestClassId, value]) => ({
        subject: { kind: "node", id: node.id },
        name: toNodeName(node.id, input.design, components),
        field: "rateLimitRps",
        requestClassId,
        value,
      })),
  );

  const edgeValues = input.design.edges.flatMap((edge): UnknownRequestClassValue[] => {
    const subject: FindingSubject = { kind: "edge", id: edge.id };
    const name = toEdgeName(edge, input.design, components);
    const carried = edge.carries ?? [];
    const unknownCarried = carried.filter(isUnknown);
    const keyedValues: (readonly [KeyedField, string, number])[] = [
      ...listKeyedValues(edge.fanout).map(([id, value]) => ["fanout", id, value] as const),
      ...listKeyedValues(edge.trafficShare).map(
        ([id, value]) => ["trafficShare", id, value] as const,
      ),
      ...listKeyedValues(edge.timeoutMs).map(([id, value]) => ["timeoutMs", id, value] as const),
      ...listKeyedValues(edge.retry).map(([id, policy]) => ["retry", id, policy.attempts] as const),
    ];

    return [
      ...(unknownCarried.length === 0
        ? []
        : [
            {
              subject,
              name,
              field: "carries" as const,
              requestClassIds: unknownCarried,
              isCarryingNothing: unknownCarried.length === carried.length,
            },
          ]),
      ...keyedValues
        .filter(([, requestClassId]) => isUnknown(requestClassId))
        .map(([field, requestClassId, value]) => ({
          subject,
          name,
          field,
          requestClassId,
          value,
        })),
    ];
  });

  return [...nodeValues, ...edgeValues];
};

/**
 * Whether a ceiling can limit what a node serves: the node has a pool beside
 * its rate, and it is in no cycle of waits.
 */
export const canCeilingBind = (designIndex: DesignIndex, nodeId: string): boolean => {
  const resolved = designIndex.nodes.get(nodeId)?.resolved;

  return (
    resolved !== undefined &&
    resolved.concurrency > 0 &&
    resolved.replicaCapacityRps > 0 &&
    !resolved.isRateFromConcurrency &&
    !designIndex.waitCycleNodeIds.has(nodeId)
  );
};
