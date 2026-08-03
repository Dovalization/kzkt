import { writeClassIdsOf } from "../workload";
import { QUEUEING_UTILISATION, utilisationDerivation } from "./capacity";
import { classIdsOf, edgeContribution, entryRates, ratesAt, totalOf } from "./class-rates";
import { edgeStates } from "./edge-states";
import { solveFindings } from "./findings";
import { type Flow, propagate } from "./propagate";
import { interpolateP95, meanOf } from "./quantiles";
import { buildSceneIndex, type SceneIndex } from "./scene-index";

import type {
  ComponentDef,
  Derivation,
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
          rps: edgeContribution(
            edge,
            classId,
            rate,
            sourceEntry?.component,
            sourceEntry?.resolved,
            sceneIndex.writeClassIds.has(classId),
          ),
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
  const sceneIndex = buildSceneIndex(input.scene, components, writeClassIdsOf(input.workload));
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
        failureByClass: ratesAt(flow.failureByNodeClass, nodeId),
        latencyByClass: ratesAt(flow.latencyByNodeClass, nodeId),
        latencyP50ByClass: ratesAt(flow.latencyP50ByNodeClass, nodeId),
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
 * **Overflow already rejects, and this comment used to say otherwise.** It
 * deferred rejection to "a second admission-control stage feeding back into
 * `served`", which read as a gap in the model and was not one: `servedFraction`
 * caps served at `effectiveRps × shedAbove`, and `shedAbove` defaults to 1, so
 * every node with a ceiling already refuses what it cannot serve — queue or no
 * queue. That stage would be a no-op, and `tests/solve.test.ts` pins it: a
 * 100,000-deep queue in front of a 1,000-rps service offered 8,000 serves
 * exactly 1,000.
 *
 * So the division of labour is complete rather than half-built. `shedAbove`
 * bounds the SERVED RATE; `queueDepth` bounds the WAIT, via the drain-time
 * plateau. What a bounded queue would add beyond that is absorbing a burst,
 * and a closed-form steady-state model has no bursts to absorb — against a
 * persistent excess a finite buffer fills and the reject rate settles at
 * λ − μ, which is the number above.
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
  /** The worst class's tail — the one number a node face has room for. */
  latencyMs: number;
  /**
   * Per class, the chance a request through this node ultimately fails — the
   * node's own base-error-and-shed term combined with what every synchronous
   * callee still fails at after its retries are spent. Real whether or not any
   * edge declares a retry: at `attempts: 1` the load multiplier is exactly 1,
   * but the residual still equals the failure rate and still flows upward.
   * That is the line that makes cascading failure emergent.
   */
  failureByClass: ClassRates;
  /**
   * Both tracks per class, uncollapsed. Occupancy sums over classes and needs
   * each one's own pair; collapsing to the worst first is what made a slow
   * minority class charge its wait to all the traffic.
   */
  latencyByClass: ClassRates;
  latencyP50ByClass: ClassRates;
  contributors: NonNullable<Derivation["contributors"]>;
}

/**
 * Little's Law summed over classes: `L = Σ λ_c W_c`, not `(Σ λ_c) × max_c W_c`.
 *
 * The scalar form paired the TOTAL served rate with the WORST class's wait, so
 * a slow class carrying a tenth of the traffic charged its wait to all of it.
 * Identical while one class exists — a one-term sum is the product — and off by
 * the ratio between the classes the moment a second one is declared, on the
 * same field the audit just finished correcting for the tail's width.
 */
const inFlightAcrossClasses = (
  servedByClass: ClassRates,
  latencyP50ByClass: ClassRates,
  latencyByClass: ClassRates,
): number =>
  [...servedByClass].reduce(
    (sum, [classId, servedRps]) =>
      sum +
      (servedRps * meanOf(latencyP50ByClass.get(classId) ?? 0, latencyByClass.get(classId) ?? 0)) /
        1000,
    0,
  );

const nodeStateFrom = (
  settled: SettledNode,
  { latencyMs, failureByClass, latencyByClass, latencyP50ByClass, contributors }: WalkedFacts,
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
  const inFlight = inFlightAcrossClasses(settled.servedByClass, latencyP50ByClass, latencyByClass);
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
          // `evenKeyRps / effectiveRps` — algebraically the ratio of the two
          // utilisations, computed from capacities so it stays meaningful at
          // zero load, where a rule still wants "this key is skewed" to be
          // false only because nothing is being asked, not NaN.
          skewPenalty:
            settled.capacity.effectiveRps > 0
              ? settled.capacity.evenKeyRps / settled.capacity.effectiveRps
              : 1,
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
  //
  // A maximum over CLASSES as well, because `NodeState.latencyMs` is already
  // the worst class's. Stated rather than left to be discovered: with a second
  // class this headline is the slowest class's tail regardless of how little
  // traffic it carries, so a nightly batch at half a percent of the load owns
  // the number the header shows.
  //
  // Left as the maximum on purpose. The walk gates a child out of a quantile
  // when its reach falls under 1−q, and the same gate applied here would be
  // consistent — but it needs a rule for the case where no class clears the
  // bar, it puts a second step-change into a headline number, and overstating
  // a tail is the safe direction for a tool whose whole claim is that it does
  // not overclaim. A real decision, not an oversight.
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
