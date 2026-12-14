import { toWriteRequestClassIds } from "../workload";
import { getRatesAt, type RequestClassRates, sumRps, writeRate } from "./by-request-class";
import {
  buildDesignIndex,
  canCeilingBind,
  findUnknownRequestClassValues,
  findUnreachedRequestClassIds,
  getCapacityAt,
  getConformingRates,
  getEntryRates,
  type KeyedField,
  toRequestClassIds,
  type UnknownRequestClassValue,
} from "./design-index";
import { buildEdgeStates } from "./edge";
import { type Flow, propagate, type SolveStart, withScaleFloors } from "./graph";
import { type BoundedValue, clampSolveInput } from "./input-bounds";
import { interpolateP95, toMean } from "./lognormal";
import { getChargedRps, getScaledReplicas, writeChargeMultiplier } from "./node";
import { findContributorsTo, type LastIterationNode, toNodeState } from "./node-state";

import type { ComponentDefinition } from "kzkt/registry/component";
import type { Severity } from "kzkt/registry/rule";
import type {
  Finding,
  FindingSubject,
  LatencySplit,
  NodeState,
  SolveInput,
  SolveResult,
} from "kzkt/simulation/output";

/**
 * The assembly point: builds the `DesignIndex` once, calls `propagate` to get
 * a settled `Flow`, and shapes that into `SolveResult` — the per-node figures
 * via `node.ts`'s `toNodeState`, the headline via `buildSystemMetrics` below, and
 * `solveFindings` for what only the solve itself (not a rule against the
 * design) can say.
 *
 * Pure: same input, same output, no clock, no ambient state, no registry
 * lookup of its own. That is what makes run history cheap (store designs,
 * re-derive results) and what makes a diff meaningful (any difference in the
 * output is attributable to a difference in the input).
 *
 * Per request class from the first line, because retrofitting request classes onto a
 * scalar solver means touching every line of it — and the per request class
 * breakdown is the whole payoff: "at 320%, of which 78% is analytics reads"
 * points at a fix, where "at 320%" points at a shrug.
 */

export interface SolveOptions {
  /** The registry, as an argument — the solver never loads it. */
  components: ReadonlyMap<string, ComponentDefinition>;
  /** Not part of `SolveInput`, so a cache keyed on the input holds calm solves only. */
  from?: SolveStart;
}

