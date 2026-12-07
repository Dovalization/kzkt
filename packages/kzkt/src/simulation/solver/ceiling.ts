import {
  addSegmentRate,
  ratesAt,
  scaledBy,
  type SegmentRates,
  totalRate,
  totalRateAt,
} from "./by-segment";
import {
  bracketBelow,
  type CeilingSearchRoot,
  narrowed,
  type Point,
  type PoolSearch,
  STEP_MARGIN,
  type Switch,
} from "./ceiling-search";
import { capacityAt, chargedLoad, servedAt, servedRates } from "./design-index";
import {
  attemptMultiplier,
  edgeAttempts,
  edgeContribution,
  edgeFailureRate,
  edgeRetryBudget,
} from "./edge";
import { nextScaleAt, scaledReplicas } from "./node";
import { sharedWaits } from "./shared-wait";
import {
  type CycleSeed,
  meanHoldIn,
  meanHolds,
  meanHoldsIn,
  resolveRoundFacts,
  resolveRoundFactsAfterChange,
  resolveRoundFactsAndHolds,
  type RoundFacts,
} from "./walk";

import type { DesignIndex } from "./design-index";
import type { Edge } from "kzkt/design/design";

/**
 * What one round serves: each node at the lower of its rate and its thread
 * pool over its hold.
 *
 * The rate half is `servedRates`, a function of the node alone. The pool half
 * is not: a node's hold includes its wait on what it calls, and that wait
 * depends on how much the node itself sends there. A ceiling read from last
 * round's hold therefore lags its own effect and bounces between rounds. So
 * each round solves every ceiling inside itself, from the offered rates of that
 * round, and the fixed point stays a function of offered load alone.
 */

const NO_CEILINGS: ReadonlyMap<string, number> = new Map();

/** Two sums of one rate differ by less than this share of it. */
const SAME_RATE = 1e-12;

/**
 * The share of a pool's rate at the bounds that a certain check leaves unused.
 * A hold at the bounds was measured up to 0.35% short of the trial's.
 */
const CERTAINTY_MARGIN = 0.05;
/**
 * The share of its rate a pool has to spare, in a trial of one of its callers,
 * for the trial to leave it without a ceiling and not ask for one.
 */
const VERIFY_MARGIN = 0.02;

/** The share of a load by which two rounds can differ and still be walked as one. */
const SAME_LOAD = 1e-3;

const NO_STARTS: ReadonlyMap<string, CeilingSearchRoot> = new Map();

export interface ServedRound {
  served: Map<string, SegmentRates>;
  /** The nodes whose thread pool binds, at the rate each one lets through. */
  ceilings: ReadonlyMap<string, number>;
  /** `RoundState.stepWaits`, as the round set them. */
  stepWaits: ReadonlyMap<string, number>;
  facts: RoundFacts;
  /** Each root the round searched, binding or not: where the next round starts each search. */
  ceilingSearchRoots: ReadonlyMap<string, CeilingSearchRoot>;
  /** The loads of the next round, where the round already worked them out. */
  next?: Map<string, SegmentRates>;
}

export function serveRound(
  designIndex: DesignIndex,
  offered: ReadonlyMap<string, SegmentRates>,
  entries: ReadonlyMap<string, SegmentRates>,
  segmentIds: readonly string[],
  previous: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>> | undefined,
  startAt: ReadonlyMap<string, CeilingSearchRoot> = NO_STARTS,
): ServedRound {
  const rateServed = servedRates(offered, designIndex);
  const rateState = {
    offered,
    served: rateServed,
    ceilings: NO_CEILINGS,
    previous,
  };
  const pooled = designIndex.callersFirst
    ? [...designIndex.nodes.keys()].filter(
        (nodeId) => hasThreadPool(designIndex, nodeId) && totalRateAt(offered, nodeId) > 0,
      )
    : [];
  const {
    facts: rateFacts,
    holds,
    walked,
  } = resolveRoundFactsAndHolds(designIndex, rateState, segmentIds, pooled);
  const next = designIndex.callersFirst
    ? nextLoads(designIndex, entries, NO_CEILINGS, rateFacts)
    : undefined;
  const withRoom = poolsWithRoom(designIndex, rateState, pooled, holds);
  if (
    next &&
    isSameLoad(offered, next) &&
    withRoom.size === pooled.length &&
    isEveryNodeClearOfSteps(designIndex, rateState)
  ) {
    return {
      served: rateServed,
      ceilings: NO_CEILINGS,
      stepWaits: NO_CEILINGS,
      facts: rateFacts,
      ceilingSearchRoots: startAt,
      next,
    };
  }
  const { ceilings, served, ceilingSearchRoots, stepWaits } = solveCeilings(
    designIndex,
    entries,
    rateState,
    rateFacts,
    startAt,
    canCertifyAnyPool(designIndex, pooled, withRoom),
  );
  if (ceilings.size === 0 && stepWaits.size === 0)
    return { served: rateServed, ceilings, facts: rateFacts, ceilingSearchRoots, stepWaits };

  const ceilingState = { offered, served, ceilings, previous, stepWaits };
  const changedNodeIds = new Set([
    ...ceilings.keys(),
    ...designIndex.edges.filter((edge) => stepWaits.has(edge.id)).map((edge) => edge.from.node),
  ]);

  return {
    served,
    ceilings,
    ceilingSearchRoots,
    stepWaits,
    facts: designIndex.callersFirst
      ? resolveRoundFactsAfterChange(walked, ceilingState, segmentIds, changedNodeIds)
      : resolveRoundFacts(designIndex, ceilingState, segmentIds),
  };
}

