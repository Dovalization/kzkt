import { findParamKeyFor } from "kzkt/registry/component";
import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";
import { buildColdCacheDesigns, REFUSING_STATUSES } from "kzkt/simulation/rules/empty-caches";
import { solveWithRetryStorm } from "kzkt/simulation/solver";
import {
  isByRequestClassWrapped,
  listDeclaredValues,
} from "kzkt/simulation/solver/by-request-class";
import { getEdgeNetworkMs, isAwaited } from "kzkt/simulation/solver/edge";
import { resolveCapacity } from "kzkt/simulation/solver/node";

import { applyCommands } from "./commands";
import { getEdge, getNode } from "./lookup";

import type { Design, Edge, NodeInstance, RetryPolicy } from "./design";
import type { Command } from "./history";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { ChangeFix, ChangeRule, Matcher, NumericPredicate, Rule } from "kzkt/registry/rule";
import type { Finding, FindingSubject, SolveInput, SolveResult } from "kzkt/simulation/output";

/**
 * Why more replicas do not clear a finding:
 *
 * - `beyondCapacity`: the node is full at any size, because each copy takes each write.
 * - `fixedReplicas`: a provider runs the node, so the design has no replicas to add.
 * - `timeoutTooShort`: the node has capacity to spare, and its calls still reach the timeout.
 * - `failsWithCapacity`: the node has capacity to spare, and it still fails its calls.
 * - `unsettled`: with more replicas the solve does not settle, so no size can be checked.
 * - `stillFails`: a size clears the finding, but as many requests or messages fail with it.
 */
export type FixUnreachableReason =
  | "beyondCapacity"
  | "fixedReplicas"
  | "timeoutTooShort"
  | "failsWithCapacity"
  | "unsettled"
  | "stillFails";

/** Where the requests or the messages still fail after a fix, and what share of them. */
export interface RemainingFailure {
  /** The node that refuses the most of them itself, or the call where more of them time out. */
  subject: FindingSubject;
  share: number;
  of: "requests" | "messages";
}

/** A fix, and the solve of the design with it. */
export interface ResolvedFix {
  command: Command;
  after: SolveResult;
}

/**
 * Thrown only for a fix that the design puts out of reach. Every other throw here means a rule
 * declares a `fix` shape this file was never taught to build — an authoring bug. A caller
 * resolving a fix on a user's behalf (`fix-preview.tsx`) has to tell the two apart: one is a
 * message worth showing, the other is a bug worth crashing loudly over.
 */
export class FixUnreachable extends Error {
  readonly reason: FixUnreachableReason;
  /** The one subject with no fix, because a finding can name several. */
  readonly subject: FindingSubject;
  /** Set for `stillFails`. */
  readonly remaining: RemainingFailure | undefined;

  constructor(
    message: string,
    reason: FixUnreachableReason,
    subject: FindingSubject,
    remaining?: RemainingFailure,
  ) {
    super(message);
    this.reason = reason;
    this.subject = subject;
    this.remaining = remaining;
  }
}

interface FieldPath {
  endpoint?: "from" | "to";
  bareField: string;
}

const parseFieldPath = (field: string): FieldPath => {
  if (field.startsWith("from."))
    return { endpoint: "from", bareField: field.slice("from.".length) };
  if (field.startsWith("to.")) return { endpoint: "to", bareField: field.slice("to.".length) };
  return { bareField: field };
};

/** The clause that names the subject of a rule and states its fields: the first clause of an `all`. */
const findStatedMatch = (match: Matcher): Matcher =>
  match.kind === "all" || match.kind === "any" ? findStatedMatch(match.of[0] ?? match) : match;

/**
 * The raw predicate `match` already states for `field`. Only meaningful when a
 * fix derives its clearing value from `match` itself — a fix with a `valueFrom`
 * names a field the rule's `match` need not mention at all.
 *
 * `Record<string, unknown>` rather than a typed lookup because `field` is an
 * author-supplied string, not a literal known ahead of time.
 */
const getPredicateAt = (field: string, rule: Rule): unknown => {
  const match = findStatedMatch(rule.match);
  const { endpoint, bareField } = parseFieldPath(field);

  if (match.kind === "node") {
    if (endpoint) {
      throw new Error(
        `resolveFix: "${rule.id}" is node-kind, so "${field}" cannot name an edge endpoint`,
      );
    }
    return (match.where.node as Record<string, unknown>)[bareField];
  }

  if (match.kind !== "edge") {
    throw new Error(
      `resolveFix: "${rule.id}"'s match is a "${match.kind}" composition — fixes are not resolved through all/any/none yet`,
    );
  }

  const edgeWhere = match.where.edge as Record<string, unknown>;
  if (!endpoint) return edgeWhere[bareField];

  const endpointPredicate = edgeWhere[endpoint] as { node?: Record<string, unknown> } | undefined;
  if (!endpointPredicate?.node) {
    throw new Error(
      `resolveFix: "${rule.id}"'s match states no "${endpoint}" clause to read "${field}" from`,
    );
  }
  return endpointPredicate.node[bareField];
};

