import { QUEUEING_UTILISATION, utilisationDerivation } from "./capacity";
import { classIdsOf, edgeContribution, entryRates, ratesAt, totalOf } from "./class-rates";
import { attemptMultiplier } from "./failure";
import { solveFindings } from "./findings";
import { type Flow, propagate } from "./propagate";
import { interpolateP95, meanOf } from "./quantiles";
import { attemptsFor, edgeFailureRate, edgeTimeoutRate } from "./resolve";
import { buildSceneIndex, type SceneIndex } from "./scene-index";

import type {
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
import type { ResolvedCapacity } from "./resolve-capacity";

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
  resolved: ResolvedCapacity,
  replicas: number,
): NodeState["status"] => {
  // A source has no ceiling, so it is never anything but idle or healthy.
  const hasCapacity = resolved.rpsPerReplica > 0;

  if (hasCapacity && replicas <= 0) return "down";
  if (offeredRps <= 0) return "idle";
  if (!hasCapacity) return "healthy";
  if (utilisation >= 1) return "saturated";
  if (utilisation >= resolved.shedAbove) return "shedding";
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
  const contributions = scene.edges
    .filter((edge) => edge.to.node === nodeId)
    .flatMap((edge) => {
      const sourceEntry = sceneIndex.nodes.get(edge.from.node);

      return [...ratesAt(flow.served, edge.from.node)]
        .filter(([classId]) => !edge.carries || edge.carries.includes(classId))
        .map(([classId, rate]) => ({
          edgeId: edge.id,
          classId,
          rps: edgeContribution(edge, classId, rate, sourceEntry?.component, sourceEntry?.resolved),
        }));
    })
    .sort((left, right) => right.rps - left.rps);

  const total = contributions.reduce((sum, each) => sum + each.rps, 0);
  return contributions.map((contribution) => ({
    ...contribution,
    sharePct: total > 0 ? (contribution.rps / total) * 100 : 0,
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
  resolved: ResolvedCapacity;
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
      const offeredByClass = ratesAt(flow.offered, nodeId);
      const servedByClass = ratesAt(flow.served, nodeId);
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
          concurrencyLimit: entry.resolved.concurrency * entry.node.replicas,
        },
      ] as const;
    }),
  );

  // The worst class's walk is the node's one number. Latency is per-class in
  // the ways the schema is — `carries` zeroes a class's reach down an edge,
  // and `timeoutMs`/`retry`/`fanout` are all `ByClass` — so classes can walk
  // different waits through the same node, and `NodeState.latencyMs` has one
  // line to show for it. The maximum is the honest single answer: a face that
  // showed the first-declared class's latency would go green the moment the
  // slow traffic was declared second.
  const worstClassValue = (byNodeClass: ReadonlyMap<string, ClassRates>, nodeId: string): number =>
    Math.max(0, ...ratesAt(byNodeClass, nodeId).values());

  const latencyOf = (nodeId: string) => worstClassValue(flow.latencyByNodeClass, nodeId);
  const latencyP50Of = (nodeId: string) => worstClassValue(flow.latencyP50ByNodeClass, nodeId);

  const nodes: Record<string, NodeState> = Object.fromEntries(
    [...settledNodes].map(([nodeId, settled]) => [
      nodeId,
      nodeStateFrom(settled, {
        latencyMs: latencyOf(nodeId),
        latencyP50Ms: latencyP50Of(nodeId),
        failureByClass: ratesAt(flow.failureByNodeClass, nodeId),
        contributors: contributorsTo(nodeId, input.scene, sceneIndex, flow),
      }),
    ]),
  );

  const edges = edgeStates(input.scene.edges, sceneIndex, flow);

  return {
    converged: flow.converged,
    outcome: flow.outcome,
    iterations: flow.iterations,
    ...(flow.divergence ? { divergence: flow.divergence } : {}),
    nodes,
    edges,
    system: systemMetrics(nodes, entries, latencyP50Of, flow.failureByNodeClass),
    findings: solveFindings(flow),
  };
}

/**
 * What this store's utilisation would be if the key were distributed evenly —
 * offered against the EVEN-KEY capacity, before the skew penalty.
 *
 * `utilisation` divides by `effectiveRps`, which already has the penalty folded
 * in. The distance between the two is the penalty, and that distance is the
 * only thing about a hot partition that a rule can match on without also
 * matching every store that is merely busy. `evenKeyRps` rather than
 * `nominalRps`, deliberately: past the leader bound an even key could not
 * reach the fleet total either, and measuring the counterfactual against a
 * capacity no key could reach would let a hot-partition rule fire on a store
 * that is merely leader-bound.
 */
