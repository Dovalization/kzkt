import { writeClassIdsFrom } from "../workload";
import { QUEUEING_UTILISATION, utilisationDerivation } from "./capacity";
import { classIdsFrom, edgeContribution, entryRates, ratesAt, totalFrom } from "./class-rates";
import { buildDesignIndex, type DesignIndex } from "./design-index";
import { edgeStates } from "./edge-states";
import { solveFindings } from "./findings";
import { type Flow, propagate } from "./propagate";
import { meanFrom } from "./quantiles";
import { systemMetrics } from "./system-metrics";

import type { Capacity } from "./capacity";
import type { ClassRates } from "./class-rates";
import type { ResolvedCapacity } from "./resolve-capacity";
import type { Design, NodeInstance } from "@/design/design";
import type { Archetype, ComponentDef } from "@/registry/component";
import type {
  Derivation,
  ErrorBreakdown,
  LatencySplit,
  NodeState,
  SolveInput,
  SolveResult,
} from "@/simulation/output";

/**
 * The assembly point.
 *
 * Per class from the first line, because retrofitting classes onto a scalar
 * solver means touching every line of it — and the per-class breakdown is the
 * whole payoff: "at 320%, of which 78% is analytics reads" points at a fix,
 * where "at 320%" points at a shrug.
 *
 * Pure: same input, same output, no clock, no ambient state, no registry
 * lookup of its own. That is what makes run history cheap (store designs,
 * re-derive results) and what makes a diff meaningful (any difference in the
 * output is attributable to a difference in the input).
 *
 * The fixed point itself — `propagate` — and the per-round walk that derives
 * latency, failure and timeout rates from it — `resolve` — live in their own
 * files. This one builds the `DesignIndex` once, calls `propagate`, and shapes
 * the result into `SolveResult`.
 */