export function solve(
  declaredInput: SolveInput,
  { components, from = "calm" }: SolveOptions,
): SolveResult {
  const { input, boundedValues } = clampSolveInput(declaredInput, components);
  const declaredIndex = buildDesignIndex(
    input.design,
    components,
    toWriteRequestClassIds(input.workload),
  );
  const entries = getEntryRates(input, declaredIndex);
  const unreached = findUnreachedRequestClassIds(input, declaredIndex);
  const unknownRequestClassValues = findUnknownRequestClassValues(input, components);
  const requestClassIds = toRequestClassIds(input);
  const flow = propagate(declaredIndex, entries, requestClassIds, from);
  const designIndex = withScaleFloors(declaredIndex, flow.scaleFloors);

  // Latency has to resolve across the whole graph before any node's status can
  // be decided, because a caller's in-flight count depends on how long the services
  // it calls keep it waiting — `propagate` already did that, per round, so this
  // reads the settled answer rather than recomputing it.
  const settledNodes = new Map<string, LastIterationNode>(
    [...designIndex.nodes.entries()].map(([nodeId, entry]) => {
      const offeredByRequestClass = getRatesAt(nodeId, flow.offered);
      const servedByRequestClass = getRatesAt(nodeId, flow.served);
      const offeredRps = sumRps(offeredByRequestClass);
      // What the node let in past its rate limit, which is all of it with no limit. The
      // fleet is busy with what it let in, and a refusal at the door costs it nothing.
      const conformingByRequestClass = getConformingRates(entry, offeredByRequestClass);
      const conformingRps = sumRps(conformingByRequestClass);
      const writeRps = writeRate(conformingByRequestClass, designIndex.writeRequestClassIds);

      // A write is applied by every replica, so it is charged more than a read
      // against the same capacity — `writeChargeMultiplier`. `offeredRps` stays
      // the rate that actually arrived, which is what the face reports.
      // The settled fleet, which is what every reading below is about: the
      // machines this node ended up running, not the ones it was declared with.
      // `costUnits` rides on it too, which is the whole point — a fleet that
      // grew to answer the traffic is a bill that grew with it.
      const capacity = getCapacityAt(entry, conformingRps);
      const replicas = getScaledReplicas(entry.node, entry.resolved, conformingRps);

      const chargedRps = getChargedRps(
        conformingRps,
        writeRps,
        writeChargeMultiplier(entry.component?.archetype, replicas, capacity, entry.resolved),
      );

      return [
        nodeId,
        {
          node: entry.node,
          archetype: entry.component?.archetype,
          resolved: entry.resolved,
          capacity,
          replicas,
          offeredByRequestClass,
          servedByRequestClass,
          offeredRps,
          conformingRps,
          conformingByRequestClass,
          writeRps,
          throughputRps: sumRps(servedByRequestClass),
          utilisation: capacity.effectiveRps > 0 ? chargedRps / capacity.effectiveRps : 0,
          concurrencyLimit: entry.resolved.concurrency * replicas,
        },
      ] as const;
    }),
  );

  const latencyByNodeRequestClass = keepArrivingClasses(
    flow.latencyByNodeRequestClass,
    flow.offered,
  );
  const latencyP50ByNodeRequestClass = keepArrivingClasses(
    flow.latencyP50ByNodeRequestClass,
    flow.offered,
  );
  const latencySplitByNodeRequestClass = keepArrivingClasses(
    flow.latencySplitByNodeRequestClass,
    flow.offered,
  );

  /**
   * The split belonging to the request class that PRODUCED `latencyMs`, not a split
   * collapsed on its own.
   *
   * Per-term maxima would not sum to the total — the slowest request class
   * downstream need not be the one queueing hardest — so the card would show
   * three bars adding up to more than the number beside them.
   */
  const findSlowestRequestClassId = (nodeId: string): string | undefined =>
    [...(latencyByNodeRequestClass.get(nodeId)?.entries() ?? [])].reduce<
      { requestClassId: string; latencyMs: number } | undefined
    >(
      (slowest, [requestClassId, latencyMs]) =>
        slowest && slowest.latencyMs >= latencyMs ? slowest : { requestClassId, latencyMs },
      undefined,
    )?.requestClassId;

  const getLatencySplit = (nodeId: string): LatencySplit | undefined => {
    const requestClassId = findSlowestRequestClassId(nodeId);
    return requestClassId === undefined
      ? undefined
      : latencySplitByNodeRequestClass.get(nodeId)?.get(requestClassId);
  };

  /** The median of the same request class, so that the pair of a node is the pair of one request type. */
  const getLatencyP50Ms = (nodeId: string): number => {
    const requestClassId = findSlowestRequestClassId(nodeId);
    return requestClassId === undefined
      ? 0
      : (latencyP50ByNodeRequestClass.get(nodeId)?.get(requestClassId) ?? 0);
  };

  const edges = buildEdgeStates(input.design.edges, designIndex, flow);
  const getPoolCeiling = (nodeId: string) => {
    const rps = flow.ceilings.get(nodeId);
    const terms = flow.ceilingTerms.get(nodeId);
    if (rps === undefined || terms === undefined) return {};

    const waitedOn = input.design.edges
      .flatMap((edge) => {
        const state = edges[edge.id];
        if (edge.from.nodeId !== nodeId || state?.holdsCallerPool !== true) return [];

        const wait = state.callerWaitMs ?? { p50: 0, p99: 0 };
        return [{ edgeId: edge.id, threadsHeld: state.attemptedRps * toMean(wait.p50, wait.p99) }];
      })
      .reduce<{ edgeId: string; threadsHeld: number } | undefined>(
        (most, each) => (most && most.threadsHeld >= each.threadsHeld ? most : each),
        undefined,
      );
    return { ceiling: { rps, terms, waitedOnEdgeId: waitedOn?.edgeId } };
  };

  const nodes: Record<string, NodeState> = Object.fromEntries(
    [...settledNodes].map(([nodeId, settled]) => [
      nodeId,
      toNodeState(settled, {
        latencyMs: getWorstValue(latencyByNodeRequestClass, nodeId),
        latencyP50Ms: getLatencyP50Ms(nodeId),
        latencySplit: getLatencySplit(nodeId),
        errorRateByRequestClass: getRatesAt(nodeId, flow.errorRateByNodeRequestClass),
        errorBreakdownByRequestClass:
          flow.errorBreakdownByNodeRequestClass.get(nodeId) ?? new Map(),
        latencyByRequestClass: getRatesAt(nodeId, latencyByNodeRequestClass),
        latencyP50ByRequestClass: getRatesAt(nodeId, latencyP50ByNodeRequestClass),
        contributors: findContributorsTo(nodeId, designIndex, flow),
        canCeilingBind: canCeilingBind(designIndex, nodeId),
        isPoolAtLimit: flow.fullPoolNodeIds.includes(nodeId),
        ...getPoolCeiling(nodeId),
      }),
    ]),
  );

  return {
    status: flow.status,
    iterations: flow.iterations,
    ...(flow.divergence ? { divergence: flow.divergence } : {}),
    nodes,
    edges,
    system: buildSystemMetrics(
      nodes,
      entries,
      latencyByNodeRequestClass,
      latencyP50ByNodeRequestClass,
      flow.errorRateByNodeRequestClass,
    ),
    findings: solveFindings({
      flow,
      unreachedRequestClassIds: unreached,
      unknownRequestClassValues,
      boundedValues,
    }),
  };
}

