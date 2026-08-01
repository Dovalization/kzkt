import { classEntryRates } from "../workload";
import { forClass, forClassOr } from "./by-class";
import {
  capacityOf,
  QUEUEING_UTILISATION,
  queueingFactor,
  utilisationDerivation,
} from "./capacity";

import type {
  ComponentDef,
  Derivation,
  Edge,
  EdgeState,
  Finding,
  NodeState,
  RetryPolicy,
  SolveInput,
  SolveResult,
} from "../schema";

/**
 * The forward pass.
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
 */

/**
 * Load propagates until it stops changing, rather than in one topological
 * sweep.
 *
 * A sweep needs a DAG, and nothing stops someone drawing a cycle — a retry
 * loop, a service calling back into its caller. Iterating handles both: an
 * acyclic graph settles in as many rounds as it is deep, and a cyclic one
 * either settles or does not. Not settling is not an error. It is reported as
 * a finding rather than thrown.
 *
 * Worth knowing what non-convergence currently means, because it is narrower
 * than it sounds. A cycle between nodes that both declare a capacity settles
 * on its own — each can only serve what it can serve, so the loop is bounded
 * and reaches a fixed point with both ends pinned. The cap only bites when
 * nothing in the loop has a ceiling. The retry storm this was named for
 * multiplies *attempts* past any capacity, and that needs the retry model,
 * which is Phase 2.
 */
const MAX_ITERATIONS = 24;
const CONVERGENCE_EPSILON = 0.5;

type ClassRates = Map<string, number>;

const totalOf = (rates: ClassRates): number =>
  [...rates.values()].reduce((sum, rate) => sum + rate, 0);

const addRate = (rates: ClassRates, classId: string, amount: number): void => {
  rates.set(classId, (rates.get(classId) ?? 0) + amount);
};

/**
 * Where each class enters, and at what rate.
 *
 * A share scales with the traffic slider and an absolute rate does not, which
 * is the correct behaviour rather than a simplification: turning up user
 * traffic does not speed up your nightly batch job. That rule lives in
 * `engine/workload` because the readout above the canvas quotes the same
 * numbers; this only groups them by the node they arrive at.
 */
const entryRates = (input: SolveInput): Map<string, ClassRates> => {
  const entries = new Map<string, ClassRates>();

  classEntryRates(input.workload, input.trafficFactor ?? 1).forEach((entry) => {
    const atSource = entries.get(entry.source) ?? new Map<string, number>();
    addRate(atSource, entry.classId, entry.rps);
    entries.set(entry.source, atSource);
  });

  return entries;
};

interface Flow {
  offered: Map<string, ClassRates>;
  served: Map<string, ClassRates>;
  iterations: number;
  converged: boolean;
  /** Worst amplification seen while not converging — the retry-storm number. */
  divergence?: SolveResult["divergence"];
}

/**
 * What a node passes downstream.
 *
 * A cache is the one archetype that absorbs rather than forwards: only the
 * misses reach whatever is behind it, and that single line is the difference
 * between a cache looking like a decoration and looking like the reason the
 * database survives.
 */
const forwardedFraction = (component: ComponentDef | undefined): number =>
  component?.archetype === "cache" ? 1 - (component.capacity.hitRate ?? 0) : 1;

