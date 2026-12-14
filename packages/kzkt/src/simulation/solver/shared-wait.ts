import {
  addRequestClassRate,
  getRatesAt,
  type RequestClassRates,
  scaleRates,
  sumRps,
} from "./by-request-class";
import { STEP_MARGIN } from "./ceiling-search";
import { type ClosedNetwork, getClosedNetworkRps } from "./closed-network";
import { getCapacityAt, getChargedRpsAt, getConformingRates } from "./design-index";
import {
  buildClosedNetworks,
  type CeilingTerms,
  getFullQueueWaitMeanMs,
  getPoolCeilingTerms,
  type IterationState,
  listEffectiveHoldingTimeMeanMs,
} from "./iteration-facts";

import type { DesignIndex } from "./design-index";
import type { Edge } from "kzkt/design/design";

/** A caller of a node held at its step, as one pass of the round left it. */
export interface StepCaller {
  nodeId: string;
  threads: number;
  /** Its mean hold with the node it shares just below the step. */
  holdMs: number;
  /** The calls it makes to the shared node for each request it serves. */
  callsPerRequest: number;
  /** The most it serves with no ceiling of its own. */
  demandRps: number;
  /** One replica's pool as a closed network, where the node has one. */
  network?: ClosedNetwork;
}

const BISECTION_ROUNDS = 100;

const getThroughputRpsAt = (waitMs: number, caller: StepCaller): number => {
  const { network } = caller;
  const poolRps = network
    ? (caller.threads / network.threadCount) *
      getClosedNetworkRps({
        ...network,
        callWaitMeanMs: network.callWaitMeanMs + caller.callsPerRequest * waitMs,
      })
    : (caller.threads * 1000) / (caller.holdMs + caller.callsPerRequest * waitMs);
  return Math.min(caller.demandRps, poolRps);
};

export interface SharedWaitSplit {
  waitMs: number;
  rates: Map<string, number>;
  isNodeFull: boolean;
}

/**
 * Each caller's rate where each call to the node they share waits the same
 * time, and together they put no more than `stepLoad` on it.
 *
 * The node has one queue, so a call from each caller waits the same time in
 * it. Each caller then serves its threads over its own hold and that wait,
 * once for each call it makes. The wait is zero where the callers fit below
 * the step, and no more than `maxWaitMs`, the most the node's queue holds.
 */
export const getSharedWaitSplit = (
  callers: readonly StepCaller[],
  stepLoad: number,
  maxWaitMs: number,
): SharedWaitSplit => {
  const getLoadAt = (waitMs: number): number =>
    callers.reduce(
      (sum, caller) => sum + caller.callsPerRequest * getThroughputRpsAt(waitMs, caller),
      0,
    );
  const target = Math.max(0, stepLoad);
  const findUpperWaitMs = (waitMs: number): number =>
    getLoadAt(waitMs) <= target || waitMs > Number.MAX_SAFE_INTEGER
      ? waitMs
      : findUpperWaitMs(waitMs * 2);
  const [low, high] =
    getLoadAt(0) <= target
      ? [0, 0]
      : Array.from({ length: BISECTION_ROUNDS }).reduce<[number, number]>(
          ([below, above]) => {
            const middle = (below + above) / 2;
            return getLoadAt(middle) > target ? [middle, above] : [below, middle];
          },
          [0, findUpperWaitMs(1)],
        );
  const waitMs = Math.min((low + high) / 2, maxWaitMs);

  return {
    waitMs,
    rates: new Map(callers.map((caller) => [caller.nodeId, getThroughputRpsAt(waitMs, caller)])),
    isNodeFull: getLoadAt(maxWaitMs) > target,
  };
};

/** A caller's rate at the shared wait, the wait for each call, and the calls that wait. */
export interface SharedWait {
  rps: number;
  waitMs: number;
  edges: readonly Edge[];
  /** The callers fill the node at the wait of its full queue, so it refuses the rest. */
  isNodeFull: boolean;
  /** What `rps` divides the threads by: the hold below the step, and the shared wait in the pool wait. */
  terms: CeilingTerms;
}