/**
 * The loads this round was walked at are the loads the next round gets from it
 * when no pool binds, to `SAME_LOAD`. A search asks what a node's pool does at
 * the loads the next round gets, so the round's own walk answers for it only
 * where the two are the same loads.
 */
const isSameLoad = (
  offered: ReadonlyMap<string, SegmentRates>,
  next: ReadonlyMap<string, SegmentRates>,
): boolean =>
  [...next].every(([nodeId, nextRates]) => {
    const offeredRates = ratesAt(offered, nodeId);
    const isNear = (rate: number, other: number): boolean =>
      Math.abs(rate - other) <= SAME_LOAD * Math.max(rate, other);

    return (
      [...nextRates].every(([segmentId, rate]) => isNear(rate, offeredRates.get(segmentId) ?? 0)) &&
      [...offeredRates].every(([segmentId, rate]) => isNear(rate, nextRates.get(segmentId) ?? 0))
    );
  });

/**
 * The pools that are faster than their node's rate by `CERTAINTY_MARGIN`, read
 * from the round's own walk.
 */
const poolsWithRoom = (
  designIndex: DesignIndex,
  rateState: RateState,
  pooled: readonly string[],
  holds: readonly number[],
): Set<string> =>
  new Set(
    pooled.filter((nodeId, index) => {
      const entry = designIndex.nodes.get(nodeId);
      const holdMs = holds[index] ?? 0;
      if (!entry || holdMs <= 0) return true;
      const threads =
        entry.resolved.concurrency *
        scaledReplicas(entry.node, entry.resolved, totalRateAt(rateState.offered, nodeId));

      return (
        (threads / (holdMs / 1000)) * (1 - CERTAINTY_MARGIN) >=
        totalRateAt(rateState.served, nodeId)
      );
    }),
  );

/**
 * No node stands within four times `STEP_MARGIN` of the load that fills its
 * queue. A queue that fills is a step in the hold of each node that waits on
 * it, and a ceiling on a step lies below the step by that margin, so a pool
 * with room in the round's own walk has no ceiling only where no step is near.
 */
const isEveryNodeClearOfSteps = (designIndex: DesignIndex, rateState: RateState): boolean =>
  [...designIndex.nodes].every(([nodeId, entry]) => {
    const offeredHere = ratesAt(rateState.offered, nodeId);
    const offeredTotal = totalRate(offeredHere);
    const rate = capacityAt(entry, offeredTotal).effectiveRps;
    const load = chargedLoad(entry, offeredHere, designIndex.writeSegmentIds, offeredTotal);

    return rate <= 0 || load >= rate || load <= rate * (1 - 4 * STEP_MARGIN);
  });

/**
 * Whether a walk at the upper bounds can clear a node: one pool with room that
 * waits on pools with room only. A hold at the bounds is at least the hold of
 * the round's own walk, so no other node passes there.
 */
const canCertifyAnyPool = (
  designIndex: DesignIndex,
  pooled: readonly string[],
  withRoom: ReadonlySet<string>,
): boolean => {
  const isPooled = new Set(pooled);
  const clear = new Set<string>();
  designIndex.calleesFirst.forEach((nodeId) => {
    const waitsOnlyOnClear = (designIndex.waitEligibleEdges.get(nodeId) ?? []).every((edge) =>
      clear.has(edge.to.node),
    );
    if (waitsOnlyOnClear && (!isPooled.has(nodeId) || withRoom.has(nodeId))) clear.add(nodeId);
  });

  return pooled.some((nodeId) => clear.has(nodeId));
};

/**
 * The load one edge carries into its target for one segment: what its source
 * serves through it, times the attempts its target's failures cause.
 */
export const edgeLoad = (
  edge: Edge,
  segmentId: string,
  sourceRate: number,
  designIndex: DesignIndex,
  facts: RoundFacts,
): number => {
  const base = edgeBase(edge, segmentId, sourceRate, designIndex);

  return base === 0 ? 0 : base * edgeAttemptMultiplier(edge, segmentId, facts);
};

const edgeBase = (
  edge: Edge,
  segmentId: string,
  sourceRate: number,
  designIndex: DesignIndex,
): number => {
  const sourceEntry = designIndex.nodes.get(edge.from.node);

  return edgeContribution(
    edge,
    segmentId,
    sourceRate,
    sourceEntry?.component,
    sourceEntry?.resolved,
    designIndex.writeSegmentIds.has(segmentId),
  );
};