/**
 * Each node's walked values, cut down to the request classes that actually arrive
 * there.
 *
 * The walk answers every (node, request class) pair, and has to: a retry path or a
 * cycle seed may need a request class nothing currently flows through. A node's
 * HEADLINE is over the traffic it carries. Taking the maximum over every
 * request class was harmless while each saw the same service time at a node; once a
 * write costs more than a read, `feed.read-path`'s `authors` reported the
 * write figure on a store its writes never reach — `carries` keeps them off
 * the one edge into it. A node nothing reaches keeps every request class, so an idle
 * card still shows a service time rather than a zero.
 */
const keepArrivingClasses = <T>(
  byNodeRequestClass: ReadonlyMap<string, ReadonlyMap<string, T>>,
  offered: ReadonlyMap<string, RequestClassRates>,
): Map<string, Map<string, T>> =>
  new Map(
    [...byNodeRequestClass].map(([nodeId, walked]) => {
      const arriving = getRatesAt(nodeId, offered);
      const reaching = new Map(
        [...walked].filter(([requestClassId]) => (arriving.get(requestClassId) ?? 0) > 0),
      );
      return [nodeId, reaching.size > 0 ? reaching : new Map(walked)];
    }),
  );

/**
 * The worst request class's walk, as the node's one number.
 *
 * Latency is per request class in the ways the schema is — `carries` zeroes a
 * request class's reach down an edge, and `timeoutMs`/`retry`/`fanout` are all
 * `ByRequestClass` — so request classes can walk different waits through the same node, and
 * `NodeState.latencyP99Ms` has one line to show for it. The maximum is the honest
 * single answer: a face that showed the first-declared request class's latency would
 * go green the moment the slow traffic was declared second.
 */
const getWorstValue = (
  byNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
  nodeId: string,
): number => Math.max(0, ...getRatesAt(nodeId, byNodeRequestClass).values());

