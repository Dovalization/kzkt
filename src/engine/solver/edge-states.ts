import { edgeContribution, ratesAt } from "./class-rates";
import { attemptMultiplier } from "./failure";
import { attemptsFor, edgeFailureRate, edgeTimeoutRate } from "./resolve";

import type { Edge, EdgeState } from "../schema";
import type { Flow } from "./propagate";
import type { SceneIndex } from "./scene-index";

/**
 * Per edge, per class: the base load, the retry-inflated attempted load, and
 * the timeout rate that drives the multiplier between them. `attemptedRps`
 * and `timeoutRate` were display-only worst-case numbers before Phase 2 —
 * `attempts` was read but never fed back into `offered`, and `timeoutRate`
 * was hardcoded `0`. Both are real now, sourced from the same per-round walk
 * `propagate` already ran.
 */

/** What one class costs one edge: what it asked for, what it actually sent. */
interface EdgeClassLoad {
  classId: string;
  baseRps: number;
  /** `baseRps` inflated by the retries this class's failure rate provokes. */
  attemptedRps: number;
  timeoutRate: number;
}

const edgeClassLoads = (edge: Edge, sceneIndex: SceneIndex, flow: Flow): EdgeClassLoad[] => {
  const sourceEntry = sceneIndex.nodes.get(edge.from.node);

  return [...ratesAt(flow.served, edge.from.node)]
    .filter(([classId]) => !edge.carries || edge.carries.includes(classId))
    .map(([classId, servedFromSource]) => {
      const baseRps = edgeContribution(
        edge,
        classId,
        servedFromSource,
        sourceEntry?.component,
        sourceEntry?.resolved,
        sceneIndex.writeClassIds.has(classId),
      );
      // The caller waits on the TARGET's total latency and inherits its failure
      // rate, so both come from the far end of the edge.
      const target = {
        p50Ms: ratesAt(flow.latencyP50ByNodeClass, edge.to.node).get(classId) ?? 0,
        p99Ms: ratesAt(flow.latencyByNodeClass, edge.to.node).get(classId) ?? 0,
      };
      const targetFailure = ratesAt(flow.failureByNodeClass, edge.to.node).get(classId) ?? 0;
      const failure = edgeFailureRate(edge, classId, target, targetFailure);

      return {
        classId,
        baseRps,
        attemptedRps: baseRps * attemptMultiplier(failure, attemptsFor(edge, classId)),
        timeoutRate: edgeTimeoutRate(edge, classId, target),
      };
    });
};

/**
 * Weighted by attempted rps rather than base: a class being retried more
 * (because it is failing more) should dominate the edge's headline number more
 * than one contributing equal base traffic but succeeding cleanly. With no
 * `timeoutMs` anywhere every per-class rate is `0`, so this collapses to zero.
 */
const attemptWeightedTimeoutRate = (
  loads: readonly EdgeClassLoad[],
  attemptedRps: number,
): number =>
  attemptedRps > 0
    ? loads.reduce((sum, load) => sum + load.timeoutRate * load.attemptedRps, 0) / attemptedRps
    : 0;

const edgeStateFrom = (loads: readonly EdgeClassLoad[]): EdgeState => {
  const baseRps = loads.reduce((sum, load) => sum + load.baseRps, 0);
  const attemptedRps = loads.reduce((sum, load) => sum + load.attemptedRps, 0);

  return {
    attemptedRps,
    baseRps,
    byClass: Object.fromEntries(
      loads.map((load) => [
        load.classId,
        { attemptedRps: load.attemptedRps, baseRps: load.baseRps },
      ]),
    ),
    amplification: baseRps > 0 ? attemptedRps / baseRps : 1,
    timeoutRate: attemptWeightedTimeoutRate(loads, attemptedRps),
    breakerOpen: false,
  };
};

export const edgeStates = (
  edges: Edge[],
  sceneIndex: SceneIndex,
  flow: Flow,
): Record<string, EdgeState> =>
  Object.fromEntries(
    edges.map((edge) => [edge.id, edgeStateFrom(edgeClassLoads(edge, sceneIndex, flow))]),
  );