/** The attempts one request on this edge becomes, from the failures of this round. */
const edgeAttemptMultiplier = (edge: Edge, segmentId: string, facts: RoundFacts): number => {
  const target99 = facts.latencyByNodeSegment.get(edge.to.node)?.get(segmentId) ?? 0;
  const target50 = facts.latencyP50ByNodeSegment.get(edge.to.node)?.get(segmentId) ?? 0;
  const targetFailure = facts.failureByNodeSegment.get(edge.to.node)?.get(segmentId) ?? 0;
  const failure = edgeFailureRate(
    edge,
    segmentId,
    { p50Ms: target50, p99Ms: target99 },
    targetFailure,
  );

  return attemptMultiplier(
    failure,
    edgeAttempts(edge, segmentId),
    edgeRetryBudget(edge, segmentId),
  );
};

/** A component with a thread pool of its own, apart from a rate that comes from it. */
const hasThreadPool = (designIndex: DesignIndex, nodeId: string): boolean => {
  const resolved = designIndex.nodes.get(nodeId)?.resolved;

  return (
    resolved !== undefined &&
    resolved.concurrency > 0 &&
    resolved.rpsPerReplica > 0 &&
    !resolved.ceilingFromConcurrency
  );
};

/** What a node waits on, at any depth, each one after the callers it has in the set. */
const waitedOnInOrder = (designIndex: DesignIndex, nodeId: string): string[] => {
  const postOrder: string[] = [];
  const visited = new Set([nodeId]);
  const visit = (callerId: string): void => {
    (designIndex.waitEligibleEdges.get(callerId) ?? []).forEach((edge) => {
      if (visited.has(edge.to.node)) return;
      visited.add(edge.to.node);
      visit(edge.to.node);
      postOrder.push(edge.to.node);
    });
  };
  visit(nodeId);

  return postOrder.reverse();
};

/**
 * The load each node is offered, carried down the graph in one pass: each node
 * serves its load under its rate and under its ceiling, and each node it calls
 * is offered what that sends. Nothing where the edges form a cycle.
 */
const sweptLoads = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, SegmentRates>,
  ceilings: ReadonlyMap<string, number>,
  loadOf: (edge: Edge, segmentId: string, sourceRate: number) => number,
): Map<string, SegmentRates> | undefined => {
  const order = designIndex.callersFirst;
  if (!order) return undefined;

  const offered = new Map<string, SegmentRates>();
  const served = new Map<string, SegmentRates>();
  order.forEach((nodeId) => {
    const offeredHere = new Map(entries.get(nodeId) ?? []);
    (designIndex.incomingEdges.get(nodeId) ?? []).forEach((edge) => {
      ratesAt(served, edge.from.node).forEach((rate, segmentId) => {
        const load = loadOf(edge, segmentId, rate);
        if (load !== 0) addSegmentRate(offeredHere, segmentId, load);
      });
    });
    offered.set(nodeId, offeredHere);

    const rateServed = servedAt(designIndex, nodeId, offeredHere);
    const rateServedTotal = totalRate(rateServed);
    const ceiling = ceilings.get(nodeId);
    served.set(
      nodeId,
      ceiling !== undefined && ceiling < rateServedTotal
        ? scaledBy(rateServed, ceiling / rateServedTotal)
        : rateServed,
    );
  });

  return offered;
};

/** The load each node is offered when every call is made once and no pool binds. */
export const firstAttemptLoads = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, SegmentRates>,
): Map<string, SegmentRates> | undefined =>
  sweptLoads(designIndex, entries, NO_CEILINGS, (edge, segmentId, sourceRate) =>
    edgeBase(edge, segmentId, sourceRate, designIndex),
  );

/** The load each node is offered next, from the ceilings and the attempts a round found. */
export const nextLoads = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, SegmentRates>,
  ceilings: ReadonlyMap<string, number>,
  facts: RoundFacts,
): Map<string, SegmentRates> | undefined =>
  sweptLoads(designIndex, entries, ceilings, (edge, segmentId, sourceRate) =>
    edgeLoad(edge, segmentId, sourceRate, designIndex, facts),
  );

/**
 * For each node, a total rate that no question of this round asks it about.
 *
 * Each node's load is what its callers send when each of them serves as much
 * as any trial lets it, and edge load is linear in the rate its source serves.
 * Nothing where the edges form a cycle, because a bound then needs the bound it
 * feeds.
 */