const statusFrom = (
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
  design: Design,
  designIndex: DesignIndex,
  flow: Flow,
): NonNullable<Derivation["contributors"]> => {
  const contributions = design.edges
    .filter((edge) => edge.to.node === nodeId)
    .flatMap((edge) => {
      const sourceEntry = designIndex.nodes.get(edge.from.node);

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
            designIndex.writeClassIds.has(classId),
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
  /** What KIND of thing this is, for the figures only an archetype has. */
  archetype: Archetype | undefined;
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
  const designIndex = buildDesignIndex(input.design, components, writeClassIdsFrom(input.workload));
  const entries = entryRates(input);
  const classIds = classIdsFrom(input);
  const flow = propagate(designIndex, entries, classIds);

  // Latency has to resolve across the whole graph before any node's status can
  // be decided, because a caller's occupancy depends on how long its callees
  // keep it waiting — `propagate` already did that, per round, so this reads
  // the settled answer rather than recomputing it.
  const settledNodes = new Map<string, SettledNode>(
    [...designIndex.nodes.entries()].map(([nodeId, entry]) => {
      const offeredByClass = ratesAt(flow.offered, nodeId);
      const servedByClass = ratesAt(flow.served, nodeId);
      const offeredRps = totalFrom(offeredByClass);

      return [
        nodeId,
        {
          node: entry.node,
          archetype: entry.component?.archetype,
          resolved: entry.resolved,
          capacity: entry.capacity,
          offeredByClass,
          servedByClass,
          offeredRps,
          servedRps: totalFrom(servedByClass),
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

  /**
   * The split belonging to the class that PRODUCED `latencyMs`, not a split
   * collapsed on its own.
   *
   * Per-term maxima would not sum to the total — the slowest class downstream
   * need not be the one queueing hardest — so the card would show three bars
   * adding up to more than the number beside them.
   */
  const latencySplitOf = (nodeId: string): LatencySplit | undefined => {
    const byClass = flow.latencyByNodeClass.get(nodeId);
    const splits = flow.latencySplitByNodeClass.get(nodeId);
    if (!byClass || !splits) return undefined;

    const worst = [...byClass.entries()].reduce<{ classId: string; latencyMs: number } | undefined>(
      (slowest, [classId, latencyMs]) =>
        slowest && slowest.latencyMs >= latencyMs ? slowest : { classId, latencyMs },
      undefined,
    );

    return worst ? splits.get(worst.classId) : undefined;
  };
  const latencyP50Of = (nodeId: string) => worstClassValue(flow.latencyP50ByNodeClass, nodeId);

  const nodes: Record<string, NodeState> = Object.fromEntries(
    [...settledNodes].map(([nodeId, settled]) => [
      nodeId,
      nodeStateFrom(settled, {
        latencyMs: latencyOf(nodeId),
        latencySplit: latencySplitOf(nodeId),
        failureByClass: ratesAt(flow.failureByNodeClass, nodeId),
        failureBreakdownByClass: flow.failureBreakdownByNodeClass.get(nodeId) ?? new Map(),
        latencyByClass: ratesAt(flow.latencyByNodeClass, nodeId),
        latencyP50ByClass: ratesAt(flow.latencyP50ByNodeClass, nodeId),
        contributors: contributorsTo(nodeId, input.design, designIndex, flow),
      }),
    ]),
  );

  const edges = edgeStates(input.design.edges, designIndex, flow);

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
const evenlyDistributedUtilisationFrom = (capacity: Capacity, offeredRps: number): number =>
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

/**
 * `offeredWeightedFailure`, on both halves of `ErrorBreakdown` at once.
 *
 * Weighting `ownRate` and `inheritedRate` separately and combining the two
 * results afterward is not the same number `combineFailures` on each class's
 * total would give — that product does not distribute over an average — so
 * `errorBreakdown` on the card is an approximation of `errorRate`'s own
 * class mix, not a reconstruction of it. Each half is still an honest
 * offered-weighted reading of what it names.
 */
const offeredWeightedBreakdown = (
  settled: SettledNode,
  breakdownByClass: ReadonlyMap<string, ErrorBreakdown>,
): ErrorBreakdown => {
  if (settled.offeredRps <= 0) return { ownRate: 0, inheritedRate: 0 };

  const weighted = [...settled.offeredByClass].reduce(
    (sum, [classId, rate]) => {
      const breakdown = breakdownByClass.get(classId);
      return breakdown
        ? {
            ownRate: sum.ownRate + breakdown.ownRate * rate,
            inheritedRate: sum.inheritedRate + breakdown.inheritedRate * rate,
          }
        : sum;
    },
    { ownRate: 0, inheritedRate: 0 },
  );

  return {
    ownRate: weighted.ownRate / settled.offeredRps,
    inheritedRate: weighted.inheritedRate / settled.offeredRps,
  };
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
const queueDepthFrom = (inFlight: number, settled: SettledNode): number => {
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
  /** That same class's attribution, so the parts sum to the whole. */
  latencySplit: LatencySplit | undefined;
  /**
   * Per class, the chance a request through this node ultimately fails — the
   * node's own base-error-and-shed term combined with what every synchronous
   * callee still fails at after its retries are spent. Real whether or not any
   * edge declares a retry: at `attempts: 1` the load multiplier is exactly 1,
   * but the residual still equals the failure rate and still flows upward.
   * That is the line that makes cascading failure emergent.
   */
  failureByClass: ClassRates;
  /** Per class, `failureByClass` split into own and inherited — see `ErrorBreakdown`. */
  failureBreakdownByClass: ReadonlyMap<string, ErrorBreakdown>;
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
      (servedRps *
        meanFrom(latencyP50ByClass.get(classId) ?? 0, latencyByClass.get(classId) ?? 0)) /
        1000,
    0,
  );

const nodeStateFrom = (
  settled: SettledNode,
  {
    latencyMs,
    latencySplit,
    failureByClass,
    failureBreakdownByClass,
    latencyByClass,
    latencyP50ByClass,
    contributors,
  }: WalkedFacts,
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
  // everything else uses: the two walked tracks through `meanFrom`.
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
    queueDepth: queueDepthFrom(inFlight, settled),
    // One number for two populations: the requests that get served wait this
    // long, the ones shed above fail fast. Splitting them needs a second
    // latency field, and nothing reads one yet.
    latencyMs,
    ...(latencySplit ? { latencyBreakdownMs: latencySplit } : {}),
    errorRate: offeredWeightedFailure(settled, failureByClass),
    errorBreakdown: offeredWeightedBreakdown(settled, failureBreakdownByClass),
    status: statusFrom(
      settled.offeredRps,
      settled.utilisation,
      inFlightRatio,
      settled.resolved,
      settled.node.replicas,
    ),
    // On the archetype, not on the number being non-zero: a cache configured to miss
    // everything still HAS a hit rate, and `hitRate: 0` is the most interesting
    // reading it can produce.
    ...(settled.archetype === "cache" ? { hitRate: settled.resolved.hitRate } : {}),
    costUnits: settled.capacity.costUnits,
    ...(settled.capacity.shardCount > 1
      ? {
          evenlyDistributedUtilisation: evenlyDistributedUtilisationFrom(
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