/**
 * The worst request class's p95, fitted where it was walked.
 *
 * The other two headline quantiles each take their own maximum, which is
 * right: the slowest path at the median need not be the slowest at the tail.
 * Fitting a curve ACROSS those two maxima is what was wrong — a p50 of 20 from
 * one request class under a p99 of 36 from another gave a p95 of 30.3 describing
 * neither. Each pair is read at 95 where the walk produced it, and the
 * maximum comes after. scope-simulation-audit P4
 *
 * The union of both maps rather than either one, because a request class missing
 * from one of them is a pair with a zero half, not a pair to skip — which is
 * the reading `getRatesAt`'s own `?? 0` already takes everywhere else.
 */
const getWorstLatencyP95Ms = (
  latencyByNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
  latencyP50ByNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
  nodeId: string,
): number => {
  const p99ByRequestClass = getRatesAt(nodeId, latencyByNodeRequestClass);
  const p50ByRequestClass = getRatesAt(nodeId, latencyP50ByNodeRequestClass);

  return Math.max(
    0,
    ...[...new Set([...p99ByRequestClass.keys(), ...p50ByRequestClass.keys()])].map(
      (requestClassId) =>
        interpolateP95(
          p50ByRequestClass.get(requestClassId) ?? 0,
          p99ByRequestClass.get(requestClassId) ?? 0,
        ),
    ),
  );
};

/**
 * The headline: one throughput, one latency curve, one availability —
 * collapses the whole graph's `NodeState`s and entry rates to the four
 * numbers the header shows. Nothing reads it back.
 */
const buildSystemMetrics = (
  nodes: Record<string, NodeState>,
  entries: Map<string, Map<string, number>>,
  latencyByNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
  latencyP50ByNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
  errorRateByNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
): SolveResult["system"] => {
  const totalRps = [...entries.values()].reduce((sum, rates) => sum + sumRps(rates), 0);

  // The longest synchronous path from any entry point, which is what a caller
  // actually waits for. Latencies already include downstream, so the entry
  // nodes carry the whole path. Each quantile takes its own maximum: the
  // slowest path at the median need not be the slowest at the tail.
  //
  // A maximum over request classes as well, because `NodeState.latencyP99Ms` is already
  // the worst request class's. Stated rather than left to be discovered: with a
  // second request class this headline is the slowest request class's tail regardless of
  // how little traffic it carries, so a nightly batch at half a percent of
  // the load owns the number the header shows.
  //
  // Left as the maximum on purpose. The walk gates a child out of a quantile
  // when its reach falls under 1−q, and the same gate applied here would be
  // consistent — but it needs a rule for the case where no request class clears the
  // bar, it puts a second step-change into a headline number, and overstating
  // a tail is the safe direction for a tool whose whole claim is that it does
  // not overclaim. A real decision, not an oversight.
  const entryIds = [...entries.keys()];
  const p99 = Math.max(
    0,
    ...entryIds.map((nodeId) => getWorstValue(latencyByNodeRequestClass, nodeId)),
  );
  const p50 = Math.max(
    0,
    ...entryIds.map((nodeId) => getWorstValue(latencyP50ByNodeRequestClass, nodeId)),
  );
  const p95 = Math.max(
    0,
    ...entryIds.map((nodeId) =>
      getWorstLatencyP95Ms(latencyByNodeRequestClass, latencyP50ByNodeRequestClass, nodeId),
    ),
  );

  // Each type's own pair, where it enters, so a surface that names one type
  // shows one path rather than one type's tail beside another's median.
  const byRequestClass = Object.fromEntries(
    [...new Set([...entries.values()].flatMap((rates) => [...rates.keys()]))].map(
      (requestClassId) => {
        const entersAt = entryIds.filter(
          (nodeId) => entries.get(nodeId)?.has(requestClassId) ?? false,
        );
        const getHighestEntryRps = (
          byNodeRequestClass: ReadonlyMap<string, RequestClassRates>,
        ): number =>
          Math.max(
            0,
            ...entersAt.map(
              (nodeId) => getRatesAt(nodeId, byNodeRequestClass).get(requestClassId) ?? 0,
            ),
          );

        return [
          requestClassId,
          {
            p50: getHighestEntryRps(latencyP50ByNodeRequestClass),
            p99: getHighestEntryRps(latencyByNodeRequestClass),
          },
        ];
      },
    ),
  );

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
  const weightedEntryErrorRate = [...entries.entries()].reduce(
    (sum, [nodeId, rates]) =>
      sum +
      [...rates].reduce(
        (nodeSum, [requestClassId, rps]) =>
          nodeSum +
          rps * (getRatesAt(nodeId, errorRateByNodeRequestClass).get(requestClassId) ?? 0),
        0,
      ),
    0,
  );
  const errorRate = totalRps > 0 ? weightedEntryErrorRate / totalRps : 0;

  // A straight sum, unlike everything above it: cost is provisioned rather
  // than served, so it has no entry point to weight by and no path to walk —
  // every node counts once, whether or not any traffic reaches it.
  const costUnits = Object.values(nodes).reduce((sum, node) => sum + node.costUnits, 0);

  return {
    totalRps,
    // Walked from `serviceTimeMs.p50`, not scaled from p99. The old `p99 × 0.35`
    // had nothing behind the 0.35, and no single ratio could have been right:
    // the registry's declared pairs run 45/12, 18/3 and 4/1, so the components
    // do not even share a tail shape.
    p50,
    p95,
    p99,
    byRequestClass,
    errorRate,
    availability: 1 - errorRate,
    costUnits,
  };
};