/**
 * The nearest value that stops the rule's own `match` matching — never one
 * invented beyond what the rule committed to. For a DISCRETE field only:
 * `eq: 3` is cleared by 4, `gt: 3` by 3 itself.
 */
const getClearingThreshold = (value: unknown, field: string): number => {
  const bounds: NumericPredicate =
    typeof value === "number" || (typeof value === "object" && value !== null)
      ? (value as NumericPredicate)
      : (() => {
          throw new Error(
            `resolveFix: "${field}" is not a NumericPredicate in this rule's own match`,
          );
        })();

  const asComparison = typeof bounds === "number" ? { eq: bounds } : bounds;
  if (asComparison.eq !== undefined) return asComparison.eq + 1;
  if (asComparison.gt !== undefined) return asComparison.gt;

  throw new Error(
    `resolveFix: "${field}"'s predicate isn't a shape this mechanism can clear yet (only eq/gt are handled)`,
  );
};

/**
 * The threshold a rule's own `match` states. For a CONTINUOUS field, where
 * there is no next value to step to — `utilisation` is a ratio, so the
 * threshold itself is all a search can aim under.
 */
const getPredicateThreshold = (value: unknown, field: string): number => {
  if (typeof value !== "object" || value === null) {
    throw new Error(`resolveFix: "${field}" is not a NumericPredicate in this rule's own match`);
  }
  const bounds = value as Exclude<NumericPredicate, number>;
  if (bounds.gte !== undefined) return bounds.gte;
  if (bounds.gt !== undefined) return bounds.gt;

  throw new Error(
    `resolveFix: "${field}"'s predicate isn't a shape this mechanism can invert yet (only gte/gt are handled)`,
  );
};

/** What one candidate size gives: whether it clears, and what tells that a larger one cannot. */
interface Trial {
  solution: SolveResult;
  clears: boolean;
  /** Whether the node refuses nothing at this size, for its rate or for its threads. */
  hasRoom: boolean;
  /** The replicas that run, which a scaler can hold above the size tried. */
  replicas: number;
  shards: number;
  utilisation: number | undefined;
  /** What the node serves at this size. */
  servedRps: number;
  /** The figure that the rule states a boundary for. */
  reading: number | undefined;
  /** Whether the subject call can still start a retry storm, by ordinary variation or in a burst. */
  canStartStorm: boolean;
}

/** The outcome of a search: the size, or the last candidate tried where no size clears. */
type SearchResult = { size: number } | { last: Trial };

/** High enough that reaching it means out of capacity's reach, not gave up early. */
const CAPACITY_SEARCH_GIVE_UP_AT = 100_000;

/** A change below this between two sizes is no change: a figure prints with three digits. */
const SAME_FIGURE = 1e-3;

/** Each such solve runs to its iteration limit, so it costs the most and answers nothing. */
const MAX_UNSETTLED_TRIALS = 3;

/**
 * Where a larger size still helps a full node, twice the replicas serve far more: a store that sheds
 * serves twice as much. Where each copy takes each write, they serve a few percent more.
 */
const LEAST_GAIN_OF_TWICE_THE_SIZE = 0.1;

const isSameFigure = (left: number | undefined, right: number | undefined): boolean =>
  left !== undefined &&
  right !== undefined &&
  Math.abs(left - right) <= SAME_FIGURE * Math.max(Math.abs(left), Math.abs(right));

/**
 * Whether twice the size changed nothing, so twice that cannot either. With room at both sizes the
 * figure itself says so. A full node has to be as full as before and serve about as much, which is
 * a store where each copy takes each write. Utilisation alone cannot say so: a store that sheds
 * shows the same utilisation at each size while it serves twice as much.
 *
 * Two sizes say nothing where a scaler runs the same fleet at both, or where a hot shard has one
 * machine at both, because a store has a second copy only past one replica for each shard.
 */
const isPastHelp = (smaller: Trial, larger: Trial): boolean => {
  const isLargerFleet = larger.replicas > smaller.replicas;
  const hasEachShardCovered = smaller.replicas >= smaller.shards;
  if (!isLargerFleet || !hasEachShardCovered) return false;

  return smaller.hasRoom && larger.hasRoom
    ? isSameFigure(smaller.reading, larger.reading)
    : isSameFigure(smaller.utilisation, larger.utilisation) &&
        larger.servedRps < smaller.servedRps * (1 + LEAST_GAIN_OF_TWICE_THE_SIZE);
};

/**
 * The smallest integer `n ≥ from` that clears, given that clearing is monotonic: false up to some
 * point, true from then on. More replicas of a node can also send more load to what it calls, so a
 * capacity fix is not always monotonic. The answer still clears, because each candidate is tried,
 * but a smaller one can exist. Doubles to find an upper bound, then bisects within it.
 */