const evenlyDistributedUtilisationOf = (capacity: Capacity, offeredRps: number): number =>
  capacity.evenKeyRps > 0 ? offeredRps / capacity.evenKeyRps : 0;

/**
 * One failure rate for a node that has one per class, weighted by how much load
 * each class carries.
 *
 * `NodeState.errorRate` has no class dimension to key off, so a class carrying
 * most of the traffic should dominate it — the same weighting `edgeStates` uses
 * for `EdgeState.timeoutRate`, for the same reason. An unweighted mean would let
 * a trickle of failing batch traffic read as though the whole node were failing.
 */
const offeredWeightedFailure = (settled: SettledNode, failureByClass: ClassRates): number => {
  if (settled.offeredRps <= 0) return 0;

  const weighted = [...settled.offeredByClass].reduce(
    (sum, [classId, rate]) => sum + (failureByClass.get(classId) ?? 0) * rate,
    0,
  );

  return weighted / settled.offeredRps;
};

const perClassStates = (
  settled: SettledNode,
  failureByClass: ClassRates,
): NonNullable<NodeState["byClass"]> =>
  Object.fromEntries(
    [...settled.offeredByClass].map(([classId, offeredRps]) => [
      classId,
      {
        offeredRps,
        servedRps: settled.servedByClass.get(classId) ?? 0,
        errorRate: failureByClass.get(classId) ?? 0,
      },
    ]),
  );

/**
 * Work waiting rather than being done — in-flight beyond what the node can hold
 * concurrently, capped by the queue the component declares.
 *
 * `CapacitySpec.queueDepth` says "Bounded queue in front of the component.
 * Overflow → rejection, not infinite wait", and until now nothing read it: the
 * solver reported 57,344 waiting on a store declaring a 1,024-deep queue. A
 * bound nothing enforces is a bound that reads as a promise.
 *
 * Reporting the cap is honest and stops short of modelling what overflow DOES.
 * Rejecting the excess is a second admission-control stage feeding back into
 * `served`, which changes the fixed point — a real modelling decision rather
 * than a display fix, and one for whoever wants queues to shed. Until then the
 * number says "full", not "and here is how much it lost".
 */
const queueDepthOf = (inFlight: number, settled: SettledNode): number => {
  const waiting = Math.max(0, inFlight - settled.concurrencyLimit);
  // An undeclared queue resolves to `Infinity`, so `min(waiting, …)` needs no
  // branch — see `ResolvedCapacity`.
  const bound = settled.resolved.queueDepth * settled.node.replicas;

  return Math.min(waiting, bound);
};

/** What the walk found for this node, which the fixed point alone cannot say. */
interface WalkedFacts {
  latencyMs: number;
  /** The p50 track — with `latencyMs`, the pair occupancy's mean is fitted to. */
  latencyP50Ms: number;
  /**
   * Per class, the chance a request through this node ultimately fails — the
   * node's own base-error-and-shed term combined with what every synchronous
   * callee still fails at after its retries are spent. Real whether or not any
   * edge declares a retry: at `attempts: 1` the load multiplier is exactly 1,
   * but the residual still equals the failure rate and still flows upward.
   * That is the line that makes cascading failure emergent.
   */
  failureByClass: ClassRates;
  contributors: NonNullable<Derivation["contributors"]>;
}

