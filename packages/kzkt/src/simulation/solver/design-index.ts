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

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { FindingSubject, SolveInput } from "kzkt/simulation/output";

/**
 * The design, resolved once — and where load enters it.
 *
 * Its own file because both halves of the solve read it and neither owns it:
 * `walk.ts` walks it, `graph.ts` iterates over it, and importing one from the
 * other to reach a type they share would put a cycle between them for no
 * reason.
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
  /**
   * Whether the service-time pair was measured rather than assumed — a fact
   * about the node and its component, answered once here rather than by
   * scanning the component's params on every walk.
   */
  hasMeasuredServiceTime: boolean;
  /** The congestion of this node at each utilisation the solve has asked about. */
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
  /** The nodes that wait on themselves through a synchronous cycle. */
  waitCycleNodeIds: ReadonlySet<string>;
  /**
   * The nodes that are plainly the only source of load for every node they wait
   * on: each of those nodes, at any depth, has one edge into it.
   */
  subtreeOwnerNodeIds: ReadonlySet<string>;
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

const toWaitCycleNodeIds = ({ nodes, awaitedEdges }: Graph): Set<string> => {
  const reaches = (fromId: string, targetId: string, visited: Set<string>): boolean =>
    (awaitedEdges.get(fromId) ?? []).some((edge) => {
      if (edge.to.nodeId === targetId) return true;
      if (visited.has(edge.to.nodeId)) return false;
      visited.add(edge.to.nodeId);
      return reaches(edge.to.nodeId, targetId, visited);
    });

  return new Set([...nodes.keys()].filter((nodeId) => reaches(nodeId, nodeId, new Set())));
};

export function buildDesignIndex(
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  writeRequestClassIds: ReadonlySet<string>,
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
    shouldKeepSearchCeilingAtFullNode: false,
  };
}

/**
 * How much of what arrived actually gets served.
 *
 * Two zeroes that mean opposite things, and conflating them was a real bug.
 * `Capacity.effectiveRps` is `0` both for a client — which declares no
 * `replicaCapacityRps` and is a traffic source rather than a server — and for a node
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
 * `resolved.replicaCapacityRps` is the discriminator, exactly as it is in
 * `toStatus` — whether this thing has a throughput limit at all is a property
 * of the component, not of how many copies are running.
 */
const getThroughputShare = (
  entry: DesignIndexEntry | undefined,
  rates: RequestClassRates,
  writeRequestClassIds: ReadonlySet<string>,
): number => {
  if (!entry || entry.resolved.replicaCapacityRps <= 0) return 1;

  const offeredTotal = sumRps(rates);
  const effectiveRps = getCapacityAt(entry, offeredTotal).effectiveRps;
  if (effectiveRps <= 0) return 0;

  // The shed threshold, not the capacity. `shedAbove` is described by
  // `Baseline` as "utilisation at which it begins shedding rather than
  // queueing" — a behavioural claim, and until now nothing behaved: a store
  // declaring `shedAbove: 0.9` reported `shedding` from 90% while serving
  // every request, so the word on the board meant nothing.
  //
  // A load shedder refuses work BEFORE saturation, on purpose, to keep latency
  // bounded and the queue finite. So the rate it will accept is its shed
  // threshold, and offering more than that gets the excess refused rather than
  // queued. `shedAbove` defaults to 1, which is exactly the old behaviour —
  // shedding only once capacity is genuinely gone.
  const admittedRps = effectiveRps * entry.resolved.shedAbove;

  /*
   * `queueDepth` is deliberately absent from this, and it looks like an
   * omission until the arithmetic is done. It was raised as one.
   *
   * A bounded queue does bound the WAIT — `walk.ts` caps latency at
   * `serviceP99 + queueCapacity ÷ effectiveRps` — so the intuition that a shorter
   * queue should also mean more LOSS is a strong one. M/M/1/K says otherwise.
   * Below saturation a queue blocks essentially nothing at any depth (2e-13 at
   * ρ = 0.95 with the shallowest queue this registry ships), and above it the
   * blocked fraction is exactly `1 − 1/ρ` for a queue of 512 and one of 16384
   * alike: a full queue stays full, so what is lost is the excess arrival rate
   * and the buffer only decides how long the survivors wait.
   *
   * So loss belongs to the capacity and the wait belongs to the
   * queue, and the two really are independent here. What `shedAbove` adds on
   * top is a mild pessimism near the knee — at ρ = 1 this loses 5% where
   * M/M/1/K loses 0.2% — which is the safe direction and a fair stand-in for
   * admission control that fires before the buffer fills.
   */

  /*
   * Charged, because capacity is in read-equivalents and a write costs more
   * than one of them. `writeCostMultiplier` reached `utilisation` and `status`
   * and stopped there, so an unsharded store the face reported at 300% served
   * every request and queued nothing — the model's own derivation said the
   * primary was saturated while its behaviour said it was fine, and every rule
   * keyed on `saturated` fired on a node with nothing wrong in its numbers.
   * scope-simulation-audit N1.
   *
   * The FRACTION is what comes out, so it applies to the real rates: charging
   * the load says how much of it fits, not how much arrived.
   */
  const chargedOffered = getChargedRpsAt(entry, rates, writeRequestClassIds, offeredTotal);

  // Proportional: a node under pressure drops request classes evenly rather than
  // choosing between them. Picking which request class to sacrifice is a real
  // feature (priority shedding) and a different one.
  const admittedShare = chargedOffered > admittedRps ? admittedRps / chargedOffered : 1;
  const burstDropShare = getBurstDropShare(entry.resolved, chargedOffered / effectiveRps);
  return Math.min(admittedShare, 1 - burstDropShare);
};