const propagate = (
  input: SolveInput,
  components: ReadonlyMap<string, ComponentDef>,
  entries: Map<string, ClassRates>,
): Flow => {
  const componentFor = (nodeId: string) => {
    const node = input.scene.nodes.find((each) => each.id === nodeId);
    return node ? components.get(node.component) : undefined;
  };

  const capacityFor = (nodeId: string) => {
    const node = input.scene.nodes.find((each) => each.id === nodeId);
    return node ? capacityOf(node, components.get(node.component)) : undefined;
  };

  const round = (previous: Map<string, ClassRates>) => {
    const offered = new Map<string, ClassRates>(
      input.scene.nodes.map((node) => [node.id, new Map(entries.get(node.id) ?? [])]),
    );

    input.scene.edges.forEach((edge) => {
      const upstream = previous.get(edge.from.node);
      const downstream = offered.get(edge.to.node);
      if (!upstream || !downstream) return;

      const forwarded = forwardedFraction(componentFor(edge.from.node));

      upstream.forEach((rate, classId) => {
        // `carries` narrows an edge to particular classes; absent means all.
        if (edge.carries && !edge.carries.includes(classId)) return;

        const fanout = forClassOr<number>(edge.fanout, classId, 1);
        const share = forClassOr<number>(edge.share, classId, 1);
        addRate(downstream, classId, rate * forwarded * fanout * share);
      });
    });

    return offered;
  };

  /** Shedding is proportional: a saturated node drops classes evenly. */
  const servedFrom = (offered: Map<string, ClassRates>) =>
    new Map(
      [...offered.entries()].map(([nodeId, rates]) => {
        const capacity = capacityFor(nodeId);
        const total = totalOf(rates);
        const fraction =
          capacity && capacity.effectiveRps > 0 && total > capacity.effectiveRps
            ? capacity.effectiveRps / total
            : 1;

        return [nodeId, new Map([...rates].map(([id, rate]) => [id, rate * fraction]))] as const;
      }),
    );

  const settle = (
    offered: Map<string, ClassRates>,
    iteration: number,
  ): Omit<Flow, "served"> & { offered: Map<string, ClassRates> } => {
    if (iteration >= MAX_ITERATIONS) {
      const worst = [...offered.entries()].reduce<{ nodeId: string; amplification: number }>(
        (found, [nodeId, rates]) => {
          const capacity = capacityFor(nodeId);
          const amplification =
            capacity && capacity.effectiveRps > 0 ? totalOf(rates) / capacity.effectiveRps : 0;
          return amplification > found.amplification ? { nodeId, amplification } : found;
        },
        { nodeId: "", amplification: 0 },
      );

      return {
        offered,
        iterations: iteration,
        converged: false,
        ...(worst.nodeId ? { divergence: worst } : {}),
      };
    }

    const next = round(servedFrom(offered));
    const hasSettled = input.scene.nodes.every((node) => {
      const before = offered.get(node.id) ?? new Map();
      const after = next.get(node.id) ?? new Map();
      return Math.abs(totalOf(before) - totalOf(after)) < CONVERGENCE_EPSILON;
    });

    return hasSettled
      ? { offered: next, iterations: iteration + 1, converged: true }
      : settle(next, iteration + 1);
  };

  const start = new Map<string, ClassRates>(
    input.scene.nodes.map((node) => [node.id, new Map(entries.get(node.id) ?? [])]),
  );
  const result = settle(start, 0);

  return { ...result, served: servedFrom(result.offered) };
};

const statusFor = (
  offeredRps: number,
  utilisation: number,
  inFlightRatio: number,
  component: ComponentDef | undefined,
  replicas: number,
): NodeState["status"] => {
  // A source has no ceiling, so it is never anything but idle or healthy.
  const hasCapacity = (component?.capacity.rpsPerReplica ?? 0) > 0;

  if (hasCapacity && replicas <= 0) return "down";
  if (offeredRps <= 0) return "idle";
  if (!hasCapacity) return "healthy";
  if (utilisation >= 1) return "saturated";
  if (utilisation >= (component?.capacity.shedAbove ?? 1)) return "shedding";
  // Little's Law: a node whose in-flight work exceeds its concurrency is
  // queueing even with throughput headroom — which is how a healthy-looking
  // service ends up stuck behind a saturated database it calls synchronously.
  if (utilisation >= QUEUEING_UTILISATION || inFlightRatio >= 1) return "queueing";

  return "healthy";
};

export interface SolveOptions {
  /** The registry, as an argument — `engine/` never loads it. */
  components: ReadonlyMap<string, ComponentDef>;
}