/**
 * Facts about the ITERATION, and nothing else.
 *
 * There were seven findings here and they were three different kinds of claim
 * wearing one shape:
 *
 *   - facts about the solve — it did not settle, the walk was truncated. These.
 *   - a claim about the DESIGN — the retry storm. Indistinguishable from a rule,
 *     so it is one: `registry/rules/retry-storm.yaml`, where its threshold is
 *     reviewable data rather than a constant compiled into the solver.
 *   - disclosures about what the model does not cover — async latency, retry
 *     backoff. Those never go away and no edit clears them, which is the shape
 *     ADR-033 calls nagging. They are caveats on the edge they concern
 *     now, in the inspector: see `toModelLimits`.
 *
 * What is left is what only the solver can say. Every entry names a node when
 * `getDivergence` found one and fires regardless — `when` is the firing test,
 * `subjects` is what gets named, and for these two the distinction is real.
 */

/** Everything an iteration fact may look at. Read-only: nothing here changes a number. */
interface SolveFacts {
  flow: Flow;
  /** Request classes whose `entryNodeId` names no node in this design — see `getEntryRates`. */
  unreachedRequestClassIds: readonly string[];
  unknownRequestClassValues: readonly UnknownRequestClassValue[];
  /** Values the solve read differently from the design — see `boundSolveInput`. */
  boundedValues: readonly BoundedValue[];
}

interface SolveFinding {
  ruleId: string;
  severity: Severity;
  title: string;
  /**
   * A function of the facts, not a fixed string. These are claims about ONE
   * solve, and the specific number is most of what makes them useful — "load
   * keeps growing" is a category, "at 4.2× its own capacity" is a finding.
   * Entries with nothing to quote spell it `() =>`, which keeps one shape.
   */
  message: (facts: SolveFacts) => string;
  /** The paragraphs that teach, one to a line. Static on purpose: it explains the CLASS. */
  explain: string;
  /** Whether this applies at all. The firing test, and the only one. */
  when: (facts: SolveFacts) => boolean;
  /**
   * What it names. Legitimately empty — a solve that never settles is worth
   * reporting whether or not `getDivergence` could pick a node to blame, so
   * `when` has already decided it fires.
   */
  subjects: (facts: SolveFacts) => FindingSubject[];
}

const toNodeSubjects = (ids: readonly string[]): FindingSubject[] =>
  ids.map((id) => ({ kind: "node", id }));

