import { QUEUEING_UTILISATION, utilisationDerivation } from "./capacity";
import { classIdsOf, edgeContribution, entryRates, totalOf } from "./class-rates";
import { attemptMultiplier } from "./failure";
import { solveFindings } from "./findings";
import { type Flow, propagate } from "./propagate";
import {
  attemptsFor,
  buildSceneIndex,
  edgeFailureRate,
  edgeTimeoutRate,
  type SceneIndex,
} from "./resolve";

import type {
  CapacitySpec,
  ComponentDef,
  Derivation,
  Edge,
  EdgeState,
  NodeInstance,
  NodeState,
  Scene,
  SolveInput,
  SolveResult,
} from "../schema";
import type { Capacity } from "./capacity";
import type { ClassRates } from "./class-rates";

/**
 * The assembly point.
 *
 * Per class from the first line, because retrofitting classes onto a scalar
 * solver means touching every line of it — and the per-class breakdown is the
 * whole payoff: "at 320%, of which 78% is analytics reads" points at a fix,
 * where "at 320%" points at a shrug.
 *
 * Pure: same input, same output, no clock, no ambient state, no registry
 * lookup of its own. That is what makes run history cheap (store scenes,
 * re-derive results) and what makes a diff meaningful (any difference in the
 * output is attributable to a difference in the input).
 *
 * The fixed point itself — `propagate` — and the per-round walk that derives
 * latency, failure and timeout rates from it — `resolve` — live in their own
 * files. This one builds the `SceneIndex` once, calls `propagate`, and shapes
 * the result into `SolveResult`.
 */

const statusFor = (
  offeredRps: number,
  utilisation: number,
  inFlightRatio: number,
  resolved: CapacitySpec,
  replicas: number,
): NodeState["status"] => {
  // A source has no ceiling, so it is never anything but idle or healthy.
  const hasCapacity = (resolved.rpsPerReplica ?? 0) > 0;

  if (hasCapacity && replicas <= 0) return "down";
  if (offeredRps <= 0) return "idle";
  if (!hasCapacity) return "healthy";
  if (utilisation >= 1) return "saturated";
  if (utilisation >= (resolved.shedAbove ?? 1)) return "shedding";
  // Little's Law: a node whose in-flight work exceeds its concurrency is
  // queueing even with throughput headroom — which is how a healthy-looking
  // service ends up stuck behind a saturated database it calls synchronously.
  if (utilisation >= QUEUEING_UTILISATION || inFlightRatio >= 1) return "queueing";

  return "healthy";
};

/**
 * Which edges fed a node its load, largest first — the working behind
 * `Derivation.contributors`. Goes through `edgeContribution` for the same
 * reason `advanceRound` and `edgeStates` do: before that extraction this omitted
 * the forwarded fraction, so an edge leaving a cache reported ten times the
 * load that actually arrived.
 */
const contributorsTo = (
  nodeId: string,
  scene: Scene,
  sceneIndex: SceneIndex,
  flow: Flow,
): NonNullable<Derivation["contributors"]> => {
  const raw = scene.edges
    .filter((edge) => edge.to.node === nodeId)
    .flatMap((edge) => {
      const upstream = flow.served.get(edge.from.node);
      if (!upstream) return [];
      const sourceEntry = sceneIndex.nodes.get(edge.from.node);

      return [...upstream.entries()]
        .filter(([classId]) => !edge.carries || edge.carries.includes(classId))
        .map(([classId, rate]) => ({
          edgeId: edge.id,
          classId,
          rps: edgeContribution(edge, classId, rate, sourceEntry?.component, sourceEntry?.resolved),
        }));
    })
    .sort((left, right) => right.rps - left.rps);

  const total = raw.reduce((sum, each) => sum + each.rps, 0);
  return raw.map((contributor) => ({
    ...contributor,
    sharePct: total > 0 ? (contributor.rps / total) * 100 : 0,
  }));
};

export interface SolveOptions {
  /** The registry, as an argument — `engine/` never loads it. */
  components: ReadonlyMap<string, ComponentDef>;
}

/**
 * Where the fixed point left one node: what it was offered, what it served, and
 * the capacity both are measured against.
 *
 * Derived for every node before any `NodeState` is shaped, because several of
 * these need each other — `utilisation` feeds `status`, `concurrencyLimit`
 * feeds `queueDepth`, and both need the resolved capacity rather than the
 * registry's.
 */
interface SettledNode {
  node: NodeInstance;
  resolved: CapacitySpec;
  capacity: Capacity;
  offeredByClass: ClassRates;
  servedByClass: ClassRates;
  offeredRps: number;
  servedRps: number;
  utilisation: number;
  /**
   * Multiplied out across replicas here. `CapacitySpec` states it per replica
   * — "All values are per replica. The solver multiplies by `replicas`" — and
   * used unmultiplied, a six-replica service looked six times more crowded
   * than it was.
   */
  concurrencyLimit: number;
}