const findSmallestClearing = (from: number, tryAt: (candidate: number) => Trial): SearchResult => {
  const first = tryAt(from);
  if (first.clears) return { size: from };

  const bisect = (low: number, high: number): number => {
    if (high - low <= 1) return high;
    const mid = Math.floor((low + high) / 2);
    return tryAt(mid).clears ? bisect(low, mid) : bisect(mid, high);
  };
  // `basis` is the last size that settled with an answer: an unsettled one has no figures to read.
  const findAbove = (size: number, basis: Trial, unsettledTrials: number): SearchResult => {
    const next = tryAt(size * 2);
    if (next.clears) return { size: bisect(size, size * 2) };

    const isSettled = next.solution.status === "converged";
    const unsettled = unsettledTrials + (isSettled ? 0 : 1);
    if (unsettled >= MAX_UNSETTLED_TRIALS) return { last: basis.hasRoom ? basis : next };
    if (isSettled && isPastHelp(basis, next)) return { last: next };
    if (size * 2 >= CAPACITY_SEARCH_GIVE_UP_AT) return { last: next };
    return findAbove(size * 2, isSettled ? next : basis, unsettled);
  };
  return findAbove(from, first, 0);
};

/**
 * What a capacity search concluded. The param key travels with the shard count
 * rather than being re-derived at the command site, because its existence is
 * what allowed the search to propose a shard move at all.
 */
interface CapacityFix {
  replicas: number;
  shard?: { paramKey: string; count: number };
}

/**
 * Everything a value source may read, gathered once.
 *
 * Passed whole rather than positionally because the five resolvers below each
 * need a different four of these six, and a `solution` landing where an `input`
 * was meant is the kind of mistake five same-shaped parameter lists invite.
 */
interface FixContext {
  rule: Rule;
  subject: FindingSubject;
  design: Design;
  components: ReadonlyMap<string, ComponentDefinition>;
  solution: SolveResult;
  input: SolveInput;
  /** The design solved at another traffic factor, once per factor for every subject of a finding. */
  solveAtTraffic: (trafficFactor: number) => SolveResult;
}

/** The edge a finding named, or a throw. */
const requireEdgeNamedBy = (design: Design, edgeId: string): Edge => {
  const edge = getEdge(design, edgeId);
  if (!edge) {
    throw new Error(`resolveFix: edge "${edgeId}" named by the issue is not in this design`);
  }
  return edge;
};

interface EdgeSubject {
  edge: Edge;
  toNode: NodeInstance;
}

/**
 * The edge a `valueFrom` was pointed at, and the node on the receiving end of
 * it — which is the node every edge-subject fix actually changes.
 *
 * `valueSource` only shapes the message, so a rule that pairs one of the three
 * with a node subject is told which one it was.
 */
const requireEdgeSubject = (context: FixContext, valueSource: string): EdgeSubject => {
  const { rule, subject, design } = context;

  if (subject.kind !== "edge") {
    throw new Error(`resolveFix: "${rule.id}"'s ${valueSource} value source needs an edge subject`);
  }

  const edge = requireEdgeNamedBy(design, subject.id);
  const toNode = getNode(design, edge.to.nodeId);
  if (!toNode) {
    throw new Error(
      `resolveFix: "${rule.id}"'s edge "${subject.id}" points at "${edge.to.nodeId}", which is not in this design`,
    );
  }

  return { edge, toNode };
};

type CapacityFixKind = Exclude<NonNullable<ChangeFix["valueFrom"]>["kind"], "callerWait">;

interface CapacitySearch {
  subjectKind: FindingSubject["kind"];
  /** The figure that the rule states a boundary for, where it states one. */
  read: (solution: SolveResult, subjectId: string) => number | undefined;
  isCleared: (trial: Pick<Trial, "reading" | "hasRoom" | "canStartStorm">, rule: Rule) => boolean;
  /** Each candidate is solved once for each cache, with that cache empty. */
  isWithoutCaches?: boolean;
  /** The search reads whether a call can start a retry storm, which needs the burst check. */
  asksAboutStorm?: true;
}

const isUnderThreshold = (reading: number | undefined, field: string, rule: Rule): boolean =>
  reading !== undefined && reading < getPredicateThreshold(getPredicateAt(field, rule), field);

const CAPACITY_SEARCHES: Record<CapacityFixKind, CapacitySearch> = {
  replicasForUtilisation: {
    subjectKind: "node",
    read: ({ nodes }, nodeId) => nodes[nodeId]?.utilisation,
    isCleared: ({ reading }, rule) => isUnderThreshold(reading, "utilisation", rule),
  },
  replicasForTimeoutRate: {
    subjectKind: "edge",
    read: ({ edges }, edgeId) => edges[edgeId]?.timeoutRate,
    isCleared: ({ reading }, rule) => isUnderThreshold(reading, "timeoutRate", rule),
  },
  replicasThatRefuseNothing: {
    subjectKind: "node",
    read: () => undefined,
    isCleared: ({ hasRoom }) => hasRoom,
  },
  replicasThatRefuseNothingWithoutCaches: {
    subjectKind: "node",
    read: () => undefined,
    isCleared: ({ hasRoom }) => hasRoom,
    isWithoutCaches: true,
  },
  scaleOutSearch: {
    subjectKind: "edge",
    read: ({ edges }, edgeId) => edges[edgeId]?.amplification,
    isCleared: ({ reading, canStartStorm }, rule) =>
      !canStartStorm && isUnderThreshold(reading, "amplification", rule),
    asksAboutStorm: true,
  },
  replicasThatEndTheStorm: {
    subjectKind: "edge",
    read: () => undefined,
    isCleared: ({ canStartStorm }) => !canStartStorm,
    asksAboutStorm: true,
  },
};