/**
 * The worst node the iteration could name, or nothing.
 *
 * Empty is a real answer rather than a failure: a cycle in which nothing
 * declares a ceiling has no capacity ratio to rank by, and `getDivergence`'s
 * fallback still comes up empty on a design carrying no load at all.
 */
const listDivergentSubjects = ({ flow }: SolveFacts): FindingSubject[] =>
  toNodeSubjects(flow.divergence ? [flow.divergence.nodeId] : []);

/**
 * Past this, a capacity ratio is quoted as a bound rather than a figure.
 *
 * A runaway loop reaches ratios like 4e18 by the iteration cap — the load is
 * doubling every round and the cap is 64. Printing those digits would claim a
 * precision the last pass does not have, in a finding whose own `explain` says
 * the numbers are not a settled answer. "Past 1000×" is the honest amount of
 * detail, and it is the same thing a user would take from the digits anyway.
 */
const MAX_QUOTED_MULTIPLE = 1000;

/**
 * `toFixed` rather than `toLocaleString`: `solve()` must not read a locale.
 * Non-finite lands in the bounded branch too — an overflowed ratio is still
 * "enormous", and `NaN×` would read as a crash.
 */
const formatMultiple = (ratio: number): string =>
  Number.isFinite(ratio) && ratio < MAX_QUOTED_MULTIPLE
    ? `at ${ratio.toFixed(1)}×`
    : `past ${String(MAX_QUOTED_MULTIPLE)}×`;

const formatPct = (fraction: number): string =>
  Number.isFinite(fraction) ? `${Math.round(fraction * 100).toString()}%` : "an unbounded amount";

/**
 * How bad it got, as a clause to append — or nothing, when the iteration could
 * not name a node.
 *
 * Leading space and trailing full stop live here so a caller writes
 * `` `…ceiling.${worstClause(facts)}` `` and gets a clean sentence either way.
 * The two arms quote different quantities because they ARE different: see
 * `Divergence`.
 *
 * "Moving" rather than "growing" for the second: it is the magnitude of the
 * round-over-round change, and under `oscillating` the load is not growing at
 * all — it is flipping direction, which is the case that arm most often
 * reports.
 */
const formatWorstClause = ({ flow }: SolveFacts): string => {
  if (!flow.divergence) return "";

  return flow.divergence.kind === "over-capacity"
    ? ` The worst is ${formatMultiple(flow.divergence.trafficIntensity)} its own capacity.`
    : ` The busiest is still moving ${formatPct(flow.divergence.growthPerIteration)} per iteration.`;
};

