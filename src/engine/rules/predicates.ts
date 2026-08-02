import { declaredValues } from "../solver/by-class";

import type {
  ComponentDef,
  Container,
  Edge,
  EdgePredicate,
  NodeInstance,
  NodePredicate,
  NumericPredicate,
  ParamSpec,
} from "../schema";
import type { RuleContext } from "./context";

/**
 * The leaves of the matcher: does this one node, or this one edge, satisfy this
 * one predicate.
 *
 * Composition — `all`, `any`, `none`, and turning a predicate into a set of
 * subjects — belongs to `matcher.ts`. Everything here answers a boolean about a
 * single thing, which is what keeps the set algebra above it readable.
 */

/**
 * A bare number is equality; the object form conjoins every bound present.
 *
 * `undefined` never satisfies anything. That matters most for `utilisation`,
 * which is absent for a node the solver did not reach — and "no number" should
 * read as "this rule has nothing to say", not as zero. A rule firing on nodes
 * that were never solved would be the worst kind of true finding.
 *
 * Note the one sharp edge, which the schema cannot prevent: a bare number and
 * `eq` are float equality. `replicas: { eq: 1 }` is exact and fine; a
 * `utilisation: 0.8` written as a bare number is a rule that will essentially
 * never fire. Bounds are the right tool for anything derived.
 */
export const satisfies = (value: number | undefined, predicate: NumericPredicate): boolean => {
  if (value === undefined) return false;
  if (typeof predicate === "number") return value === predicate;

  return (
    (predicate.gt === undefined || value > predicate.gt) &&
    (predicate.gte === undefined || value >= predicate.gte) &&
    (predicate.lt === undefined || value < predicate.lt) &&
    (predicate.lte === undefined || value <= predicate.lte) &&
    (predicate.eq === undefined || value === predicate.eq)
  );
};

/** `T | T[]` in the schema, so every reader would otherwise branch on it. */
const matchesAny = <T>(expected: T | T[], actual: T | undefined): boolean =>
  actual !== undefined &&
  (Array.isArray(expected) ? expected.includes(actual) : expected === actual);

/**
 * What this param is actually worth on this node, registry default included.
 *
 * Scene params are sparse (invariant 3) — absence means the default is in
 * force, not that the param has no value. Reading `node.params` raw would make
 * a rule disagree with both the solver, which resolves defaults through
 * `affects`, and the inspector, which falls back to `spec.default` for display.
 * A rule about a cache's hit rate has to see 0.85 on a cache nobody has
 * touched, because that is the hit rate.
 *
 * Text params resolve to nothing, deliberately. Invariant 10 keeps free text
 * out of the solver because that is where LLM plausibility would leak into the
 * numbers; a finding is deterministic output too, so the same boundary applies.
 * Enum params are strings and match normally — "partitioning strategy is
 * `range`" is exactly the kind of thing a rule should be able to say.
 */
const resolvedParam = (
  node: NodeInstance,
  component: ComponentDef | undefined,
  key: string,
): number | string | boolean | undefined => {
  const spec: ParamSpec | undefined = component?.params.find((each) => each.key === key);
  if (spec === undefined || spec.kind === "text") return undefined;

  return node.params?.[key] ?? spec.default;
};

const matchesParams = (
  node: NodeInstance,
  component: ComponentDef | undefined,
  expected: NonNullable<NodePredicate["node"]["params"]>,
): boolean =>
  Object.entries(expected).every(([key, want]) => {
    const actual = resolvedParam(node, component, key);

    if (typeof want === "string" || typeof want === "boolean") return actual === want;
    return typeof actual === "number" && satisfies(actual, want);
  });

/**
 * Direct membership only — a node inside a container nested in a trust zone is
 * not treated as being in the trust zone.
 *
 * Unreachable today and honest about it: nothing in the UI creates a container
 * or assigns a child, so no shipped rule declares `inContainer`, and a
 * transitive walk here would be untested machinery answering a question nobody
 * can ask yet. When container authoring lands, decide nesting then — with a
 * scene that has nesting in it to decide against.
 */
const containerOf = (
  nodeId: string,
  kind: Container["kind"],
  containers: Container[],
): string | undefined =>
  containers.find((container) => container.kind === kind && container.children.includes(nodeId))
    ?.id;