/**
 * What this node's load costs the fleet, in the read-equivalents its capacity
 * is measured in.
 *
 * A read is served by one replica and a write by every copy of its partition
 * (`writeCostMultiplier`), so a rate map is not directly comparable to
 * `effectiveRps` until the writes in it are charged. Exported because three
 * readers need the same number and had three different answers: `solve.ts` for
 * the face, this file for what gets shed, and `walk.ts` for what queues.
 *
 * The fleet is sized on the CONFORMING load and uncharged, matching `solve.ts` — an
 * autoscaler answers the rate that gets past the rate limit, and it cannot see that a write
 * costs more than a read any more than it can see a hot partition
 * (`getScaledReplicas`).
 */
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

/**
 * How much longer than a read the average request queued at one of this node's
 * machines takes — `getQueuedServiceRatio`, read from the same entry `getChargedRpsAt`
 * reads, so the drain and the charge cannot disagree about which requests are
 * writes or how many copies hold them.
 */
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

/**
 * This node's capacity at the load it is being offered.
 *
 * **The one thing about a node that is NOT fixed for the whole solve**, which
 * is why it is a function where `DesignIndexEntry.capacity` is a field. That
 * field is the fleet at its declared `replicas`, resolved once because it never
 * moves; a node with an autoscaling policy has a fleet that does.
 *
 * Absent policy returns the entry's own object, by reference — so a design that
 * declares no autoscaling does the same arithmetic it always did, and every
 * number it produces is identical to the digit.
 *
 * The circularity is real and the iteration already handles it: capacity
 * depends on offered load, which depends on the retries that failures provoke,
 * which depend on capacity. It converges because the loop is NEGATIVE — more
 * machines means fewer failures means fewer retries means less load to serve —
 * so each round moves less than the last, which is the condition the damped
 * Picard iteration in `graph.ts` was built for.
 */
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

/**
 * The rate a node lets in, summed: what its fleet is sized on. A refused request asks nothing of
 * a scaler. With no limit, exactly the offered rate.
 */
export const sumConformingRpsAt = (
  entry: DesignIndexEntry | undefined,
  nodeId: string,
  byNode: ReadonlyMap<string, RequestClassRates>,
): number => sumRps(getConformingRates(entry, getRatesAt(nodeId, byNode)));

/** What one node serves of the rates it is offered, held by its rate limit and its rate. */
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

/**
 * Where each request class enters, and at what rate.
 *
 * A share scales with the traffic slider and an absolute rate does not, which
 * is the correct behaviour rather than a simplification: turning up user
 * traffic does not speed up your nightly batch job. That rule lives in
 * `../workload` because the reading above the canvas quotes the same
 * numbers; this only groups them by the node they arrive at.
 */
export const getEntryRates = (
  input: SolveInput,
  designIndex: DesignIndex,
): Map<string, RequestClassRates> => {
  const entries = new Map<string, RequestClassRates>();

  toRequestClassEntryRates(input.workload, input.trafficFactor ?? 1)
    // A request class whose `entryNodeId` names no node injects nothing — `advanceIteration`
    // has always dropped it, because the target is not in the map it builds.
    // Keeping it HERE was the defect: `buildSystemMetrics` divides by the entry
    // rates, so a phantom half of the traffic diluted availability to 0.95 on
    // a design where every real request succeeded. Reachable by ordinary use,
    // since removing a node repoints no workload and `assertDesignIntegrity`
    // never sees one (invariant 4).
    // scope-simulation-audit P1.
    .filter((entry) => designIndex.nodes.has(entry.source))
    .forEach((entry) => {
      const atSource = entries.get(entry.source) ?? new Map<string, number>();
      addRequestClassRate(atSource, entry.requestClassId, entry.rps);
      entries.set(entry.source, atSource);
    });

  return entries;
};

/**
 * Request classes the design cannot carry, because nothing in it answers to the node
 * they name.
 *
 * Dropping them silently is what `getEntryRates` used to do by accident and now
 * does on purpose, so this is the half that keeps it from being silent — the
 * traffic a user declared and the board never showed.
 */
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

/**
 * Node and edge values keyed to a request class that no longer exists.
 *
 * Silent otherwise: a key the solve never asks for is read by nothing, and a
 * `carries` list that names only such classes makes the edge carry no traffic.
 */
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