export function solve(input: SolveInput, { components }: SolveOptions): SolveResult {
  const sceneIndex = buildSceneIndex(input.scene, components);
  const entries = entryRates(input);
  const classIds = classIdsOf(input);
  const flow = propagate(sceneIndex, entries, classIds);

  // Latency has to resolve across the whole graph before any node's status can
  // be decided, because a caller's occupancy depends on how long its callees
  // keep it waiting — `propagate` already did that, per round, so this reads
  // the settled answer rather than recomputing it.
  const settledNodes = new Map<string, SettledNode>(
    [...sceneIndex.nodes.entries()].map(([nodeId, entry]) => {
      const offeredByClass = flow.offered.get(nodeId) ?? new Map<string, number>();
      const servedByClass = flow.served.get(nodeId) ?? new Map<string, number>();
      const offeredRps = totalOf(offeredByClass);

      return [
        nodeId,
        {
          node: entry.node,
          resolved: entry.resolved,
          capacity: entry.capacity,
          offeredByClass,
          servedByClass,
          offeredRps,
          servedRps: totalOf(servedByClass),
          utilisation:
            entry.capacity.effectiveRps > 0 ? offeredRps / entry.capacity.effectiveRps : 0,
          concurrencyLimit: (entry.resolved.concurrency ?? 0) * entry.node.replicas,
        },
      ] as const;
    }),
  );

  const latencyOf = (nodeId: string): number => {
    const byClass = flow.latencyByNodeClass.get(nodeId);
    // Latency stays class-blind by construction — see `resolve.ts`'s
    // `walkNode` — so any single class's entry is the node's answer.
    return byClass ? ([...byClass.values()][0] ?? 0) : 0;
  };

  const nodes: Record<string, NodeState> = {};

  settledNodes.forEach((settled, nodeId) => {
    const latencyMs = latencyOf(nodeId);
    // Little's Law. The occupancy that matters is measured against the TOTAL
    // wait, not the node's own service time, because a worker blocked on a
    // synchronous call downstream is just as unavailable as one doing work.
    const inFlight = (settled.offeredRps * latencyMs) / 1000;
    const inFlightRatio = settled.concurrencyLimit > 0 ? inFlight / settled.concurrencyLimit : 0;

    // The probability this class's request through this node ultimately
    // fails — `walkNode`'s own base-error-and-shed term, combined with
    // `residualFailure` inherited from every synchronous callee that still
    // fails after its own retries are spent. Real regardless of whether any
    // edge into this node carries a retry policy: with `attempts: 1` the
    // multiplier on load is exactly 1, but `residualFailure` still equals
    // the failure rate itself and still flows upward — this is the line
    // that makes cascading failure emergent rather than a feature.
    const failureByClass = flow.failureByNodeClass.get(nodeId) ?? new Map<string, number>();
    // The node-level scalar has no class dimension to key off, so it is the
    // offered-weighted average across classes — the same weighting
    // `edgeStates` uses for `EdgeState.timeoutRate`, for the same reason: a
    // class carrying more of the load should dominate the headline number
    // more than one contributing an equal but much smaller share.
    const errorRate =
      settled.offeredRps > 0
        ? [...settled.offeredByClass.entries()].reduce(
            (sum, [classId, rate]) => sum + (failureByClass.get(classId) ?? 0) * rate,
            0,
          ) / settled.offeredRps
        : 0;

    nodes[nodeId] = {
      offeredRps: settled.offeredRps,
      servedRps: settled.servedRps,
      byClass: Object.fromEntries(
        [...settled.offeredByClass.entries()].map(([classId, rate]) => [
          classId,
          {
            offeredRps: rate,
            servedRps: settled.servedByClass.get(classId) ?? 0,
            errorRate: failureByClass.get(classId) ?? 0,
          },
        ]),
      ),
      utilisation: settled.utilisation,
      queueDepth: Math.max(0, inFlight - settled.concurrencyLimit),
      // One number for two populations: the requests that get served wait this
      // long, the ones shed above fail fast. Splitting them needs a second
      // latency field, and nothing reads one yet.
      latencyMs,
      errorRate,
      status: statusFor(
        settled.offeredRps,
        settled.utilisation,
        inFlightRatio,
        settled.resolved,
        settled.node.replicas,
      ),
      ...(settled.capacity.shardCount > 1
        ? {
            hottestShardUtilisation:
              settled.capacity.nominalRps > 0
                ? (settled.offeredRps * settled.capacity.hottestShardShare) /
                  (settled.capacity.nominalRps / settled.capacity.shardCount)
                : 0,
          }
        : {}),
      trace: utilisationDerivation(
        settled.offeredRps,
        settled.capacity,
        settled.node,
        settled.resolved,
        contributorsTo(nodeId, input.scene, sceneIndex, flow),
      ),
    };
  });

  const edges = edgeStates(input.scene.edges, sceneIndex, flow);

  return {
    converged: flow.converged,
    outcome: flow.outcome,
    iterations: flow.iterations,
    ...(flow.divergence ? { divergence: flow.divergence } : {}),
    nodes,
    edges,
    system: systemMetrics(nodes, entries),
    findings: solveFindings(input.scene.edges, edges, nodes, flow),
  };
}