const SOLVE_FINDINGS: readonly SolveFinding[] = [
  {
    ruleId: "solve.did-not-converge",
    severity: "error",
    title: "Load never settles",
    message: (facts) =>
      `Load keeps growing on every iteration, because ${
        facts.flow.cycleNodeIds.length > 0
          ? "nothing in this cycle has a capacity limit"
          : "the design is deeper than the solve's iteration limit"
      }.${formatWorstClause(facts)}`,
    explain: [
      "Load grows on every iteration and never settles. A cycle feeds load back into itself and nothing on it has a capacity limit, or the design is deeper than the solve's iteration limit.",
      "The figures on the board are the last iteration, not an answer.",
      "Give a node in the cycle a capacity limit, or break the cycle. A cycle between nodes with limits settles on its own, into shared saturation.",
      "Where a design has a cycle, load moves one hop per iteration, so a chain longer than the iteration limit runs out of iterations before the load reaches its end.",
    ].join("\n"),
    when: ({ flow }) => flow.status === "diverging",
    subjects: listDivergentSubjects,
  },
  {
    ruleId: "solve.request-class-source-missing",
    severity: "error",
    title: "Traffic that enters nowhere",
    message: ({ unreachedRequestClassIds }) =>
      `${unreachedRequestClassIds.length === 1 ? "A request class enters" : `${String(unreachedRequestClassIds.length)} request classes enter`} at a node this design does not have, so ${unreachedRequestClassIds.length === 1 ? "it adds" : "they add"} no load: ${unreachedRequestClassIds.join(", ")}.`,
    explain: [
      'A request class enters at the node its "Enters at" names. That node is not in this design, so the class adds no load.',
      "Every headline figure then describes only the traffic that did enter, which is less than the workload declares. Removing a node does not move the traffic that entered at it.",
      "In the traffic panel, point the request class at a node that exists, or remove it.",
    ].join("\n"),
    when: ({ unreachedRequestClassIds }) => unreachedRequestClassIds.length > 0,
    subjects: () => [],
  },
  {
    ruleId: "solve.unknown-request-class",
    severity: "warn",
    title: "Request class not declared",
    message: ({ unknownRequestClassValues }) =>
      unknownRequestClassValues.map(describeUnknownRequestClassValue).join(" "),
    explain: [
      "A value on a node or an edge can name a request class: the rate limit of a node for one class, the classes that an edge carries, or a fan-out, share, timeout or retry for one class. A name that the workload does not declare matches no traffic, so the solve does not read that value.",
      "A change of the request classes in the traffic panel also changes the edges. A file that someone edited or merged can still name an old class. Change the name to a class that the workload declares, or remove the value.",
    ].join("\n"),
    when: ({ unknownRequestClassValues }) => unknownRequestClassValues.length > 0,
    subjects: ({ unknownRequestClassValues }) => [
      ...new Map(
        unknownRequestClassValues.map(({ subject }) => [`${subject.kind}:${subject.id}`, subject]),
      ).values(),
    ],
  },
  {
    ruleId: "solve.oscillates",
    severity: "error",
    title: "Load oscillates",
    message: (facts) =>
      `Load keeps swinging between iterations instead of settling, so these figures are the last iteration.${formatWorstClause(facts)}`,
    explain: [
      "Load swings between iterations instead of settling, even after the solve damps it.",
      "The figures on the board are the last iteration, not an answer.",
      "Look for a Fan-out, Share or Carries that differs by request class on a node that sheds, where one class's growth pushes another's share down. An autoscaling fleet that steps up and down is the other usual cause. Change one of them, and the solve usually settles.",
    ].join("\n"),
    when: ({ flow }) => flow.status === "oscillating",
    subjects: listDivergentSubjects,
  },
  {
    ruleId: "solve.still-converging",
    severity: "warn",
    title: "Solve still converging",
    message: (facts) =>
      `The solve reached its iteration limit while still closing in, so these figures are close, not exact.${formatWorstClause(facts)}`,
    explain: [
      "The solve reached its iteration limit while the load was still closing in on an answer. The movement between iterations was small and shrinking.",
      "The figures are close to converged, not exact. This is about the solve, not a problem in the design.",
      "Nothing needs to change. A very deep design converges sooner with a shorter chain.",
    ].join("\n"),
    // Stands down for `solve.sync-cycle-latency-unbounded`, which reaches the
    // cap the same way and says something sharper about why. Load movement
    // genuinely was small in that case — the LATENCY is what kept climbing —
    // so both are true at once and "close to settled" would be the half a
    // user acts on. `supersededBy` is the registry's spelling of this; the
    // solver's own findings are a hardcoded list, so it is spelled in `when`.
    when: ({ flow }) => flow.status === "unfinished" && flow.unsettledCycleNodeIds.length === 0,
    subjects: listDivergentSubjects,
  },
  {
    ruleId: "solve.sync-cycle-latency-unbounded",
    severity: "error",
    title: "Synchronous cycle with no timeout",
    // Nothing to quote: the subjects ARE the answer, and a number would be the
    // last iteration of something that has no last iteration.
    message: () =>
      "These services call each other in a synchronous cycle with no timeout, so the wait never ends.",
    explain: [
      "These services call each other synchronously in a cycle. A caller waits for a callee that waits for the caller.",
      "Each iteration of the solve adds another trip round the cycle, so the latency has no bound. The figures on the board are the last iteration, not an answer.",
      "Set a timeout on one edge in the cycle, which caps the wait at that timeout. Or break the cycle, so the call goes one way.",
    ].join("\n"),
    when: ({ flow }) => flow.unsettledCycleNodeIds.length > 0,
    subjects: ({ flow }) => toNodeSubjects(flow.unsettledCycleNodeIds),
  },
  {
    ruleId: "solve.value-out-of-range",
    severity: "warn",
    title: "Value outside its range",
    message: ({ boundedValues }) =>
      `The solve read ${boundedValues.length === 1 ? "a value" : `${String(boundedValues.length)} values`} differently from the design: ${boundedValues.map(describeBoundedValue).join("; ")}.`,
    explain: [
      "Each setting has a range that the solve reads it within. A value outside that range is held to the nearest end of it, and a value that is not a number is replaced by the default.",
      "The figures on the board use the value the solve used, not the one in the design.",
      "Change the setting to a value inside its range.",
    ].join("\n"),
    when: ({ boundedValues }) => boundedValues.length > 0,
    subjects: ({ boundedValues }) => listUniqueSubjects(boundedValues),
  },
];