export const matchesNode = (
  node: NodeInstance,
  predicate: NodePredicate,
  context: RuleContext,
): boolean => {
  const where = predicate.node;
  const component = context.components.get(node.component);
  // Absent for a node the solver did not reach. Every clause below reads
  // through `satisfies`, which never matches `undefined`, so an unsolved node
  // silently fails a solved-state clause rather than matching it at zero.
  const state = context.solution.nodes[node.id];

  return (
    (where.archetype === undefined || matchesAny(where.archetype, component?.archetype)) &&
    (where.component === undefined || matchesAny(where.component, node.component)) &&
    (where.replicas === undefined || satisfies(node.replicas, where.replicas)) &&
    (where.utilisation === undefined || satisfies(state?.utilisation, where.utilisation)) &&
    (where.status === undefined || matchesAny(where.status, state?.status)) &&
    (where.queueDepth === undefined || satisfies(state?.queueDepth, where.queueDepth)) &&
    (where.latencyMs === undefined || satisfies(state?.latencyMs, where.latencyMs)) &&
    (where.errorRate === undefined || satisfies(state?.errorRate, where.errorRate)) &&
    (where.hottestShardUtilisation === undefined ||
      satisfies(state?.hottestShardUtilisation, where.hottestShardUtilisation)) &&
    (where.params === undefined || matchesParams(node, component, where.params)) &&
    (where.inContainer === undefined ||
      containerOf(node.id, where.inContainer.kind, context.scene.containers ?? []) !== undefined)
  );
};

/**
 * An absent `carries` means the edge carries every class — the solver's own
 * reading, at `solve.ts`'s `!edge.carries || edge.carries.includes(classId)`.
 * So a predicate naming a class matches an edge that does not restrict itself,
 * because such an edge does carry it.
 */
const carriesAny = (edge: Edge, expected: string | string[]): boolean => {
  if (edge.carries === undefined) return true;

  const wanted = Array.isArray(expected) ? expected : [expected];
  return wanted.some((classId) => edge.carries?.includes(classId) ?? false);
};

/** Endpoint lookup that tolerates a dangling reference rather than throwing. */
const endpointMatches = (
  nodeId: string,
  predicate: NodePredicate | undefined,
  context: RuleContext,
): boolean => {
  if (predicate === undefined) return true;

  const node = context.nodesById.get(nodeId);
  return node !== undefined && matchesNode(node, predicate, context);
};

/**
 * Presence of a `byClass` field, as the answer to `hasRetry` / `hasTimeout`.
 *
 * "Declared for any class", not "declared uniformly" — and emptiness rather
 * than falsiness, because a timeout of `0` is still a timeout and a `0` read as
 * absent would make the one rule about missing timeouts miss the tightest one
 * anybody could set.
 */
const declares = <T>(value: Parameters<typeof declaredValues<T>>[0]): boolean =>
  declaredValues<T>(value).length > 0;

export const matchesEdge = (
  edge: Edge,
  predicate: EdgePredicate,
  context: RuleContext,
): boolean => {
  const where = predicate.edge;
  const containers = context.scene.containers ?? [];
  // Absent for an edge the solver did not reach. `satisfies` never matches
  // `undefined`, so such an edge fails an amplification clause rather than
  // matching it at zero — the same reading `matchesNode` gives solved state.
  const state = context.solution.edges[edge.id];

  // Bound out of the predicate so the closure below narrows: TypeScript cannot
  // see that a property checked on the line above is still defined inside a
  // callback, and `where.fanout!` would assert what a `const` proves.
  const fanout = where.fanout;

  return (
    (where.mode === undefined || edge.mode === where.mode) &&
    (where.carries === undefined || carriesAny(edge, where.carries)) &&
    // Any declared class satisfying it is a match. There is one class today, so
    // the distinction is invisible until there is not — but "some class fans out
    // past one" is the question, and asking it per named class would need a
    // class list the predicate does not carry.
    (fanout === undefined ||
      declaredValues<number>(edge.fanout).some((value) => satisfies(value, fanout))) &&
    (where.hasRetry === undefined || declares(edge.retry) === where.hasRetry) &&
    (where.hasTimeout === undefined || declares(edge.timeoutMs) === where.hasTimeout) &&
    (where.hasCircuitBreaker === undefined ||
      (edge.circuitBreaker !== undefined) === where.hasCircuitBreaker) &&
    (where.amplification === undefined || satisfies(state?.amplification, where.amplification)) &&
    (where.crossesContainer === undefined ||
      containerOf(edge.from.node, where.crossesContainer, containers) !==
        containerOf(edge.to.node, where.crossesContainer, containers)) &&
    endpointMatches(edge.from.node, where.from, context) &&
    endpointMatches(edge.to.node, where.to, context)
  );
};
