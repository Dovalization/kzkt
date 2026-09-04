import { declaredValues } from "../solver/by-segment";
import { isWaitEligible } from "../solver/edge";

import type { RuleContext } from "./context";
import type { Edge, Group, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition, Param } from "kzkt/registry/component";
import type { EdgePredicate, NodePredicate, NumericPredicate } from "kzkt/registry/rule";
import type { TrafficSegmentKind } from "kzkt/simulation/workload";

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
 * `undefined` never matches anything. That matters most for `utilisation`,
 * which is absent for a node the solver did not reach — and "no number" should
 * read as "this rule has nothing to say", not as zero. A rule firing on nodes
 * that were never solved would be the worst kind of true finding.
 *
 * Note the one sharp edge, which the schema cannot prevent: a bare number and
 * `eq` are float equality. `replicas: { eq: 1 }` is exact and fine; a
 * `utilisation: 0.8` written as a bare number is a rule that will essentially
 * never fire. Bounds are the right tool for anything derived.
 */
export const matchesPredicate = (
  value: number | undefined,
  predicate: NumericPredicate,
): boolean => {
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

/**
 * A clause the predicate did not state is satisfied.
 *
 * Every field on `NodePredicate` and `EdgePredicate` is optional, and absence
 * means "this rule has no opinion" rather than "this rule requires nothing".
 * Spelled out, each clause reads `where.x === undefined || check(where.x, …)` —
 * twenty-two times across the two matchers, with the field named twice and the
 * narrowing done by hand. This says the same thing once, and the callback only
 * runs on a value that is there.
 */
const ifStated = <T>(clause: T | undefined, holds: (stated: T) => boolean): boolean =>
  clause === undefined || holds(clause);

/** `T | T[]` in the schema, so every reader would otherwise branch on it. */
const matchesAny = <T>(actual: T | undefined, expected: T | T[]): boolean =>
  actual !== undefined &&
  (Array.isArray(expected) ? expected.includes(actual) : expected === actual);

/**
 * What this param is actually worth on this node, registry default included.
 *
 * Design params are sparse (invariant 3) — absence means the default is in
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
  component: ComponentDefinition | undefined,
  key: string,
): number | string | boolean | undefined => {
  const spec: Param | undefined = component?.params.find((each) => each.key === key);
  if (spec === undefined || spec.kind === "text") return undefined;

  return node.params?.[key] ?? spec.default;
};

const matchesParams = (
  node: NodeInstance,
  component: ComponentDefinition | undefined,
  expected: NonNullable<NodePredicate["node"]["params"]>,
): boolean =>
  Object.entries(expected).every(([key, want]) => {
    const actual = resolvedParam(node, component, key);

    if (typeof want === "string" || typeof want === "boolean") return actual === want;
    return typeof actual === "number" && matchesPredicate(actual, want);
  });

/**
 * Direct membership only — a node inside a group nested in a trust zone is
 * not treated as being in the trust zone.
 *
 * Settled at the Phase 6 gate, once group authoring actually existed to
 * decide it against: `docs/MILESTONE-6.md`'s decision table keeps this
 * direct-membership-only on purpose, even though authoring can now set
 * `parent` and nest one group inside another. A transitive walk stays
 * unwritten until a rule actually needs to ask that question, rather than
 * being untested machinery answering one nobody has asked yet.
 */
const toGroup = (nodeId: string, tag: string, groups: Group[]): string | undefined =>
  groups.find((group) => group.tags.includes(tag) && group.children.includes(nodeId))?.id;

export const matchesNode = (
  node: NodeInstance,
  predicate: NodePredicate,
  context: RuleContext,
): boolean => {
  const where = predicate.node;
  const component = context.components.get(node.component);
  // Absent for a node the solver did not reach. Every clause below reads
  // through `matchesPredicate`, which never matches `undefined`, so an unsolved node
  // silently fails a solved-state clause rather than matching it at zero.
  const state = context.solution.nodes[node.id];

  return (
    ifStated(where.archetype, (want) => matchesAny(component?.archetype, want)) &&
    ifStated(where.component, (want) => matchesAny(node.component, want)) &&
    ifStated(where.replicas, (want) => matchesPredicate(node.replicas, want)) &&
    ifStated(where.utilisation, (want) => matchesPredicate(state?.utilisation, want)) &&
    ifStated(where.status, (want) => matchesAny(state?.status, want)) &&
    ifStated(where.queueDepth, (want) => matchesPredicate(state?.queueDepth, want)) &&
    ifStated(where.latencyMs, (want) => matchesPredicate(state?.latencyMs, want)) &&
    ifStated(where.errorRate, (want) => matchesPredicate(state?.errorRate, want)) &&
    ifStated(where.evenlyDistributedUtilisation, (want) =>
      matchesPredicate(state?.evenlyDistributedUtilisation, want),
    ) &&
    ifStated(where.skewPenalty, (want) => matchesPredicate(state?.skewPenalty, want)) &&
    ifStated(where.hitRate, (want) => matchesPredicate(state?.hitRate, want)) &&
    ifStated(where.params, (want) => matchesParams(node, component, want)) &&
    ifStated(
      where.inGroup,
      (want) => toGroup(node.id, want.tag, context.design.groups ?? []) !== undefined,
    ) &&
    // Topology rather than solved state, so an unreached node still answers
    // with the edges it was drawn with — see `NodePredicate.hasDownstream`.
    ifStated(where.hasDownstream, (want) => context.nodesWithDownstream.has(node.id) === want) &&
    // The document's own answer, for the same reason: a policy to grow is
    // something a design states, not something a solve derives.
    ifStated(where.autoscales, (want) => (node.autoscale !== undefined) === want)
  );
};

/**
 * An absent `carries` means the edge carries every segment — the solver's own
 * reading, at `node.ts`'s `!edge.carries || edge.carries.includes(segmentId)`.
 * So a predicate naming a segment matches an edge that does not restrict
 * itself, because such an edge does carry it.
 */
const carriesAny = (edge: Edge, expected: string | string[]): boolean => {
  if (edge.carries === undefined) return true;

  const wanted = Array.isArray(expected) ? expected : [expected];
  return wanted.some((segmentId) => edge.carries?.includes(segmentId) ?? false);
};

/**
 * Whether any segment of this kind travels this edge.
 *
 * Absence of `carries` reads as "every declared segment" here too, so an edge
 * that restricts itself to nothing carries a write exactly when the workload
 * declares one. A workload with no write segment makes this false
 * everywhere, which is the honest answer and not a rule quietly matching
 * nothing: there genuinely are no writes to put on the wrong path.
 *
 * A workload declaring one at a rate of ZERO reads the same way, because
 * `RuleContext.segmentKinds` is built from `toActiveSegmentKinds` and a parked
 * traffic class never reaches this map.
 */
const carriesKind = (
  edge: Edge,
  kind: TrafficSegmentKind,
  segmentKinds: ReadonlyMap<string, TrafficSegmentKind>,
): boolean =>
  [...segmentKinds].some(
    ([segmentId, segmentKind]) =>
      segmentKind === kind && (edge.carries === undefined || edge.carries.includes(segmentId)),
  );

/** Endpoint lookup that tolerates a dangling reference rather than throwing. */
const matchesEndpoint = (
  nodeId: string,
  predicate: NodePredicate | undefined,
  context: RuleContext,
): boolean => {
  if (predicate === undefined) return true;

  const node = context.nodesById.get(nodeId);
  return node !== undefined && matchesNode(node, predicate, context);
};

/**
 * Presence of a `bySegment` field, as the answer to `hasRetry` / `hasTimeout`.
 *
 * "Declared for any segment", not "declared uniformly" — and emptiness rather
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
  const groups = context.design.groups ?? [];
  // Absent for an edge the solver did not reach. `matchesPredicate` never matches
  // `undefined`, so such an edge fails an amplification clause rather than
  // matching it at zero — the same reading `matchesNode` gives solved state.
  const state = context.solution.edges[edge.id];

  return (
    ifStated(where.mode, (want) => edge.mode === want) &&
    ifStated(where.carries, (want) => carriesAny(edge, want)) &&
    ifStated(where.carriesKind, (want) => carriesKind(edge, want, context.segmentKinds)) &&
    // Any declared segment satisfying it is a match. There is one segment
    // today, so the distinction is invisible until there is not — but "some
    // segment fans out past one" is the question, and asking it per named
    // segment would need a segment list the predicate does not carry.
    ifStated(where.fanout, (want) =>
      declaredValues<number>(edge.fanout).some((value) => matchesPredicate(value, want)),
    ) &&
    // The solver's own predicate, not a second reading of the same two fields.
    ifStated(where.onCallerBudget, (want) => isWaitEligible(edge) === want) &&
    ifStated(where.hasRetry, (want) => declares(edge.retry) === want) &&
    ifStated(where.hasTimeout, (want) => declares(edge.timeoutMs) === want) &&
    ifStated(where.hasCircuitBreaker, (want) => (edge.circuitBreaker !== undefined) === want) &&
    ifStated(where.amplification, (want) => matchesPredicate(state?.amplification, want)) &&
    ifStated(where.timeoutRate, (want) => matchesPredicate(state?.timeoutRate, want)) &&
    // Read off the DOCUMENT rather than the solve, so it fires on a design
    // nobody has run — the arithmetic is `timeoutMs − networkMs` and needs no
    // fixed point to be true.
    ifStated(where.timeoutHeadroomMs, (want) =>
      declaredValues<number>(edge.timeoutMs).some((timeoutMs) =>
        matchesPredicate(timeoutMs - (edge.networkMs ?? 0), want),
      ),
    ) &&
    ifStated(
      where.crossesGroup,
      (tag) => toGroup(edge.from.node, tag, groups) !== toGroup(edge.to.node, tag, groups),
    ) &&
    matchesEndpoint(edge.from.node, where.from, context) &&
    matchesEndpoint(edge.to.node, where.to, context)
  );
};