const describeFallingValue: Record<KeyedField, (value: number) => string> = {
  fanout: (value) => `its fan-out of ${String(value)}`,
  trafficShare: (value) => `its share of ${String(value)}`,
  timeoutMs: (value) => `its timeout of ${String(value)}ms`,
  retry: (value) => `its retry of ${String(value)} attempts`,
  rateLimitRps: (value) => `its rate limit of ${String(value)} rps`,
};

const formatRequestClassList = (requestClassIds: readonly string[]): string => {
  const quoted = requestClassIds.map((id) => `“${id}”`);
  const last = quoted.pop() ?? "";
  return quoted.length === 0 ? last : `${quoted.join(", ")} and ${last}`;
};

const describeUnknownRequestClassValue = (unknown: UnknownRequestClassValue): string => {
  const kind = unknown.subject.kind;
  const owner = kind === "node" ? "Node" : "Edge";
  if (unknown.field !== "carries") {
    return `${owner} ${unknown.name} names request class “${unknown.requestClassId}”, which no longer exists, so ${describeFallingValue[unknown.field](unknown.value)} falls back to the ${kind}'s default.`;
  }

  const named =
    unknown.requestClassIds.length === 1
      ? `request class ${formatRequestClassList(unknown.requestClassIds)}, which no longer exists`
      : `request classes ${formatRequestClassList(unknown.requestClassIds)}, which no longer exist`;
  return `${owner} ${unknown.name} names ${named}${unknown.isCarryingNothing ? ", so it carries no traffic" : ""}.`;
};

const describeBoundedValue = ({ subject, field, given, used }: BoundedValue): string =>
  `${field}${subject === undefined ? "" : ` on ${subject.id}`} is ${String(given)}, and the solve used ${used === undefined ? "the default" : String(used)}`;

const listUniqueSubjects = (boundedValues: readonly BoundedValue[]): FindingSubject[] => [
  ...new Map(
    boundedValues.flatMap(({ subject }) =>
      subject ? [[`${subject.kind}:${subject.id}`, subject] as const] : [],
    ),
  ).values(),
];

/** What each of the solver's own findings is, with no solve: `kzkt explain` reads it. */
export const SOLVE_FINDING_CATALOGUE = SOLVE_FINDINGS.map(
  ({ ruleId, severity, title, explain }) => ({
    ruleId,
    severity,
    title,
    explain,
  }),
);

const solveFindings = (facts: SolveFacts): Finding[] =>
  SOLVE_FINDINGS.filter((spec) => spec.when(facts)).map(
    ({ ruleId, severity, title, message, explain, subjects }) => ({
      ruleId,
      severity,
      title,
      message: message(facts),
      explain,
      subjects: subjects(facts),
    }),
  );