const upperAsks = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, SegmentRates>,
  rateState: RateState,
  edgeMultiplier: (edge: Edge, segmentId: string) => number,
): UpperBounds | undefined => {
  const order = designIndex.callersFirst;
  if (!order) return undefined;

  const reach = new Map<string, SegmentRates>();
  const asks = new Map<string, number>();
  const offered = new Map<string, SegmentRates>();
  const own = new Map<string, SegmentRates>();
  order.forEach((nodeId) => {
    const sent = new Map(entries.get(nodeId) ?? []);
    (designIndex.incomingEdges.get(nodeId) ?? []).forEach((edge) => {
      ratesAt(reach, edge.from.node).forEach((rate, segmentId) => {
        const base = edgeBase(edge, segmentId, rate, designIndex);
        if (base !== 0) addSegmentRate(sent, segmentId, base * edgeMultiplier(edge, segmentId));
      });
    });
    const servedHere = ratesAt(rateState.served, nodeId);
    const offeredHere = ratesAt(rateState.offered, nodeId);
    const ask = Math.max(totalRate(servedHere), totalRate(sent));
    const offeredTotal = totalRate(offeredHere);
    const raised = (rates: SegmentRates, by: SegmentRates): SegmentRates => {
      const highest = new Map(rates);
      by.forEach((rate, segmentId) => {
        highest.set(segmentId, Math.max(highest.get(segmentId) ?? 0, rate));
      });
      return highest;
    };
    const ownRates = offeredTotal > 0 ? scaledBy(offeredHere, ask / offeredTotal) : new Map();
    reach.set(nodeId, raised(raised(sent, servedHere), ownRates));
    offered.set(nodeId, raised(sent, offeredHere));
    own.set(nodeId, ownRates);
    asks.set(nodeId, ask);
  });

  return { asks, offered, served: reach, own };
};

/**
 * What no trial of a round exceeds: each node's total ask, the rates it is
 * offered and serves, and the rates it serves in its own check at that ask.
 */
interface UpperBounds {
  asks: ReadonlyMap<string, number>;
  offered: ReadonlyMap<string, SegmentRates>;
  served: ReadonlyMap<string, SegmentRates>;
  own: ReadonlyMap<string, SegmentRates>;
}

/**
 * The nodes whose check at their ask keeps up for certain, each with the excess
 * it has there, read from one walk at the upper bounds instead of one trial each.
 *
 * A hold does not shorten with more load, which the search assumes too, so a
 * hold at the bounds is at least the hold of any trial. That holds only where no
 * node waited on can get a ceiling, and where none autoscales: more replicas
 * would lower its congestion as its load grows.
 */
const certified = (
  designIndex: DesignIndex,
  rateState: RateState,
  bounds: UpperBounds,
  candidates: readonly string[],
): Map<string, number> => {
  const holds = meanHoldsIn(
    designIndex,
    {
      offered: bounds.offered,
      served: bounds.served,
      ceilings: NO_CEILINGS,
      previous: rateState.previous,
    },
    { offered: rateState.offered, served: bounds.own, ceilings: NO_CEILINGS, previous: undefined },
    candidates,
  );
  const isCandidate = new Set(candidates);
  const keepsUp = new Map<string, number>();
  const clear = new Map<string, boolean>();
  designIndex.calleesFirst.forEach((nodeId) => {
    const waitsOnlyOnClear = (designIndex.waitEligibleEdges.get(nodeId) ?? []).every(
      (edge) =>
        clear.get(edge.to.node) === true &&
        designIndex.nodes.get(edge.to.node)?.node.autoscale === undefined,
    );
    const entry = designIndex.nodes.get(nodeId);
    const holdMs = holds.get(nodeId);
    const ask = bounds.asks.get(nodeId) ?? 0;
    const capacityRps =
      entry && holdMs !== undefined && holdMs > 0
        ? (entry.resolved.concurrency *
            scaledReplicas(entry.node, entry.resolved, totalRateAt(rateState.offered, nodeId))) /
          (holdMs / 1000)
        : 0;
    const excess = capacityRps * (1 - CERTAINTY_MARGIN) - ask;
    if (isCandidate.has(nodeId) && waitsOnlyOnClear && excess >= 0) keepsUp.set(nodeId, excess);
    clear.set(nodeId, waitsOnlyOnClear && (!isCandidate.has(nodeId) || keepsUp.has(nodeId)));
  });

  return keepsUp;
};

interface RateState {
  offered: ReadonlyMap<string, SegmentRates>;
  served: ReadonlyMap<string, SegmentRates>;
  previous: ReadonlyMap<string, ReadonlyMap<string, CycleSeed>> | undefined;
}

/**
 * Every ceiling of one round, callees first.
 *
 * A node's ceiling is the rate `s` at which its pool lets through exactly what
 * it serves: `s = threads ÷ hold(s)`, searched up to the most its rate allows.
 * Each rate the search tries is a trial walk, in which what the node waits on
 * is offered the load that `s` sends it, so the hold answers to `s` in the same
 * round. The ceiling is a fact about the node and what it waits on, not about
 * how much it is offered now, which is what lets a caller's trial cap a callee
 * it pushes past a ceiling the callee does not reach this round. It binds where
 * the node's rate would let more through.
 */