export function solve(input: SolveInput, { components }: SolveOptions): SolveResult {
  const entries = entryRates(input);
  const flow = propagate(input, components, entries);

  const contributorsTo = (nodeId: string): NonNullable<Derivation["contributors"]> => {
    const raw = input.scene.edges
      .filter((edge) => edge.to.node === nodeId)
      .flatMap((edge) => {
        const upstream = flow.served.get(edge.from.node);
        if (!upstream) return [];

        return [...upstream.entries()]
          .filter(([classId]) => !edge.carries || edge.carries.includes(classId))
          .map(([classId, rate]) => ({
            edgeId: edge.id,
            classId,
            rps:
              rate *
              forClassOr<number>(edge.fanout, classId, 1) *
              forClassOr<number>(edge.share, classId, 1),
          }));
      })
      .sort((left, right) => right.rps - left.rps);

    const total = raw.reduce((sum, each) => sum + each.rps, 0);
    return raw.map((contributor) => ({
      ...contributor,
      sharePct: total > 0 ? (contributor.rps / total) * 100 : 0,
    }));
  };

  // Latency has to resolve across the whole graph before any node's status can
  // be decided, because a caller's occupancy depends on how long its callees
  // keep it waiting. Computing status first and adding downstream latency
  // afterwards — which is what this did — means backpressure never reaches the
  // concurrency check at all.
  const facts = new Map(
    input.scene.nodes.map((node) => {
      const component = components.get(node.component);
      const capacity = capacityOf(node, component);
      const offeredByClass = flow.offered.get(node.id) ?? new Map<string, number>();
      const servedByClass = flow.served.get(node.id) ?? new Map<string, number>();
      const offeredRps = totalOf(offeredByClass);
      const utilisation = capacity.effectiveRps > 0 ? offeredRps / capacity.effectiveRps : 0;

      return [
        node.id,
        {
          node,
          component,
          capacity,
          offeredByClass,
          servedByClass,
          offeredRps,
          servedRps: totalOf(servedByClass),
          utilisation,
          ownLatencyMs: (component?.capacity.serviceTimeMs?.p99 ?? 0) * queueingFactor(utilisation),
          // Per replica, as `CapacitySpec` says in as many words: "All values
          // are per replica. The solver multiplies by `replicas`." Used raw,
          // a six-replica service looked six times more crowded than it was.
          concurrencyLimit: (component?.capacity.concurrency ?? 0) * node.replicas,
        },
      ] as const;
    }),
  );

  const latencyOf = totalLatency(input.scene.edges, facts);
  const nodes: Record<string, NodeState> = {};

  facts.forEach((fact, nodeId) => {
    const latencyMs = latencyOf(nodeId);
    // Little's Law. The occupancy that matters is measured against the TOTAL
    // wait, not the node's own service time, because a worker blocked on a
    // synchronous call downstream is just as unavailable as one doing work.
    const inFlight = (fact.offeredRps * latencyMs) / 1000;
    const inFlightRatio = fact.concurrencyLimit > 0 ? inFlight / fact.concurrencyLimit : 0;

    const baseErrorRate = fact.component?.capacity.baseErrorRate ?? 0;
    const shedRate =
      fact.offeredRps > 0 ? Math.max(0, fact.offeredRps - fact.servedRps) / fact.offeredRps : 0;
    const errorRate = baseErrorRate + shedRate;

    nodes[nodeId] = {
      offeredRps: fact.offeredRps,
      servedRps: fact.servedRps,
      byClass: Object.fromEntries(
        [...fact.offeredByClass.entries()].map(([classId, rate]) => [
          classId,
          { offeredRps: rate, servedRps: fact.servedByClass.get(classId) ?? 0, errorRate },
        ]),
      ),
      utilisation: fact.utilisation,
      queueDepth: Math.max(0, inFlight - fact.concurrencyLimit),
      // One number for two populations: the requests that get served wait this
      // long, the ones shed above fail fast. Splitting them needs a second
      // latency field, and nothing reads one yet.
      latencyMs,
      errorRate,
      status: statusFor(
        fact.offeredRps,
        fact.utilisation,
        inFlightRatio,
        fact.component,
        fact.node.replicas,
      ),
      ...(fact.capacity.shardCount > 1
        ? {
            hottestShardUtilisation:
              fact.capacity.nominalRps > 0
                ? (fact.offeredRps * fact.capacity.hottestShardShare) /
                  (fact.capacity.nominalRps / fact.capacity.shardCount)
                : 0,
          }
        : {}),
      trace: utilisationDerivation(
        fact.offeredRps,
        fact.capacity,
        fact.node,
        fact.component,
        contributorsTo(nodeId),
      ),
    };
  });

  return {
    converged: flow.converged,
    iterations: flow.iterations,
    ...(flow.divergence ? { divergence: flow.divergence } : {}),
    nodes,
    edges: edgeStates(input.scene.edges, flow),
    system: systemMetrics(nodes, entries),
    findings: solveFindings(input.scene.edges, flow),
  };
}