const STORM_STATES = new Set(["retry-storm", "fails-in-a-burst"]);

/** Whether the solve says that this call can start a retry storm. Where it names no call, each one can. */
const canCallStartStorm = ({ retryStorm }: SolveResult, edgeId: string): boolean =>
  retryStorm !== undefined &&
  STORM_STATES.has(retryStorm.state) &&
  (retryStorm.edgeId === undefined || retryStorm.edgeId === edgeId);

/**
 * A fix tries these budgets and no more, because on a large design one try takes seconds. The
 * first refuses retries only where many calls fail, and the second where fewer do.
 */
const BUDGET_PERCENT = 20;
const TIGHTER_BUDGET_PERCENT = 10;

/** The retry policy with no budget above `budgetShare`, for each request class that retries. */
const withBudget = (retry: NonNullable<Edge["retry"]>, budgetShare: number) => {
  const toCappedPolicy = (policy: RetryPolicy): RetryPolicy =>
    policy.attempts < 2
      ? policy
      : { ...policy, budgetShare: Math.min(budgetShare, policy.budgetShare ?? budgetShare) };
  if (!isByRequestClassWrapped(retry)) return toCappedPolicy(retry);

  const byRequestClass = Object.fromEntries(
    Object.entries(retry.byRequestClass).map(([id, policy]) => [id, toCappedPolicy(policy)]),
  );
  return retry.default === undefined
    ? { byRequestClass }
    : { byRequestClass, default: toCappedPolicy(retry.default) };
};

const toBudgetPatch = ({ id, retry }: Edge, percent: number): readonly Command[] =>
  retry === undefined
    ? []
    : [{ op: "patchEdge", edgeId: id, patch: { retry: withBudget(retry, percent / 100) } }];

const isRetriedCall = (edge: Edge): boolean =>
  listDeclaredValues(edge.retry).some((policy) => policy.attempts >= 2);

/** A budget must also hold with this much more traffic: the formulas are too hopeful near a storm. */
const SPARE_TRAFFIC = 1.3;

/**
 * The most requests that may fail with a budget and that traffic. It is a share of its own, not a
 * step above what the design fails now, which lets each budget through where the design fails all.
 */
const MOST_FAILED_SHARE = 0.01;

/**
 * The retry budget with which the design can start no retry storm, by ordinary variation or in a
 * burst, and fails few requests with more traffic: on the calls that the issue names, or else on
 * each call that retries, because a storm can move to another call. Nothing where no budget does
 * both, so that the fix of the rule is offered instead.
 */
const planRetryBudget = (
  { design, components, input }: FixContext,
  namedIds: ReadonlySet<string>,
): readonly Command[] | undefined => {
  const retried = design.edges.filter(isRetriedCall);
  const named = retried.filter((edge) => namedIds.has(edge.id));
  const holds = (commands: readonly Command[]): boolean => {
    const { design: candidate } = applyCommands(design, commands);
    // The busier solve first: it skips the burst check, so it costs less and refuses as much.
    const busier = solveWithRetryStorm(
      { ...input, design: candidate, trafficFactor: (input.trafficFactor ?? 1) * SPARE_TRAFFIC },
      { components, shouldCheckBurst: false },
    );
    if (busier.status !== "converged" || busier.system.errorRate > MOST_FAILED_SHARE) return false;

    const now = solveWithRetryStorm({ ...input, design: candidate }, { components });
    return now.status === "converged" && !STORM_STATES.has(now.retryStorm?.state ?? "calm");
  };

  const widened =
    retried.length > named.length ? [{ calls: retried, percent: BUDGET_PERCENT }] : [];
  const tries = [
    { calls: named, percent: BUDGET_PERCENT },
    ...widened,
    { calls: retried, percent: TIGHTER_BUDGET_PERCENT },
  ];
  for (const { calls, percent } of tries) {
    const commands = calls.flatMap((edge) => toBudgetPatch(edge, percent));
    if (commands.length > 0 && holds(commands)) return commands;
  }
  return undefined;
};

/** The node that a capacity search sizes: the subject itself, or the target of the subject edge. */
const requireSizedNode = (context: FixContext, kind: CapacityFixKind): NodeInstance => {
  const { rule, subject, design } = context;
  if (CAPACITY_SEARCHES[kind].subjectKind === "edge")
    return requireEdgeSubject(context, kind).toNode;

  if (subject.kind !== "node") {
    throw new Error(`resolveFix: "${rule.id}"'s ${kind} value source needs a node subject`);
  }
  const node = getNode(design, subject.id);
  if (!node) {
    throw new Error(`resolveFix: node "${subject.id}" named by the issue is not in this design`);
  }
  return node;
};