function solveCeilings(
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, SegmentRates>,
  rateState: RateState,
  rateFacts: RoundFacts,
  startAt: ReadonlyMap<string, CeilingSearchRoot>,
  canCertify: boolean,
): {
  ceilings: Map<string, number>;
  served: Map<string, SegmentRates>;
  ceilingSearchRoots: Map<string, CeilingSearchRoot>;
  stepWaits: Map<string, number>;
} {
  const ceilings = new Map<string, number>();
  const stepWaits = new Map<string, number>();
  const served = new Map(rateState.served);
  const searches = new Map<string, PoolSearch>();
  const searching = new Set<string>();
  const multipliers = new Map<Edge, Map<string, number>>();
  const edgeMultiplier = (edge: Edge, segmentId: string): number => {
    const bySegment = multipliers.get(edge) ?? new Map<string, number>();
    multipliers.set(edge, bySegment);
    const known = bySegment.get(segmentId);
    if (known !== undefined) return known;
    const multiplier = edgeAttemptMultiplier(edge, segmentId, rateFacts);
    bySegment.set(segmentId, multiplier);
    return multiplier;
  };
  const cycling = designIndex.waitCycleNodeIds;
  const bounds = canCertify
    ? upperAsks(designIndex, entries, rateState, edgeMultiplier)
    : undefined;
  const asks = bounds?.asks;
  const hasPoolToCheck = (nodeId: string): boolean =>
    hasThreadPool(designIndex, nodeId) &&
    !cycling.has(nodeId) &&
    totalRateAt(rateState.offered, nodeId) > 0;
  const certain = bounds
    ? certified(
        designIndex,
        rateState,
        bounds,
        [...designIndex.nodes.keys()].filter(hasPoolToCheck),
      )
    : new Map<string, number>();

  const settled = new Map<string, SegmentRates>();
  const reached = new Map<string, SegmentRates>();
  /**
   * What a node serves of the load its callers send. A node the pass has
   * settled serves it under its ceiling. A node it has not reached serves the
   * lower of what the round offers it and what its callers let through. Its own
   * ceiling is not asked, so a trial that reads this starts no search.
   *
   * A trial reads it for each caller outside the nodes it rebuilds, so a node
   * two callers share is loaded by what the other caller sends once the
   * ceilings above it bind. The loads of the round hold the ceilings of the
   * round before, and a node not reached has none of this round above it, so
   * the lower of the two is the load of the round once the loads settle.
   */
  function servedUnderCallerCeilings(nodeId: string): SegmentRates {
    const known = settled.get(nodeId) ?? reached.get(nodeId);
    if (known) return known;

    const offeredHere = new Map(entries.get(nodeId) ?? []);
    (designIndex.incomingEdges.get(nodeId) ?? []).forEach((edge) => {
      servedUnderCallerCeilings(edge.from.node).forEach((rate, segmentId) => {
        const base = edgeBase(edge, segmentId, rate, designIndex);
        if (base !== 0)
          addSegmentRate(offeredHere, segmentId, base * edgeMultiplier(edge, segmentId));
      });
    });
    const letThrough = servedAt(designIndex, nodeId, offeredHere);
    const rateRates = ratesAt(rateState.served, nodeId);
    const servedUnderCallers =
      totalRate(letThrough) < totalRate(rateRates) ? letThrough : rateRates;
    reached.set(nodeId, servedUnderCallers);

    return servedUnderCallers;
  }
  const servedInTrial: Pick<ReadonlyMap<string, SegmentRates>, "get"> = designIndex.callersFirst
    ? { get: servedUnderCallerCeilings }
    : served;

  const nodeExcess = (nodeId: string): ((servedRps: number) => Point) | undefined => {
    const entry = designIndex.nodes.get(nodeId);
    const offeredRates = ratesAt(rateState.offered, nodeId);
    const offeredTotal = totalRate(offeredRates);
    if (!entry || !hasThreadPool(designIndex, nodeId) || cycling.has(nodeId) || offeredTotal <= 0) {
      return undefined;
    }

    const threads =
      entry.resolved.concurrency * scaledReplicas(entry.node, entry.resolved, offeredTotal);
    const waits: { on?: string[] } = {};
    const poolExcess = (poolThreads: number, holdMs: number, rps: number): number =>
      (holdMs > 0 ? poolThreads / (holdMs / 1000) : Infinity) - rps;

    const isNearSwitch = (switches: readonly Switch[]): boolean =>
      switches.some(({ load, at }) => at > load && at * (1 - 2 * STEP_MARGIN) < load);

    return (servedRps) => {
      waits.on ??= waitedOnInOrder(designIndex, nodeId);
      const request = {
        served: servedInTrial,
        nodeId,
        nodeRates: scaledBy(offeredRates, servedRps / offeredTotal),
        waitedOn: waits.on,
      };
      const open = trialState(designIndex, entries, rateState, edgeMultiplier, {
        ...request,
        ceilingBelow: knownCeilingBelow,
      });
      const [holdMs = 0, ...openHolds] = meanHolds(designIndex, open, [
        nodeId,
        ...open.pending.map((callee) => callee.nodeId),
      ]);
      const excess = poolExcess(threads, holdMs, servedRps);
      const hasTightCallee = open.pending.some(
        (callee, index) =>
          poolExcess(callee.threads, openHolds[index] ?? 0, callee.ask) <
          VERIFY_MARGIN * callee.ask,
      );
      /**
       * Each open callee keeps up where this node serves `STEP_MARGIN` more,
       * which loads each of them `STEP_MARGIN` above its ask: the rate a
       * search of its own tries first. One walk asks it of all of them.
       */
      const calleesKeepUpAbove = (): boolean => {
        const above = trialState(designIndex, entries, rateState, edgeMultiplier, {
          ...request,
          nodeRates: scaledBy(offeredRates, servedRps / (1 - STEP_MARGIN) / offeredTotal),
          ceilingBelow: knownCeilingBelow,
        });
        if (isNearSwitch(above.switches)) return false;
        const holds = meanHolds(
          designIndex,
          above,
          above.pending.map((callee) => callee.nodeId),
        );
        const aboveByNode = new Map(
          above.pending.map((callee, index) => [
            callee.nodeId,
            { ...callee, holdMs: holds[index] ?? 0 },
          ]),
        );

        return open.pending.every((callee) => {
          const here = aboveByNode.get(callee.nodeId);
          return (
            here !== undefined &&
            here.ask >= (callee.ask / (1 - STEP_MARGIN)) * (1 - SAME_RATE) &&
            poolExcess(here.threads, here.holdMs, here.ask) >= 0
          );
        });
      };
      const isOpenTrialEnough =
        open.pending.length === 0 ||
        (!isNearSwitch(open.switches) &&
          (!hasTightCallee || (excess >= 0 && calleesKeepUpAbove())));
      if (isOpenTrialEnough) {
        open.pending.forEach((callee) => {
          const calleeSearch = nodeSearch(callee.nodeId);
          calleeSearch.clearTo = Math.max(calleeSearch.clearTo, callee.ask);
        });
      }
      if (isOpenTrialEnough || excess < 0)
        return { rps: servedRps, excess, switches: open.switches };

      const exact = trialState(designIndex, entries, rateState, edgeMultiplier, {
        ...request,
        ceilingBelow,
      });

      return {
        rps: servedRps,
        excess: poolExcess(threads, meanHoldIn(designIndex, exact, nodeId), servedRps),
        switches: exact.switches,
      };
    };
  };

  const nodeSearch = (nodeId: string): PoolSearch => {
    const known = searches.get(nodeId);
    if (known) return known;
    const certainExcess = certain.get(nodeId);
    const certainAsk = asks?.get(nodeId);
    const search: PoolSearch = {
      excess: nodeExcess(nodeId),
      clearTo: 0,
      ...(certainExcess !== undefined && certainAsk !== undefined
        ? { keepsUp: { rps: certainAsk, excess: certainExcess }, clearTo: certainAsk }
        : {}),
    };
    searches.set(nodeId, search);
    return search;
  };

  /** The node's ceiling below `rps` where this round knows it, and `UNKNOWN` where no trial has asked. */
  const knownCeilingBelow = (nodeId: string, rps: number): number | undefined | typeof UNKNOWN => {
    if (searching.has(nodeId)) return undefined;
    const search = nodeSearch(nodeId);
    if (!search.excess) return undefined;
    if (search.ceiling !== undefined) return search.ceiling < rps ? search.ceiling : undefined;
    if (rps <= search.clearTo * (1 + SAME_RATE)) return undefined;
    return ownsItsSubtree(nodeId) ? UNKNOWN : ceilingBelow(nodeId, rps);
  };

  const ownsSubtree = new Map<string, boolean>();
  /**
   * Every node this one waits on gets its load from this node and from those
   * nodes only. A trial of a caller then loads them as a trial of this node
   * does, so the caller's trial can stand in for a check of this node.
   */
  const ownsItsSubtree = (nodeId: string): boolean => {
    if (designIndex.subtreeOwnerNodeIds.has(nodeId)) return true;
    const known = ownsSubtree.get(nodeId);
    if (known !== undefined) return known;
    const waitedOn = waitedOnInOrder(designIndex, nodeId);
    const inside = new Set([nodeId, ...waitedOn]);
    const isSubtreeOwner = waitedOn.every((calleeId) =>
      (designIndex.incomingEdges.get(calleeId) ?? []).every((edge) => inside.has(edge.from.node)),
    );
    ownsSubtree.set(nodeId, isSubtreeOwner);
    return isSubtreeOwner;
  };

  /**
   * The node's ceiling where it lies below `rps`, else nothing. It tries the
   * pool near the root of the round before, or at a rate `STEP_MARGIN` above
   * the rate asked, and searches only where the pool falls short there. A
   * ceiling on a step backs off by that margin, so a pool that keeps up at the
   * rate asked can still have its ceiling below it.
   */
  function ceilingBelow(nodeId: string, rps: number): number | undefined {
    if (searching.has(nodeId)) return undefined;
    const search = nodeSearch(nodeId);
    const { excess } = search;
    if (!excess) return undefined;
    if (search.ceiling !== undefined) return search.ceiling < rps ? search.ceiling : undefined;
    if (rps <= search.clearTo * (1 + SAME_RATE)) return undefined;

    searching.add(nodeId);
    const bracket = bracketBelow(excess, search, startAt.get(nodeId), rps / (1 - STEP_MARGIN));
    if (!bracket && search.keepsUp) {
      search.clearTo = Math.max(search.clearTo, search.keepsUp.rps * (1 - STEP_MARGIN));
    }
    if (bracket) {
      const below = bracket.high
        ? narrowed(excess, {
            low: bracket.low,
            high: bracket.high,
            weightLow: 1,
            weightHigh: 1,
            lastMoved: undefined,
            stalled: 0,
          })
        : bracket.low;
      const isOnStep = below.excess > STEP_MARGIN * below.rps;
      search.root = { rps: below.rps, isOnStep };
      const queueSwitches = (below.switches ?? excess(below.rps).switches ?? []).filter(
        ({ queueOf }) => queueOf !== undefined,
      );
      const filling = queueSwitches.filter(
        ({ load, at }) => load < at && load > at * (1 - 2 * STEP_MARGIN),
      );
      const queues =
        isOnStep && filling.length > 0
          ? filling
          : queueSwitches.filter(({ load, at }) => load >= at);
      const fullest = queues.reduce<Switch | undefined>(
        (most, each) => (most && most.load / most.at >= each.load / each.at ? most : each),
        undefined,
      );
      if (fullest?.queueOf !== undefined) search.stepNodeId = fullest.queueOf;
      search.ceiling = isOnStep ? below.rps * (1 - STEP_MARGIN) : below.rps;
    }
    searching.delete(nodeId);

    return search.ceiling !== undefined && search.ceiling < rps ? search.ceiling : undefined;
  }

  if (designIndex.callersFirst) {
    const asked = new Map<string, { rateRates: SegmentRates; servedUnderCallers: SegmentRates }>();
    const setCeiling = (nodeId: string, ceiling: number | undefined): void => {
      const { rateRates, servedUnderCallers } = asked.get(nodeId) ?? {
        rateRates: new Map<string, number>(),
        servedUnderCallers: new Map<string, number>(),
      };
      if (ceiling === undefined) {
        ceilings.delete(nodeId);
        served.set(nodeId, rateRates);
      } else {
        ceilings.set(nodeId, ceiling);
        served.set(nodeId, scaledBy(rateRates, ceiling / totalRate(rateRates)));
      }
      settled.set(
        nodeId,
        ceiling === undefined
          ? servedUnderCallers
          : scaledBy(servedUnderCallers, ceiling / totalRate(servedUnderCallers)),
      );
    };
    // A node is asked for its ceiling at the load its callers send where that
    // is less than the round offers it: a ceiling above the load it gets binds nothing.
    designIndex.callersFirst.forEach((nodeId) => {
      const rateRates = ratesAt(rateState.served, nodeId);
      const servedUnderCallers = servedUnderCallerCeilings(nodeId);
      asked.set(nodeId, { rateRates, servedUnderCallers });
      const askRps = Math.min(totalRate(rateRates), totalRate(servedUnderCallers));
      setCeiling(nodeId, askRps > 0 ? ceilingBelow(nodeId, askRps) : undefined);
      reached.clear();
    });
    const askAt = (nodeId: string): number | undefined => {
      const known = asked.get(nodeId);
      return known && hasPoolToCheck(nodeId)
        ? Math.min(totalRate(known.rateRates), totalRate(known.servedUnderCallers))
        : undefined;
    };
    sharedWaits({
      designIndex,
      entries,
      steps: [...ceilings.keys()].flatMap((callerId) => {
        const stepNodeId = searches.get(callerId)?.stepNodeId;
        return stepNodeId === undefined ? [] : [{ callerId, stepNodeId }];
      }),
      settled,
      askAt,
      threadsAt: (nodeId) => {
        const entry = designIndex.nodes.get(nodeId);
        return entry
          ? entry.resolved.concurrency *
              scaledReplicas(entry.node, entry.resolved, totalRateAt(rateState.offered, nodeId))
          : 0;
      },
      loadOn: (edge, sourceRates) =>
        [...sourceRates].reduce(
          (sum, [segmentId, rate]) =>
            sum + edgeBase(edge, segmentId, rate, designIndex) * edgeMultiplier(edge, segmentId),
          0,
        ),
      walked: { offered: rateState.offered, served, ceilings, previous: rateState.previous },
    }).forEach(({ rps, waitMs, edges }, nodeId) => {
      const isBound = rps < (askAt(nodeId) ?? 0) * (1 - SAME_RATE);
      setCeiling(nodeId, isBound ? rps : undefined);
      if (!isBound && waitMs > 0) edges.forEach((edge) => stepWaits.set(edge.id, waitMs));
    });
  } else {
    designIndex.calleesFirst.forEach((nodeId) => {
      const rateRates = ratesAt(rateState.served, nodeId);
      const rateServedTotal = totalRate(rateRates);
      const ceiling = rateServedTotal > 0 ? ceilingBelow(nodeId, rateServedTotal) : undefined;
      if (ceiling === undefined) return;

      ceilings.set(nodeId, ceiling);
      served.set(nodeId, scaledBy(rateRates, ceiling / rateServedTotal));
    });
  }

  const ceilingSearchRoots = new Map(
    [...searches].flatMap(([nodeId, search]): [string, CeilingSearchRoot][] =>
      search.root === undefined ? [] : [[nodeId, search.root]],
    ),
  );

  return { ceilings, served, ceilingSearchRoots, stepWaits };
}