const nodeStateFrom = (
  settled: SettledNode,
  { latencyMs, latencyP50Ms, failureByClass, contributors }: WalkedFacts,
): NodeState => {
  // Little's Law, L = λW, on the SERVED rate and the MEAN wait.
  //
  // Offered was wrong: a request shed at admission is refused, not held, so it
  // never occupies a worker for the callee's full wait. Counting it did — at 8×
  // on the milestone chain the store was offered 48,000 and served 12,000, so
  // occupancy read four times what the node was actually holding, and the
  // concurrency ratio that drives `queueing` inherited the same factor.
  //
  // And the p99 was wrong: L = λW is a statement about the mean, and feeding
  // it the walked p99 overstated occupancy by the width of the tail — ~4.6×
  // under the model's own assumptions — so `queueing` fired while most
  // workers were demonstrably idle. The mean comes from the same fit
  // everything else uses: the two walked tracks through `meanOf`.
  //
  // The wait is the TOTAL one, not the node's own service time, because a
  // worker blocked on a synchronous call downstream is just as unavailable as
  // one doing work.
  const inFlight = (settled.servedRps * meanOf(latencyP50Ms, latencyMs)) / 1000;
  const inFlightRatio = settled.concurrencyLimit > 0 ? inFlight / settled.concurrencyLimit : 0;

  return {
    offeredRps: settled.offeredRps,
    servedRps: settled.servedRps,
    byClass: perClassStates(settled, failureByClass),
    utilisation: settled.utilisation,
    queueDepth: queueDepthOf(inFlight, settled),
    // One number for two populations: the requests that get served wait this
    // long, the ones shed above fail fast. Splitting them needs a second
    // latency field, and nothing reads one yet.
    latencyMs,
    errorRate: offeredWeightedFailure(settled, failureByClass),
    status: statusFor(
      settled.offeredRps,
      settled.utilisation,
      inFlightRatio,
      settled.resolved,
      settled.node.replicas,
    ),
    ...(settled.capacity.shardCount > 1
      ? {
          evenlyDistributedUtilisation: evenlyDistributedUtilisationOf(
            settled.capacity,
            settled.offeredRps,
          ),
        }
      : {}),
    trace: utilisationDerivation(
      settled.offeredRps,
      settled.capacity,
      settled.node,
      settled.resolved,
      contributors,
    ),
  };
};

/**
 * Per edge, per class: the base load, the retry-inflated attempted load, and
 * the timeout rate that drives the multiplier between them. `attemptedRps`
 * and `timeoutRate` were display-only worst-case numbers before this step —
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

const edgeStates = (edges: Edge[], sceneIndex: SceneIndex, flow: Flow): Record<string, EdgeState> =>
  Object.fromEntries(
    edges.map((edge) => [edge.id, edgeStateFrom(edgeClassLoads(edge, sceneIndex, flow))]),
  );

const systemMetrics = (
  nodes: Record<string, NodeState>,
  entries: Map<string, Map<string, number>>,
  entryLatencyP50: (nodeId: string) => number,
  failureByNodeClass: ReadonlyMap<string, ClassRates>,
): SolveResult["system"] => {
  const totalRps = [...entries.values()].reduce((sum, rates) => sum + totalOf(rates), 0);

  // The longest synchronous path from any entry point, which is what a caller
  // actually waits for. Latencies already include downstream, so the entry
  // nodes carry the whole path. Each quantile takes its own maximum: the
  // slowest path at the median need not be the slowest at the tail.
  const entryIds = [...entries.keys()];
  const p99 = Math.max(0, ...entryIds.map((nodeId) => nodes[nodeId]?.latencyMs ?? 0));
  const p50 = Math.max(0, ...entryIds.map(entryLatencyP50));

  // The chance a request that ENTERED the system ultimately failed — the
  // walked failure rate at each entry point, weighted by how much traffic
  // enters there. The same quantity the node panel calls `errorRate`, at the
  // same boundary a user means by "availability".
  //
  // It replaced `(Σoffered − Σserved) / Σoffered` summed over every node,
  // which was a different quantity wearing the same name: hop-weighted
  // shedding. A request crossing three nodes counted three times, and
  // `baseErrorRate` and timeouts never reached it at all, so a chain whose
  // entry failure was visibly nonzero still headlined 100.0% available.
  const weightedEntryFailure = [...entries.entries()].reduce(
    (sum, [nodeId, rates]) =>
      sum +
      [...rates].reduce(
        (nodeSum, [classId, rps]) =>
          nodeSum + rps * (ratesAt(failureByNodeClass, nodeId).get(classId) ?? 0),
        0,
      ),
    0,
  );
  const errorRate = totalRps > 0 ? weightedEntryFailure / totalRps : 0;

  return {
    totalRps,
    // Walked from `serviceTimeMs.p50`, not scaled from p99. The old `p99 × 0.35`
    // had nothing behind the 0.35, and no single ratio could have been right:
    // the registry's declared pairs run 45/12, 18/3 and 4/1, so the components
    // do not even share a tail shape.
    p50,
    p95: interpolateP95(p50, p99),
    p99,
    errorRate,
    availability: 1 - errorRate,
    // SLOs arrive with scenarios, which are post-Phase-1.
    sloResults: [],
  };
};
