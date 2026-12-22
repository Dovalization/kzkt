import {
  addRequestClassRate,
  getRatesAt,
  type RequestClassRates,
  scaleRates,
  sumRps,
} from "./by-request-class";
import { getThroughputAt } from "./design-index";
import {
  getAmplification,
  getEdgeAttempts,
  getEdgeBaseRps,
  getEdgeErrorRate,
  getEdgeRetryBudgetShare,
} from "./edge";

import type { DesignIndex } from "./design-index";
import type { IterationFacts } from "./iteration-facts";
import type { Edge } from "kzkt/design/design";

const NO_CEILINGS: ReadonlyMap<string, number> = new Map();

/**
 * The load one edge carries into its target for one request class: what its source
 * serves through it, times the attempts its target's failures cause.
 */
export const getEdgeAttemptedRps = (
  edge: Edge,
  requestClassId: string,
  sourceRate: number,
  designIndex: DesignIndex,
  facts: IterationFacts,
): number => {
  const base = getBaseRps(edge, requestClassId, sourceRate, designIndex);

  return base === 0 ? 0 : base * getEdgeAmplification(edge, requestClassId, facts);
};

export const getBaseRps = (
  edge: Edge,
  requestClassId: string,
  sourceRate: number,
  designIndex: DesignIndex,
): number => {
  const sourceEntry = designIndex.nodes.get(edge.from.nodeId);

  return getEdgeBaseRps(
    edge,
    requestClassId,
    sourceRate,
    sourceEntry?.component,
    sourceEntry?.resolved,
    designIndex.writeRequestClassIds.has(requestClassId),
  );
};

/** The attempts one request on this edge becomes, from the failures of this round. */
export const getEdgeAmplification = (
  edge: Edge,
  requestClassId: string,
  facts: IterationFacts,
): number => {
  const target99 = facts.latencyByNodeRequestClass.get(edge.to.nodeId)?.get(requestClassId) ?? 0;
  const target50 = facts.latencyP50ByNodeRequestClass.get(edge.to.nodeId)?.get(requestClassId) ?? 0;
  const targetErrorRate =
    facts.errorRateByNodeRequestClass.get(edge.to.nodeId)?.get(requestClassId) ?? 0;
  const failure = getEdgeErrorRate(
    edge,
    requestClassId,
    { p50Ms: target50, p99Ms: target99 },
    targetErrorRate,
  );

  return getAmplification(
    failure,
    getEdgeAttempts(edge, requestClassId),
    getEdgeRetryBudgetShare(edge, requestClassId),
  );
};

/**
 * The load each node is offered, carried down the graph in one pass: each node
 * serves its load under its rate and under its ceiling, and each node it calls
 * is offered what that sends. Nothing where the edges form a cycle.
 */
const getOfferedLoads = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
  ceilings: ReadonlyMap<string, number>,
  loadOf: (edge: Edge, requestClassId: string, sourceRate: number) => number,
): Map<string, RequestClassRates> | undefined => {
  const order = designIndex.callersFirst;
  if (!order) return undefined;

  const offered = new Map<string, RequestClassRates>();
  const served = new Map<string, RequestClassRates>();
  order.forEach((nodeId) => {
    const offeredHere = new Map(entries.get(nodeId) ?? []);
    (designIndex.incomingEdges.get(nodeId) ?? []).forEach((edge) => {
      getRatesAt(edge.from.nodeId, served).forEach((rate, requestClassId) => {
        const load = loadOf(edge, requestClassId, rate);
        if (load !== 0) addRequestClassRate(offeredHere, requestClassId, load);
      });
    });
    offered.set(nodeId, offeredHere);

    const capacityOnlyServed = getThroughputAt(nodeId, designIndex, offeredHere);
    const capacityOnlyServedTotal = sumRps(capacityOnlyServed);
    const ceiling = ceilings.get(nodeId);
    served.set(
      nodeId,
      ceiling !== undefined && ceiling < capacityOnlyServedTotal
        ? scaleRates(capacityOnlyServed, ceiling / capacityOnlyServedTotal)
        : capacityOnlyServed,
    );
  });

  return offered;
};

/** The load each node is offered when every call is made once and no pool binds. */
export const getFirstAttemptLoads = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
): Map<string, RequestClassRates> | undefined =>
  getOfferedLoads(designIndex, entries, NO_CEILINGS, (edge, requestClassId, sourceRate) =>
    getBaseRps(edge, requestClassId, sourceRate, designIndex),
  );

/** The load each node is offered when every retried call spends all the attempts its budget allows. */
export const getAllAttemptLoads = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
): Map<string, RequestClassRates> | undefined =>
  getOfferedLoads(
    designIndex,
    entries,
    NO_CEILINGS,
    (edge, requestClassId, sourceRate) =>
      getBaseRps(edge, requestClassId, sourceRate, designIndex) *
      getAmplification(
        1,
        getEdgeAttempts(edge, requestClassId),
        getEdgeRetryBudgetShare(edge, requestClassId),
      ),
  );

/** The load each node is offered next, from the ceilings and the attempts a round found. */
export const getNextLoads = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, RequestClassRates>,
  ceilings: ReadonlyMap<string, number>,
  facts: IterationFacts,
): Map<string, RequestClassRates> | undefined =>
  getOfferedLoads(designIndex, entries, ceilings, (edge, requestClassId, sourceRate) =>
    getEdgeAttemptedRps(edge, requestClassId, sourceRate, designIndex, facts),
  );