const readUnreachableReason = (
  { solution, hasRoom }: Trial,
  nodeId: string,
  subject: FindingSubject,
  kind: CapacityFixKind,
): FixUnreachableReason => {
  if (solution.status !== "converged") return "unsettled";
  if (!hasRoom) return "beyondCapacity";
  if (kind === "replicasForUtilisation") return "beyondCapacity";
  if (kind === "replicasForTimeoutRate") return "timeoutTooShort";

  const timeoutRate = solution.edges[subject.id]?.timeoutRate ?? 0;
  const nodeErrorRate = solution.nodes[nodeId]?.errorRate ?? 0;
  return timeoutRate > nodeErrorRate ? "timeoutTooShort" : "failsWithCapacity";
};

/**
 * The smallest capacity at which the node no longer has what the rule states, from the replicas
 * the node has now: `replicas` alone at the current `shards` first, because each machine past one
 * for each shard adds a share of a copy of the hottest shard. Only if that never clears, which a
 * write charge that grows with each copy can cause, `replicas = shards = N` jointly.
 *
 * Each candidate is a solve of the whole design. A formula for one node cannot see that a retry,
 * a hop or a second caller moves with the size of that node, and the board can.
 */
const findClearingCapacity = (context: FixContext, kind: CapacityFixKind): CapacityFix => {
  const { rule, subject, design, components, input } = context;
  const search = CAPACITY_SEARCHES[kind];
  const node = requireSizedNode(context, kind);
  const component = components.get(node.componentId);
  if (component?.fixedReplicas) {
    throw new FixUnreachable(
      `resolveFix: "${rule.id}" cannot add replicas to "${node.id}", which a provider runs`,
      "fixedReplicas",
      subject,
    );
  }

  const shards = resolveCapacity(node, component).sharding.shards;
  const shardParamKey = findParamKeyFor(component, "shards");

  const tryAt = (replicas: number, atShards: number): Trial => {
    const commands: Command[] = [{ op: "setReplicas", nodeId: node.id, replicas }];
    if (shardParamKey !== undefined && atShards !== shards) {
      commands.push({ op: "setParam", nodeId: node.id, key: shardParamKey, value: atShards });
    }
    const { design: candidate } = applyCommands(design, commands);
    const solveOf = (each: Design): SolveResult =>
      solveWithRetryStorm(
        { ...input, design: each },
        { components, shouldCheckBurst: search.asksAboutStorm === true },
      );
    const isRefusing = (solved: SolveResult): boolean => {
      const state = solved.nodes[node.id];
      return state !== undefined && REFUSING_STATUSES.has(state.loadStatus);
    };
    // With one cache empty at a time, the solve that decides is one where the node still refuses.
    const cold = search.isWithoutCaches
      ? buildColdCacheDesigns(candidate, components).map(solveOf)
      : [];
    const solution = cold.find(isRefusing) ?? cold[0] ?? solveOf(candidate);
    const reading = search.read(solution, subject.id);
    const sized = solution.nodes[node.id];
    const hasRoom = sized !== undefined && !REFUSING_STATUSES.has(sized.loadStatus);
    const canStartStorm = subject.kind === "edge" && canCallStartStorm(solution, subject.id);
    return {
      solution,
      clears:
        solution.status === "converged" &&
        search.isCleared({ reading, hasRoom, canStartStorm }, rule),
      hasRoom,
      replicas: sized?.replicas ?? replicas,
      shards: atShards,
      utilisation: sized?.utilisation,
      servedRps: sized?.throughputRps ?? 0,
      reading,
      canStartStorm,
    };
  };

  const currentReplicas = Math.max(1, node.replicas);
  const alone = findSmallestClearing(currentReplicas, (replicas) => tryAt(replicas, shards));
  if ("size" in alone) return { replicas: alone.size };

  if (shards > 1 && shardParamKey !== undefined) {
    const from = Math.max(shards + 1, currentReplicas);
    const joint = findSmallestClearing(from, (count) => tryAt(count, count));
    if ("size" in joint) {
      return { replicas: joint.size, shard: { paramKey: shardParamKey, count: joint.size } };
    }
  }

  throw new FixUnreachable(
    `resolveFix: "${rule.id}" has no capacity fix within reach for "${subject.id}"`,
    readUnreachableReason(alone.last, node.id, subject, kind),
    subject,
  );
};

/**
 * A timeout a margin above how long the caller waits on this edge at a higher traffic factor.
 * ADR-049 has why a solved wait replaced Phase 12's declared service time.
 *
 * The wait already holds the edge's network time and every call below the target. An unawaited
 * async edge has no caller wait, so its timeout covers the target's own latency and the hop.
 */