/**
 * A caller's ceiling terms at the shared wait. The hold is the hold below the step, split as the
 * walk splits it, and the pool wait is what is left of `threads ÷ rps`: the shared wait of each
 * call, which the walk below the step does not see, and the contention of a closed network.
 */
const toSharedWaitTerms = (
  caller: StepCaller,
  rps: number,
  belowStep: CeilingTerms | undefined,
): CeilingTerms => {
  const ownWorkMs = belowStep?.ownWorkMs ?? 0;
  const callWaitMs = belowStep?.callWaitMs ?? caller.holdMs;
  const holdingTimeMeanMs = ownWorkMs + callWaitMs;
  const threadsHeldMs = rps > 0 ? (caller.threads / rps) * 1000 : 0;

  return {
    threads: caller.threads,
    holdingTimeMeanMs,
    ownWorkMs,
    callWaitMs,
    poolWaitMeanMs: Math.max(0, threadsHeldMs - holdingTimeMeanMs),
  };
};

/** What one pass of the round knows, for the callers of each node a ceiling stepped on. */
export interface CeilingPass {
  designIndex: DesignIndex;
  entries: ReadonlyMap<string, RequestClassRates>;
  /** Each node whose ceiling search closed against a callee's queue, and that callee. */
  steps: readonly { callerId: string; stepNodeId: string }[];
  /** What each node serves under the ceilings the pass set. */
  settled: ReadonlyMap<string, RequestClassRates>;
  /** The most each node serves with no ceiling of its own, for each node with a thread pool to share. */
  getDemandRpsAt: (nodeId: string) => number | undefined;
  threadsAt: (nodeId: string) => number;
  getLoadOn: (edge: Edge, sourceRates: RequestClassRates) => number;
  /** The round's walk under the ceilings the pass set. */
  walked: IterationState;
}

/**
 * The round's walk with this node held below its step, where its queue is not
 * yet full: the shared wait stands for that queue.
 */
const buildStateBelowStep = (pass: CeilingPass, nodeId: string): IterationState => {
  const { designIndex, walked } = pass;
  const entry = designIndex.nodes.get(nodeId);
  const conformingHere = getConformingRates(entry, getRatesAt(nodeId, walked.offered));
  const conformingTotal = sumRps(conformingHere);
  if (!entry || conformingTotal <= 0) return walked;
  const load = getChargedRpsAt(
    entry,
    conformingHere,
    designIndex.writeRequestClassIds,
    conformingTotal,
  );
  const stepLoad = getCapacityAt(entry, conformingTotal).effectiveRps * (1 - STEP_MARGIN);
  if (load <= stepLoad) return walked;

  // At its step the node refuses nothing: the load that fills its queue is below its limit.
  return {
    ...walked,
    offered: new Map([...walked.offered, [nodeId, scaleRates(conformingHere, stepLoad / load)]]),
  };
};

/**
 * The rate and the wait of each caller of a node that a ceiling closed on the
 * step of, where two or more callers with a thread pool share it. A caller
 * absent from the answer keeps what the pass gave it.
 *
 * The pass searches the callers one by one, so the first caller takes the step
 * and the next gets what is left, or the first gives up what the next does not
 * take. One shared wait at the node removes the order.
 */