/**
 * Per edge, per class: the base load, the retry-inflated attempted load, and
 * the timeout rate that drives the multiplier between them. `attemptedRps`
 * and `timeoutRate` were display-only worst-case numbers before this step —
 * `attempts` was read but never fed back into `offered`, and `timeoutRate`
 * was hardcoded `0`. Both are real now, sourced from the same per-round walk
 * `propagate` already ran.
 */
const edgeStates = (edges: Edge[], sceneIndex: SceneIndex, flow: Flow): Record<string, EdgeState> =>
  Object.fromEntries(
    edges.map((edge) => {
      const upstream = flow.served.get(edge.from.node) ?? new Map<string, number>();
      const sourceEntry = sceneIndex.nodes.get(edge.from.node);

      const perClass = [...upstream.entries()]
        .filter(([classId]) => !edge.carries || edge.carries.includes(classId))
        .map(([classId, rate]) => {
          const baseRps = edgeContribution(
            edge,
            classId,
            rate,
            sourceEntry?.component,
            sourceEntry?.resolved,
          );
          const targetLatency = flow.latencyByNodeClass.get(edge.to.node)?.get(classId) ?? 0;
          const targetFailure = flow.failureByNodeClass.get(edge.to.node)?.get(classId) ?? 0;
          const rate99 = edgeTimeoutRate(edge, classId, targetLatency);
          const failure = edgeFailureRate(edge, classId, targetLatency, targetFailure);
          const attemptedRps = baseRps * attemptMultiplier(failure, attemptsFor(edge, classId));

          return { classId, baseRps, attemptedRps, rate99 };
        });

      const byClass = Object.fromEntries(
        perClass.map(({ classId, baseRps, attemptedRps }) => [classId, { attemptedRps, baseRps }]),
      );

      const baseRps = perClass.reduce((sum, each) => sum + each.baseRps, 0);
      const attemptedRps = perClass.reduce((sum, each) => sum + each.attemptedRps, 0);
      // Weighted by attempted rps rather than base: a class being retried more
      // (because it is failing more) should dominate the edge's headline
      // number more than one contributing equal base traffic but succeeding
      // cleanly. With no `timeoutMs` anywhere every `rate99` is `0`, so this
      // collapses to today's hardcoded value.
      const timeoutRateForEdge =
        attemptedRps > 0
          ? perClass.reduce((sum, each) => sum + each.rate99 * each.attemptedRps, 0) / attemptedRps
          : 0;

      return [
        edge.id,
        {
          attemptedRps,
          baseRps,
          byClass,
          amplification: baseRps > 0 ? attemptedRps / baseRps : 1,
          timeoutRate: timeoutRateForEdge,
          breakerOpen: false,
        },
      ];
    }),
  );

const systemMetrics = (
  nodes: Record<string, NodeState>,
  entries: Map<string, Map<string, number>>,
): SolveResult["system"] => {
  const totalRps = [...entries.values()].reduce((sum, rates) => sum + totalOf(rates), 0);

  // The longest synchronous path from any entry point, which is what a caller
  // actually waits for. Latencies already include downstream, so the entry
  // nodes carry the whole path.
  const entryLatencies = [...entries.keys()].map((nodeId) => nodes[nodeId]?.latencyMs ?? 0);
  const p99 = Math.max(0, ...entryLatencies);

  const served = Object.values(nodes).reduce((sum, state) => sum + state.servedRps, 0);
  const offered = Object.values(nodes).reduce((sum, state) => sum + state.offeredRps, 0);
  const errorRate = offered > 0 ? (offered - served) / offered : 0;

  return {
    totalRps,
    // p50 and p95 are scaled from p99 rather than tracked separately. Honest
    // about what is modelled: one service-time distribution per component, so a
    // second percentile would be the same number wearing a different label.
    p50: p99 * 0.35,
    p95: p99 * 0.8,
    p99,
    errorRate,
    availability: 1 - errorRate,
    // SLOs arrive with scenarios, which are post-Phase-1.
    sloResults: [],
  };
};