const getCallerWaitTimeoutMs = (
  context: FixContext,
  valueFrom: Extract<NonNullable<ChangeFix["valueFrom"]>, { kind: "callerWait" }>,
): number => {
  const { edge, toNode } = requireEdgeSubject(context, "callerWait");
  const atTraffic = context.solveAtTraffic(valueFrom.trafficFactor);

  const callerWaitMs = atTraffic.edges[edge.id]?.callerWaitMs?.[valueFrom.percentile];
  const target = atTraffic.nodes[toNode.id];
  const targetLatencyMs =
    valueFrom.percentile === "p99" ? target?.latencyP99Ms : target?.latencyP50Ms;
  const waitMs = callerWaitMs ?? (targetLatencyMs ?? 0) + getEdgeNetworkMs(edge);
  // A wait below an eighth of a millisecond would round to a timeout of 0, which bounds no call.
  return Math.max(1, Math.round(waitMs * valueFrom.marginFactor));
};

type MutationTarget = { kind: "node"; nodeId: string } | { kind: "edge"; edgeId: string };

/** The node or edge a fix mutates, resolved from one subject of the fired finding. */
const resolveMutationTarget = (context: FixContext, field: string): MutationTarget => {
  const { rule, subject, design } = context;
  const { endpoint } = parseFieldPath(field);

  if (findStatedMatch(rule.match).kind === "node") {
    if (subject.kind !== "node") {
      throw new Error(`resolveFix: "${rule.id}" is node-kind but its issue named an edge`);
    }
    return { kind: "node", nodeId: subject.id };
  }

  if (subject.kind !== "edge") {
    throw new Error(`resolveFix: "${rule.id}" is edge-kind but its issue named a node`);
  }
  if (!endpoint) return { kind: "edge", edgeId: subject.id };

  const edge = requireEdgeNamedBy(design, subject.id);
  return { kind: "node", nodeId: endpoint === "from" ? edge.from.nodeId : edge.to.nodeId };
};

/**
 * What a fix on a node changes. `replicas` is the only node field any shipped
 * rule names, and a capacity search may raise `shards` with it when replicas
 * alone cannot reach the answer.
 */
const planNodeFix = (context: FixContext, fix: ChangeFix, nodeId: string): readonly Command[] => {
  const { rule } = context;
  const { bareField } = parseFieldPath(fix.field);

  if (bareField !== "replicas") {
    throw new Error(
      `resolveFix: "${rule.id}" fixes node field "${bareField}", which resolveFix cannot build a command for yet`,
    );
  }

  // No `valueFrom` is Tier 1a: the clearing value comes straight off this
  // rule's own `match` threshold.
  if (fix.valueFrom === undefined) {
    const stated = getPredicateAt(fix.field, rule);
    return [{ op: "setReplicas", nodeId, replicas: getClearingThreshold(stated, fix.field) }];
  }

  if (fix.valueFrom.kind === "callerWait") {
    throw new Error(
      `resolveFix: "${rule.id}" fixes "replicas" from a "callerWait" value source, which resolveFix cannot build a command for yet`,
    );
  }

  const capacity = findClearingCapacity(context, fix.valueFrom.kind);
  const commands: Command[] = [{ op: "setReplicas", nodeId, replicas: capacity.replicas }];
  if (capacity.shard) {
    commands.push({
      op: "setParam",
      nodeId,
      key: capacity.shard.paramKey,
      value: capacity.shard.count,
    });
  }
  return commands;
};

/** What a fix on an edge changes, by the field it names. */
const planEdgeFix = (context: FixContext, fix: ChangeFix, edgeId: string): readonly Command[] => {
  const { rule } = context;
  const { bareField } = parseFieldPath(fix.field);

  switch (bareField) {
    /*
     * `undefined` REMOVES the key rather than storing `false` — `patchEdge`
     * reads a missing key back as `undefined` and `clearedBy` treats that as a
     * clear, which is also what keeps the design sparse (invariant 3).
     */
    case "awaited":
      return [{ op: "patchEdge", edgeId, patch: { mode: "async", awaited: undefined } }];

    case "fanout": {
      const stated = getPredicateAt(fix.field, rule);
      return [
        { op: "patchEdge", edgeId, patch: { fanout: getClearingThreshold(stated, fix.field) } },
      ];
    }

    case "timeoutMs": {
      if (!fix.valueFrom) {
        throw new Error(
          `resolveFix: "${rule.id}" fixes "timeoutMs" but declares no valueFrom to compute it from`,
        );
      }
      if (fix.valueFrom.kind !== "callerWait") {
        throw new Error(
          `resolveFix: "${rule.id}" fixes "timeoutMs" from a "${fix.valueFrom.kind}" value source, which resolveFix cannot build a command for yet`,
        );
      }
      return [
        {
          op: "patchEdge",
          edgeId,
          patch: { timeoutMs: getCallerWaitTimeoutMs(context, fix.valueFrom) },
        },
      ];
    }

    default:
      throw new Error(
        `resolveFix: "${rule.id}" fixes edge field "${bareField}", which resolveFix cannot build a command for yet`,
      );
  }
};

/** Solves the design at each traffic factor once, however many subjects ask for it. */
const buildTrafficSolver = (
  design: Design,
  input: SolveInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): FixContext["solveAtTraffic"] => {
  const solved = new Map<number, SolveResult>();
  return (trafficFactor) => {
    const known = solved.get(trafficFactor);
    if (known) return known;
    const result = solveWithRetryStorm(
      { ...input, design, trafficFactor },
      { components, shouldCheckBurst: false },
    );
    solved.set(trafficFactor, result);
    return result;
  };
};