export const findSharedWaits = (pass: CeilingPass): Map<string, SharedWait> => {
  const { designIndex, settled } = pass;
  const offeredUnderCallers = new Map(
    [...settled.keys()].map((nodeId): [string, RequestClassRates] => {
      const offered = new Map(pass.entries.get(nodeId) ?? []);
      (designIndex.incomingEdges.get(nodeId) ?? []).forEach((edge) => {
        const sourceRates = settled.get(edge.from.nodeId);
        if (sourceRates)
          sourceRates.forEach((rate, requestClassId) => {
            const load = pass.getLoadOn(edge, new Map([[requestClassId, rate]]));
            if (load !== 0) addRequestClassRate(offered, requestClassId, load);
          });
      });
      return [nodeId, offered];
    }),
  );
  const findCallerEdges = (nodeId: string): Edge[] =>
    (designIndex.incomingEdges.get(nodeId) ?? []).filter(
      (edge) =>
        (designIndex.awaitedEdges.get(edge.from.nodeId) ?? []).includes(edge) &&
        pass.getDemandRpsAt(edge.from.nodeId) !== undefined,
    );
  const sharedNodeIds = [
    ...new Set(
      pass.steps
        .filter(({ callerId, stepNodeId }) =>
          findCallerEdges(stepNodeId).some((edge) => edge.from.nodeId === callerId),
        )
        .map(({ stepNodeId }) => stepNodeId),
    ),
  ].filter((nodeId) => new Set(findCallerEdges(nodeId).map((edge) => edge.from.nodeId)).size > 1);

  return sharedNodeIds.reduce((rates, sharedId) => {
    const edges = findCallerEdges(sharedId).filter((edge) => !rates.has(edge.from.nodeId));
    const callerIds = [...new Set(edges.map((edge) => edge.from.nodeId))];
    if (callerIds.length < 2) return rates;

    const entry = designIndex.nodes.get(sharedId);
    const offered = offeredUnderCallers.get(sharedId);
    if (!entry || !offered) return rates;
    const offeredTotal = sumRps(offered);
    const conforming = getConformingRates(entry, offered);
    const conformingTotal = sumRps(conforming);
    const charged = getChargedRpsAt(
      entry,
      conforming,
      designIndex.writeRequestClassIds,
      conformingTotal,
    );
    const rate = getCapacityAt(entry, conformingTotal).effectiveRps;
    if (charged <= 0) return rates;
    // The limit holds what the node lets in below the load that fills its queue.
    const isHeldBelowStepByLimit =
      conformingTotal < offeredTotal && charged < rate * (1 - STEP_MARGIN);
    if (isHeldBelowStepByLimit) return rates;

    const belowStep = buildStateBelowStep(pass, sharedId);
    const holds = listEffectiveHoldingTimeMeanMs(designIndex, belowStep, callerIds);
    const holdsBelowStep = getPoolCeilingTerms(designIndex, belowStep, callerIds);
    const networks = buildClosedNetworks(designIndex, belowStep, callerIds);
    const loads = callerIds.map((nodeId) => {
      const servedRates = settled.get(nodeId) ?? new Map<string, number>();
      return edges
        .filter((edge) => edge.from.nodeId === nodeId)
        .reduce((sum, edge) => sum + pass.getLoadOn(edge, servedRates), 0);
    });
    const callers = callerIds.flatMap((nodeId, index): StepCaller[] => {
      const throughputRps = sumRps(settled.get(nodeId) ?? new Map<string, number>());
      const demandRps = pass.getDemandRpsAt(nodeId);
      if (demandRps === undefined || throughputRps <= 0) return [];
      return [
        {
          nodeId,
          threads: pass.threadsAt(nodeId),
          holdMs: holds[index] ?? 0,
          callsPerRequest: (loads[index] ?? 0) / throughputRps,
          demandRps,
          ...(networks[index] ? { network: networks[index] } : {}),
        },
      ];
    });
    if (callers.length < 2) return rates;

    const callersLoad = callers.reduce(
      (sum, caller) => sum + (loads[callerIds.indexOf(caller.nodeId)] ?? 0),
      0,
    );
    const stepLoad =
      (rate * (1 - STEP_MARGIN) * conformingTotal) / charged - (offeredTotal - callersLoad);
    // The load from outside the callers fills the node by itself.
    if (stepLoad <= 0) return rates;
    // Each call the callers hold waits in the node's queue, so the wait cannot
    // pass that of its full queue: past that the node refuses the rest.
    const {
      waitMs,
      rates: split,
      isNodeFull,
    } = getSharedWaitSplit(
      callers,
      stepLoad,
      getFullQueueWaitMeanMs(designIndex, belowStep, sharedId),
    );
    callers.forEach((caller) => {
      const rps = split.get(caller.nodeId) ?? 0;
      rates.set(caller.nodeId, {
        rps,
        waitMs,
        edges: edges.filter((edge) => edge.from.nodeId === caller.nodeId),
        isNodeFull,
        terms: toSharedWaitTerms(caller, rps, holdsBelowStep.get(caller.nodeId)),
      });
    });
    return rates;
  }, new Map<string, SharedWait>());
};