/**
 * A map that answers from its own entries first and from `base` otherwise, so a
 * trial changes a few nodes without a copy of every node. Only `get` reads
 * through: the walk reads these maps one node at a time and never iterates them.
 */
class Overlay<Value> extends Map<string, Value> {
  constructor(
    private readonly base: Pick<ReadonlyMap<string, Value>, "get">,
    own: ReadonlyMap<string, Value> = new Map(),
  ) {
    super(own);
  }

  override get(key: string): Value | undefined {
    return super.get(key) ?? this.base.get(key);
  }
}

/** A ceiling that no trial of this round has asked for yet. */
const UNKNOWN = "unknown";

/** A node a trial left without a ceiling, the rate it is asked there, and its threads. */
interface OpenCallee {
  nodeId: string;
  ask: number;
  threads: number;
}

interface TrialRequest {
  served: Pick<ReadonlyMap<string, SegmentRates>, "get">;
  ceilingBelow: (nodeId: string, rps: number) => number | undefined | typeof UNKNOWN;
  nodeId: string;
  nodeRates: SegmentRates;
  waitedOn: readonly string[];
}

/**
 * The round as it would be if this node served `nodeRates`: each node it waits
 * on is offered what the next round would offer it, from what every caller
 * serves now, and serves it under its own rate and its own ceiling.
 */