/** The change that the `field` of a rule's fix names, for one subject. */
const resolveChange = (
  rule: ChangeRule,
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  solution: SolveResult,
  input: SolveInput,
  solveAtTraffic = buildTrafficSolver(design, input, components),
): readonly Command[] => {
  const { fix } = rule;
  const context: FixContext = {
    rule,
    subject,
    design,
    components,
    solution,
    input,
    solveAtTraffic,
  };
  const target = resolveMutationTarget(context, fix.field);

  return target.kind === "node"
    ? planNodeFix(context, fix, target.nodeId)
    : planEdgeFix(context, fix, target.edgeId);
};

export const resolveFix = (
  rule: ChangeRule,
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  solution: SolveResult,
  input: SolveInput,
): readonly Command[] => {
  const solveAtTraffic = buildTrafficSolver(design, input, components);
  const context = { rule, subject, design, components, solution, input, solveAtTraffic };
  const budgets = rule.fix.retryBudgetFirst
    ? planRetryBudget(context, new Set([subject.id]))
    : undefined;
  return budgets ?? resolveChange(rule, subject, design, components, solution, input);
};

/** The node, and the setting where it is not the replicas, that a sizing command writes. */
const readSizing = (command: Command): { key: string; size: number } | undefined => {
  if (command.op === "setReplicas") return { key: command.nodeId, size: command.replicas };
  return command.op === "setParam" && typeof command.value === "number"
    ? { key: `${command.nodeId} ${command.key}`, size: command.value }
    : undefined;
};

/**
 * Each change once, and one size for each node. Two callers of one node can each ask for their
 * own, and only the largest clears both.
 */
const mergeCommands = (commands: readonly Command[]): readonly Command[] => {
  const largest = new Map<string, number>();
  commands.forEach((command) => {
    const sizing = readSizing(command);
    if (sizing) largest.set(sizing.key, Math.max(largest.get(sizing.key) ?? 0, sizing.size));
  });
  const kept = commands.filter((command) => {
    const sizing = readSizing(command);
    return sizing === undefined || sizing.size === largest.get(sizing.key);
  });
  return [...new Map(kept.map((command) => [JSON.stringify(command), command])).values()];
};

/** Enough for each node to answer the growth of the others. */
const MAX_SIZING_PASSES = 8;

/**
 * Sizes that clear every subject of a finding together. Each node alone gets a size for the load of
 * today, and with all of them larger more load gets through, so one can be full again. Each pass
 * starts from the sizes of the one before, until a pass changes nothing.
 */
const resolveSizesTogether = (
  design: Design,
  resolveOn: (design: Design) => readonly Command[],
  passesLeft = MAX_SIZING_PASSES,
): readonly Command[] => {
  const commands = resolveOn(design);
  const hasOneNode =
    new Set(commands.flatMap((each) => (each.op === "setReplicas" ? [each.nodeId] : []))).size < 2;
  if (hasOneNode || passesLeft <= 1) return commands;

  const isSameSize = commands.every(
    (each) => each.op !== "setReplicas" || getNode(design, each.nodeId)?.replicas === each.replicas,
  );
  if (isSameSize) return commands;

  const { design: sized } = applyCommands(design, commands);
  return mergeCommands([...commands, ...resolveSizesTogether(sized, resolveOn, passesLeft - 1)]);
};

/** The share of the requests that fail, and of the messages that the calls nobody awaits lose. */
const readFailedShares = (
  design: Design,
  solution: SolveResult,
): Record<RemainingFailure["of"], number> => {
  const unawaited = design.edges.flatMap((edge) => {
    const state = solution.edges[edge.id];
    return !isAwaited(edge) && state ? [state] : [];
  });
  const sentRps = unawaited.reduce((total, state) => total + state.baseRps, 0);
  const lostRps = unawaited.reduce((total, state) => total + state.baseRps * state.errorRate, 0);
  return { requests: solution.system.errorRate, messages: sentRps > 0 ? lostRps / sentRps : 0 };
};

const readWorstShare = (shares: Record<RemainingFailure["of"], number>): number =>
  Math.max(shares.requests, shares.messages);

/** Where the most requests fail after a fix: the node that refuses the most, or a call that times out more. */
const findWorstFailure = (solution: SolveResult): FindingSubject | undefined => {
  const refusals = Object.entries(solution.nodes).map(([id, state]) => ({
    subject: { kind: "node" as const, id },
    failedRps: state.offeredRps * (state.errorBreakdown?.nodeErrorRate ?? 0),
  }));
  const timeouts = Object.entries(solution.edges).map(([id, state]) => ({
    subject: { kind: "edge" as const, id },
    failedRps: state.baseRps * state.timeoutRate,
  }));
  return [...refusals, ...timeouts]
    .filter((each) => each.failedRps > 0)
    .sort((left, right) => right.failedRps - left.failedRps)[0]?.subject;
};

