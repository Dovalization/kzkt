import { findParamKeyFor } from "kzkt/registry/component";
import { solve } from "kzkt/simulation/solver";
import { getEdgeNetworkMs } from "kzkt/simulation/solver/edge";
import { resolveCapacity } from "kzkt/simulation/solver/node";

import { applyCommands } from "./commands";
import { getEdge, getNode } from "./lookup";

import type { Design, Edge, NodeInstance } from "./design";
import type { Command } from "./history";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Fix, NumericPredicate, Rule } from "kzkt/registry/rule";
import type { Finding, FindingSubject, SolveInput, SolveResult } from "kzkt/simulation/output";

/**
 * Why more replicas do not clear a finding:
 *
 * - `beyondCapacity`: the node is full at any size, because each copy takes each write.
 * - `fixedReplicas`: a provider runs the node, so the design has no replicas to add.
 * - `timeoutTooShort`: the node has capacity to spare, and its calls still reach the timeout.
 * - `failsWithCapacity`: the node has capacity to spare, and it still fails its calls.
 */
export type FixUnreachableReason =
  "beyondCapacity" | "fixedReplicas" | "timeoutTooShort" | "failsWithCapacity";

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

  constructor(message: string, reason: FixUnreachableReason, subject: FindingSubject) {
    super(message);
    this.reason = reason;
    this.subject = subject;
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

/**
 * The raw predicate `match` already states for `field`. Only meaningful when a
 * fix derives its clearing value from `match` itself — a fix with a `valueFrom`
 * names a field the rule's `match` need not mention at all.
 *
 * `Record<string, unknown>` rather than a typed lookup because `field` is an
 * author-supplied string, not a literal known ahead of time.
 */
const getPredicateAt = (field: string, rule: Rule): unknown => {
  const { match } = rule;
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

/**
 * The smallest integer `n ≥ from` for which `clears(n)` holds, given
 * `clears` is monotonic — false up to some point, true from then on. More
 * replicas of a node can also send more load to what it calls, so a capacity
 * fix is not always monotonic. The answer still clears, because each candidate
 * is tried, but a smaller one can exist. Doubles to find an upper bound, then
 * bisects within it.
 * `undefined` if `giveUpAt` is reached without `clears` ever turning true —
 * a fix genuinely out of capacity's reach, not a failure of the search.
 */
const findSmallestClearing = (
  from: number,
  clears: (candidate: number) => boolean,
  giveUpAt: number,
): number | undefined => {
  if (clears(from)) return from;

  const findUpperBound = (candidate: number): number =>
    candidate >= giveUpAt || clears(candidate) ? candidate : findUpperBound(candidate * 2);
  const upper = findUpperBound(from * 2);
  if (!clears(upper)) return undefined;

  const bisect = (low: number, high: number): number => {
    if (high - low <= 1) return high;
    const mid = Math.floor((low + high) / 2);
    return clears(mid) ? bisect(low, mid) : bisect(mid, high);
  };
  return bisect(from, upper);
};

/** High enough that reaching it means out of capacity's reach, not gave up early. */
const CAPACITY_SEARCH_GIVE_UP_AT = 100_000;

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
    throw new Error(`resolveFix: edge "${edgeId}" named by the finding is not in this design`);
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

type CapacityFixKind = Exclude<NonNullable<Fix["valueFrom"]>["kind"], "callerWait">;

/** The solved figure that each capacity search brings under the threshold of its rule. */
const CAPACITY_READINGS: Record<
  CapacityFixKind,
  {
    field: string;
    subjectKind: FindingSubject["kind"];
    read: (solution: SolveResult, subjectId: string) => number | undefined;
  }
> = {
  replicasForUtilisation: {
    field: "utilisation",
    subjectKind: "node",
    read: (solution, nodeId) => solution.nodes[nodeId]?.utilisation,
  },
  replicasForTimeoutRate: {
    field: "timeoutRate",
    subjectKind: "edge",
    read: (solution, edgeId) => solution.edges[edgeId]?.timeoutRate,
  },
  scaleOutSearch: {
    field: "amplification",
    subjectKind: "edge",
    read: (solution, edgeId) => solution.edges[edgeId]?.amplification,
  },
};

/** The node that a capacity search sizes: the subject itself, or the target of the subject edge. */
const requireSizedNode = (context: FixContext, kind: CapacityFixKind): NodeInstance => {
  const { rule, subject, design } = context;
  if (CAPACITY_READINGS[kind].subjectKind === "edge")
    return requireEdgeSubject(context, kind).toNode;

  if (subject.kind !== "node") {
    throw new Error(`resolveFix: "${rule.id}"'s ${kind} value source needs a node subject`);
  }
  const node = getNode(design, subject.id);
  if (!node) {
    throw new Error(`resolveFix: node "${subject.id}" named by the finding is not in this design`);
  }
  return node;
};

const readUnreachableReason = (
  largest: SolveResult,
  nodeId: string,
  subject: FindingSubject,
  kind: CapacityFixKind,
): FixUnreachableReason => {
  const node = largest.nodes[nodeId];
  const isFull = node?.status === "saturated" || node?.status === "shedding";
  if (isFull || kind === "replicasForUtilisation") return "beyondCapacity";
  if (kind === "replicasForTimeoutRate") return "timeoutTooShort";

  const timeoutRate = largest.edges[subject.id]?.timeoutRate ?? 0;
  return timeoutRate > (node?.errorRate ?? 0) ? "timeoutTooShort" : "failsWithCapacity";
};

/**
 * The smallest capacity that brings the rule's own figure under its threshold, from the replicas
 * the node has now: `replicas` alone at the current `shards` first, because each machine past one
 * for each shard adds a share of a copy of the hottest shard. Only if that never clears, which a
 * write charge that grows with each copy can cause, `replicas = shards = N` jointly.
 *
 * Each candidate is a solve of the whole design. A formula for one node cannot see that a retry,
 * a hop or a second caller moves with the size of that node, and the board can.
 */
const findClearingCapacity = (context: FixContext, kind: CapacityFixKind): CapacityFix => {
  const { rule, subject, design, components, input } = context;
  const { field, read } = CAPACITY_READINGS[kind];
  const node = requireSizedNode(context, kind);
  const threshold = getPredicateThreshold(getPredicateAt(field, rule), field);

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

  const solveAt = (replicas: number, atShards: number): SolveResult => {
    const commands: Command[] = [{ op: "setReplicas", nodeId: node.id, replicas }];
    if (shardParamKey !== undefined && atShards !== shards) {
      commands.push({ op: "setParam", nodeId: node.id, key: shardParamKey, value: atShards });
    }
    const { design: candidate } = applyCommands(design, commands);
    return solve({ ...input, design: candidate }, { components });
  };
  const clearsAt = (replicas: number, atShards: number): boolean => {
    const candidate = solveAt(replicas, atShards);
    const reading = read(candidate, subject.id);
    return candidate.status === "converged" && reading !== undefined && reading < threshold;
  };

  const currentReplicas = Math.max(1, node.replicas);
  const replicasAlone = findSmallestClearing(
    currentReplicas,
    (replicas) => clearsAt(replicas, shards),
    CAPACITY_SEARCH_GIVE_UP_AT,
  );
  if (replicasAlone !== undefined) return { replicas: replicasAlone };

  const joint =
    shards > 1 && shardParamKey !== undefined
      ? findSmallestClearing(
          Math.max(shards + 1, currentReplicas),
          (count) => clearsAt(count, count),
          CAPACITY_SEARCH_GIVE_UP_AT,
        )
      : undefined;
  if (joint !== undefined && shardParamKey !== undefined) {
    return { replicas: joint, shard: { paramKey: shardParamKey, count: joint } };
  }

  throw new FixUnreachable(
    `resolveFix: "${rule.id}" has no capacity fix within reach for "${subject.id}"`,
    readUnreachableReason(solveAt(CAPACITY_SEARCH_GIVE_UP_AT, shards), node.id, subject, kind),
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
  valueFrom: Extract<NonNullable<Fix["valueFrom"]>, { kind: "callerWait" }>,
): number => {
  const { edge, toNode } = requireEdgeSubject(context, "callerWait");
  const atTraffic = context.solveAtTraffic(valueFrom.trafficFactor);

  const callerWaitMs = atTraffic.edges[edge.id]?.callerWaitMs?.[valueFrom.percentile];
  const target = atTraffic.nodes[toNode.id];
  const targetLatencyMs =
    valueFrom.percentile === "p99" ? target?.latencyP99Ms : target?.latencyP50Ms;
  const waitMs = callerWaitMs ?? (targetLatencyMs ?? 0) + getEdgeNetworkMs(edge);
  return Math.round(waitMs * valueFrom.marginFactor);
};

type MutationTarget = { kind: "node"; nodeId: string } | { kind: "edge"; edgeId: string };

/** The node or edge a fix mutates, resolved from one subject of the fired finding. */
const resolveMutationTarget = (context: FixContext, field: string): MutationTarget => {
  const { rule, subject, design } = context;
  const { endpoint } = parseFieldPath(field);

  if (rule.match.kind === "node") {
    if (subject.kind !== "node") {
      throw new Error(`resolveFix: "${rule.id}" is node-kind but its finding named an edge`);
    }
    return { kind: "node", nodeId: subject.id };
  }

  if (subject.kind !== "edge") {
    throw new Error(`resolveFix: "${rule.id}" is edge-kind but its finding named a node`);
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
const planNodeFix = (context: FixContext, fix: Fix, nodeId: string): readonly Command[] => {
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
const planEdgeFix = (context: FixContext, fix: Fix, edgeId: string): readonly Command[] => {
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

    case "mode": {
      const stated = getPredicateAt(fix.field, rule);
      if (stated !== "sync" && stated !== "async") {
        throw new Error(`resolveFix: "${rule.id}" states a non-mode value for "mode"`);
      }
      return [{ op: "patchEdge", edgeId, patch: { mode: stated === "sync" ? "async" : "sync" } }];
    }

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
    const result = solve({ ...input, design, trafficFactor }, { components });
    solved.set(trafficFactor, result);
    return result;
  };
};

export const resolveFix = (
  rule: Rule,
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  solution: SolveResult,
  input: SolveInput,
  solveAtTraffic = buildTrafficSolver(design, input, components),
): readonly Command[] => {
  const { fix } = rule;
  if (!fix) throw new Error(`resolveFix: "${rule.id}" declares no fix`);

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

/**
 * One size for each node. Two callers of one node can each ask for their own, and only the
 * largest clears both.
 */
const keepLargestSize = (commands: readonly Command[]): Command[] => {
  const largest = new Map<string, number>();
  commands.forEach((command) => {
    if (command.op !== "setReplicas") return;
    largest.set(command.nodeId, Math.max(largest.get(command.nodeId) ?? 0, command.replicas));
  });
  return commands.filter(
    (command) => command.op !== "setReplicas" || command.replicas === largest.get(command.nodeId),
  );
};

/**
 * `resolveFix` for every subject one finding names, as the single `Command`
 * that applying "the fix" for that finding actually is.
 *
 * One rule firing on four edges is one claim, so it is one history entry —
 * `batch`, rather than N edits a single undo would only half reverse.
 * Flattened before deduplicating because `resolveFix` returns more than one
 * command for a single subject when replicas alone cannot clear it and
 * `shards` moves too, and two subjects can resolve to the identical `setReplicas`.
 */
export const resolveFixForFinding = (
  rule: Rule,
  finding: Pick<Finding, "subjects">,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  solution: SolveResult,
  input: SolveInput,
): Command => {
  const seen = new Set<string>();
  const solveAtTraffic = buildTrafficSolver(design, input, components);
  const resolved = finding.subjects.flatMap((subject) =>
    resolveFix(rule, subject, design, components, solution, input, solveAtTraffic),
  );
  const commands = keepLargestSize(resolved).filter((command) => {
    const key = JSON.stringify(command);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const [only, ...rest] = commands;
  if (!only) throw new Error(`resolveFixForFinding: "${rule.id}"'s finding named no subjects`);
  return rest.length === 0 ? only : { op: "batch", label: rule.title, commands };
};