const trialState = (
  designIndex: DesignIndex,
  entries: ReadonlyMap<string, SegmentRates>,
  rateState: RateState,
  edgeMultiplier: (edge: Edge, segmentId: string) => number,
  { served, ceilingBelow, nodeId, nodeRates, waitedOn }: TrialRequest,
) => {
  const trialServed = new Overlay(served).set(nodeId, nodeRates);
  const trialOffered = new Overlay(rateState.offered);
  const trialCeilings = new Map<string, number>();
  const switches: Switch[] = [];
  const pending: OpenCallee[] = [];

  waitedOn.forEach((calleeId) => {
    const offeredHere = new Map(entries.get(calleeId) ?? []);
    (designIndex.incomingEdges.get(calleeId) ?? []).forEach((edge) => {
      ratesAt(trialServed, edge.from.node).forEach((rate, segmentId) => {
        const base = edgeBase(edge, segmentId, rate, designIndex);
        if (base !== 0)
          addSegmentRate(offeredHere, segmentId, base * edgeMultiplier(edge, segmentId));
      });
    });
    trialOffered.set(calleeId, offeredHere);

    const rateServedHere = servedAt(designIndex, calleeId, offeredHere);
    const rateServedTotal = totalRate(rateServedHere);
    const answer = ceilingBelow(calleeId, rateServedTotal);
    const ceiling = answer === UNKNOWN ? undefined : answer;
    const entry = designIndex.nodes.get(calleeId);
    const offeredTotal = totalRate(offeredHere);
    if (answer === UNKNOWN && entry) {
      pending.push({
        nodeId: calleeId,
        ask: rateServedTotal,
        threads:
          entry.resolved.concurrency * scaledReplicas(entry.node, entry.resolved, offeredTotal),
      });
    }
    const rate = entry ? capacityAt(entry, offeredTotal).effectiveRps : 0;
    if (entry && rate > 0) {
      switches.push({
        load: chargedLoad(entry, offeredHere, designIndex.writeSegmentIds, offeredTotal),
        at: rate,
        queueOf: calleeId,
      });
    }
    switches.push({ load: rateServedTotal, at: ceiling ?? Infinity });
    if (entry?.node.autoscale) {
      switches.push({
        load: offeredTotal,
        at: nextScaleAt(entry.node, entry.resolved, offeredTotal),
      });
    }
    if (ceiling !== undefined) {
      trialServed.set(calleeId, scaledBy(rateServedHere, ceiling / rateServedTotal));
      trialCeilings.set(calleeId, ceiling);
    } else {
      trialServed.set(calleeId, rateServedHere);
    }
  });

  return {
    offered: trialOffered,
    served: trialServed,
    ceilings: trialCeilings,
    previous: rateState.previous,
    switches,
    pending,
  };
};