/** How much fewer failures a fix that fills the next node has to leave, so that it is a step. */
const CLEARLY_FEWER_RATIO = 0.9;

const isRefusing = (solution: SolveResult, nodeId: string): boolean => {
  const state = solution.nodes[nodeId];
  return state !== undefined && REFUSING_STATUSES.has(state.loadStatus);
};

/**
 * Throws `stillFails` where a size that clears the finding leaves as many failures. Where a node
 * that it sizes refused 1% or more itself, or a call that it names timed out as often, it has to
 * halve the share that fails or take it under 1%. Elsewhere it must not raise it.
 *
 * One fix that does neither stays: where a node that had room is full after it, and clearly fewer
 * fail. That node has no issue until this fix is applied, and then it has its own.
 */
const requireFewerFailures = (
  rule: ChangeRule,
  finding: Pick<Finding, "subjects">,
  commands: readonly Command[],
  before: { design: Design; solution: SolveResult },
  after: { design: Design; solution: SolveResult },
): void => {
  const beforeShares = readFailedShares(before.design, before.solution);
  const afterShares = readFailedShares(after.design, after.solution);
  const beforeShare = readWorstShare(beforeShares);
  const afterShare = readWorstShare(afterShares);
  if (afterShare < FAILING_ERROR_SHARE) return;

  const sizedNodeIds = commands.flatMap((each) => (each.op === "setReplicas" ? [each.nodeId] : []));
  const wasPartOfFailure =
    sizedNodeIds.some(
      (nodeId) =>
        (before.solution.nodes[nodeId]?.errorBreakdown?.nodeErrorRate ?? 0) >= FAILING_ERROR_SHARE,
    ) ||
    finding.subjects.some(
      (subject) =>
        subject.kind === "edge" &&
        (before.solution.edges[subject.id]?.timeoutRate ?? 0) >= FAILING_ERROR_SHARE,
    );
  const isFewer = wasPartOfFailure
    ? afterShare <= beforeShare / 2
    : afterShare <= beforeShare || isSameFigure(afterShare, beforeShare);
  if (isFewer) return;

  const [subject] = finding.subjects;
  if (subject === undefined) return;
  const failure = findWorstFailure(after.solution) ?? {
    kind: "node",
    id: sizedNodeIds[0] ?? subject.id,
  };
  const isFullNext =
    failure.kind === "node" &&
    !isRefusing(before.solution, failure.id) &&
    isRefusing(after.solution, failure.id) &&
    afterShare <= beforeShare * CLEARLY_FEWER_RATIO;
  if (isFullNext) return;

  throw new FixUnreachable(
    `resolveFix: "${rule.id}" clears its finding and leaves ${String(afterShare)} failing`,
    "stillFails",
    subject,
    {
      subject: failure,
      share: afterShare,
      of: afterShares.messages > afterShares.requests ? "messages" : "requests",
    },
  );
};

/**
 * `resolveFix` for every subject one finding names, as the single `Command`
 * that applying "the fix" for that finding actually is, and the solve of the design with it.
 *
 * One rule firing on four edges is one claim, so it is one history entry —
 * `batch`, rather than N edits a single undo would only half reverse.
 *
 * A fix that sets a count is proved on that solve: `requireFewerFailures`.
 */
export const resolveFixForFinding = (
  rule: ChangeRule,
  finding: Pick<Finding, "subjects">,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  solution: SolveResult,
  input: SolveInput,
): ResolvedFix => {
  const solveAtTraffic = buildTrafficSolver(design, input, components);
  const resolveOn = (current: Design): readonly Command[] =>
    mergeCommands(
      finding.subjects.flatMap((subject) =>
        resolveChange(rule, subject, current, components, solution, input, solveAtTraffic),
      ),
    );
  /** One budget for all the calls of the issue, proved together. */
  const planBudgets = (): readonly Command[] | undefined => {
    const [subject] = finding.subjects;
    if (!rule.fix.retryBudgetFirst || subject === undefined) return undefined;
    const context = { rule, subject, design, components, solution, input, solveAtTraffic };
    return planRetryBudget(context, new Set(finding.subjects.map((each) => each.id)));
  };

  const { valueFrom } = rule.fix;
  const isCapacityFix = valueFrom !== undefined && valueFrom.kind !== "callerWait";
  const budgets = planBudgets();
  const commands =
    budgets ?? (isCapacityFix ? resolveSizesTogether(design, resolveOn) : resolveOn(design));

  const [only, ...rest] = commands;
  if (!only) throw new Error(`resolveFixForFinding: "${rule.id}"'s issue named no subjects`);
  const command: Command =
    rest.length === 0 ? only : { op: "batch", label: rule.title, commands: [...commands] };
  const { design: candidate } = applyCommands(design, commands);
  const after = solveWithRetryStorm({ ...input, design: candidate }, { components });
  if (isCapacityFix && budgets === undefined) {
    requireFewerFailures(
      rule,
      finding,
      commands,
      { design, solution },
      { design: candidate, solution: after },
    );
  }
  return { command, after };
};