/** The one field the latency walk needs, so it can be called with anything. */
interface HasOwnLatency {
  ownLatencyMs: number;
}

/**
 * A synchronous caller waits for its callee, so the callee's latency is part of
 * the caller's. Async edges are deliberately left out: the caller has already
 * replied by the time the work happens.
 *
 * Walked with a visiting set rather than a topological sort, so a cycle costs a
 * bounded walk instead of a stack overflow.
 */
const totalLatency = (
  edges: Edge[],
  facts: ReadonlyMap<string, HasOwnLatency>,
): ((nodeId: string) => number) => {
  const walk = (nodeId: string, visiting: ReadonlySet<string>): number => {
    const own = facts.get(nodeId)?.ownLatencyMs ?? 0;
    if (visiting.has(nodeId)) return own;

    const seen = new Set(visiting).add(nodeId);
    const downstream = edges
      .filter((edge) => edge.from.node === nodeId && edge.mode === "sync")
      .map((edge) => walk(edge.to.node, seen));

    return own + Math.max(0, ...downstream);
  };

  return (nodeId) => walk(nodeId, new Set());
};

const edgeStates = (edges: Edge[], flow: Flow): Record<string, EdgeState> =>
  Object.fromEntries(
    edges.map((edge) => {
      const upstream = flow.served.get(edge.from.node) ?? new Map<string, number>();

      const byClass = Object.fromEntries(
        [...upstream.entries()]
          .filter(([classId]) => !edge.carries || edge.carries.includes(classId))
          .map(([classId, rate]) => {
            const base =
              rate *
              forClassOr<number>(edge.fanout, classId, 1) *
              forClassOr<number>(edge.share, classId, 1);
            const attempts = forClass<RetryPolicy>(edge.retry, classId)?.attempts ?? 1;
            return [classId, { attemptedRps: base * attempts, baseRps: base }];
          }),
      );

      const baseRps = Object.values(byClass).reduce((sum, each) => sum + each.baseRps, 0);
      const attemptedRps = Object.values(byClass).reduce((sum, each) => sum + each.attemptedRps, 0);

      return [
        edge.id,
        {
          attemptedRps,
          baseRps,
          byClass,
          amplification: baseRps > 0 ? attemptedRps / baseRps : 1,
          timeoutRate: 0,
          breakerOpen: false,
        },
      ];
    }),
  );

/**
 * Facts about the solve itself, not about the design. Rules produce the latter,
 * and they are a separate mechanism.
 */
const solveFindings = (edges: Edge[], flow: Flow): Finding[] => [
  ...(flow.converged
    ? []
    : [
        {
          ruleId: "solve.did-not-converge",
          severity: "error" as const,
          subjects: flow.divergence ? [flow.divergence.nodeId] : [],
          message: "Load keeps growing each pass — nothing in this loop has a capacity ceiling.",
          explain:
            "A cycle feeds load back into itself and none of the nodes on it declare a throughput limit, so there is nothing to bound it. The numbers below are the last pass rather than a settled answer. A loop between nodes that DO have limits settles on its own, into mutual saturation.",
        },
      ]),
  ...(edges.some((edge) => edge.mode === "async")
    ? [
        {
          ruleId: "solve.async-latency-not-modelled",
          severity: "info" as const,
          subjects: edges.filter((edge) => edge.mode === "async").map((edge) => edge.id),
          message: "Async edges are outside the latency budget shown here.",
          explain:
            "The caller has replied before this work happens, so it does not add to the caller's p99. What it does add — queue depth, eventual-consistency lag, load on the consumer — is real and is not modelled yet.",
        },
      ]
    : []),
];

const systemMetrics = (
  nodes: Record<string, NodeState>,
  entries: Map<string, ClassRates>,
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
