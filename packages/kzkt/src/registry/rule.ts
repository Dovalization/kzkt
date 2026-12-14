import { Edge } from "kzkt/design/design";
import { NodeStatus, SchemaFileBase } from "kzkt/primitives";
import { RequestClass } from "kzkt/simulation/workload";
import { z } from "zod";

import { Archetype } from "./component";

/**
 * A test against a number, wherever a rule needs one.
 *
 * A bare number means equality; the object form conjoins every key present, so
 * `{ gte: 0.8, lt: 1 }` is a band. Named to sit alongside `NodePredicate` and
 * `EdgePredicate` below — the predicates are built out of predicates — and to
 * pair with `NumericValue` above: that one marks a number, this one marks a
 * test against one.
 *
 * The empty object is rejected rather than treated as vacuously true. `{}` is a
 * conjunction over nothing, so it matches every number, and a rule that fires
 * on everything looks deliberate while carrying no information. Rejecting it
 * here means a contributor sees the mistake at build, naming the file and the
 * field, rather than shipping a rule that reads as coverage.
 */
const comparison = z.object({
  gt: z.number().optional(),
  gte: z.number().optional(),
  lt: z.number().optional(),
  lte: z.number().optional(),
  eq: z.number().optional(),
});

export const NumericPredicate = z.union([z.number(), comparison]).superRefine((predicate, ctx) => {
  if (typeof predicate === "number") return;
  if (Object.values(predicate).some((bound) => bound !== undefined)) return;

  ctx.addIssue({
    code: "custom",
    message:
      "states no comparison — an empty object matches every number, which is a rule that always fires",
  });
});
export type NumericPredicate = z.infer<typeof NumericPredicate>;

export const NodePredicate = z.object({
  node: z.object({
    archetype: z.union([Archetype, z.array(Archetype)]).optional(),
    component: z.union([z.string(), z.array(z.string())]).optional(),
    replicas: NumericPredicate.optional(),
    params: z.record(z.string(), z.union([NumericPredicate, z.string(), z.boolean()])).optional(),

    /**
     * Derived from the last solve — this is what lets rules reason about
     * simulated state rather than only about topology.
     *
     * These mirror `NodeState` exactly, and the totality is the point: a rule
     * that cannot name the number it means has to match a proxy instead, and a
     * proxy keeps firing after the fix. `hitRate` was the one that fell out of
     * step — it reached `NodeState` with the node figures and not this list, so
     * the only cache rule expressible was one about topology.
     *
     * `status` is the one that is not a number, and it earns its place on its
     * own: a service `queueing` at 27% utilisation is the case where every
     * measure looks comfortable and no work can proceed. No numeric threshold
     * expresses it, because the number in question is low.
     */
    utilisation: NumericPredicate.optional(),
    status: z.union([NodeStatus, z.array(NodeStatus)]).optional(),
    /**
     * How many times over an even key would out-serve this one. Absent unless
     * the component is sharded, so a rule on it skips the rest.
     *
     * A ratio rather than two bounds on utilisation, because "skew is most of
     * why this is over its ceiling" must keep firing when the store would be
     * over its ceiling with an even key too.
     */
    skewPenalty: NumericPredicate.optional(),
    /**
     * The resolved share of reads a cache answers. Absent unless the component
     * is a cache, so a rule naming it skips every other archetype for free.
     *
     * It reads as a description of the cache and matters as a description of
     * what is BEHIND it: `1 / (1 - hitRate)` is what the origin's read load
     * multiplies by if the cache stops answering. At the 0.85 default that is
     * near seven times. Resolved rather than the registry default, so a design
     * that turned it down is judged on the number the solver actually used.
     */
    hitRate: NumericPredicate.optional(),

    /** Matches if the node belongs to a group carrying this tag. */
    inGroup: z.object({ tag: z.string() }).optional(),

    /**
     * Whether anything sits behind this node — does it have an outgoing edge.
     *
     * The one predicate about graph SHAPE, and a boolean rather than a degree
     * on purpose. SCHEMA has the argument, including what would have
     * to be true before widening it.
     *
     * Reads the DESIGN rather than the solution, so a node the solver never
     * reached still answers with the edges it was drawn with.
     */
    hasDownstream: z.boolean().optional(),

    /**
     * Whether this node declares a policy to grow — `Node.autoscale` present.
     *
     * A DESIGN question, like `hasDownstream` beside it, so an unreached node
     * still answers with what it was drawn with. Not a number: `maxReplicas` is
     * a ceiling somebody's platform is configured for, and a rule asking
     * whether it is big enough would be guessing at a deployment it cannot see.
     * Whether there is a policy at all is a fact the document states.
     *
     * The gap it exists to close is that `absent` means FIXED, which is right —
     * a fleet nobody said would grow should not be modelled as growing — and is
     * also how a blank canvas produces a stateless tier that saturates before
     * anything behind it can. Measured: with a fixed app tier in front of it a
     * `sql-store` never passes 71% at any load; with the same tier
     * autoscaling it reaches 500%.
     */
    autoscales: z.boolean().optional(),

    /**
     * Whether some request type arrives at this node: it is the source of a type, or an edge
     * that a type reaches lands on it.
     *
     * The walk behind the clauses about types (`rules/reach.ts`), so the slider does not change
     * the answer. Beside `hasDownstream: false` it names a buffer that work reaches and nothing
     * leaves. A12.
     */
    receivesTraffic: z.boolean().optional(),

    /**
     * Whether a fleet with a policy to grow settled at its ceiling: `autoscale` present, and
     * the settled replicas at `maxReplicas`.
     *
     * Solved state, unlike `autoscales` beside it. The policy is a fact the document states,
     * and where the fleet settled is a fact the solve derives. A20.
     */
    atMaxReplicas: z.boolean().optional(),

    /**
     * Whether a full thread pool names the call that holds the most of its threads:
     * `waitedOnEdgeId` in the solved state, which the card's "Waits on" row reads too.
     *
     * False of a node whose own work fills a small pool, which calls nothing.
     */
    waitsOnCall: z.boolean().optional(),

    /**
     * The largest sum, over the request types that arrive here, of the shares that the
     * outgoing edges DECLARE for one type.
     *
     * Declared only, because an undeclared share is 1 and two children at 1 are the normal
     * case: each request calls both. Two declared shares of 80% are a split that adds up to
     * 160%. A20.
     */
    declaredOutboundShare: NumericPredicate.optional(),
  }),
});
export type NodePredicate = z.infer<typeof NodePredicate>;

/**
 * Six clauses ask about request types: `carries`, `carriesKind`, `fanout`, `hasRetry`,
 * `hasTimeout` and `timeoutHeadroomMs`. They read only the types that reach the edge, and one
 * type must meet all of them. `rules/reach.ts` has the walk, and `matchesType` in
 * `rules/predicates.ts` the reading.
 */
export const EdgePredicate = z.object({
  edge: z.object({
    mode: Edge.shape.mode.optional(),
    /** Matches if one of these request classes reaches the edge. */
    carries: z.union([z.string(), z.array(z.string())]).optional(),
    /**
     * Matches if a request class of this kind reaches the edge.
     *
     * The kind and not the name, because `RequestClass.id` is an open set a
     * scenario invents: a rule spelling `carries: "write"` matches a workload
     * that happened to call it that and misses `writes`, `mutations` and
     * `checkout`. `kind` is the closed pair, so a rule keyed on it asks about
     * the traffic rather than about someone's naming.
     */
    carriesKind: RequestClass.shape.kind.unwrap().optional(),
    /** Scalar here, per request class on the edge: the fan-out of a request class that reaches it. */
    fanout: NumericPredicate.optional(),
    /**
     * Whether this edge puts what it calls onto the CALLER's latency budget:
     * `sync`, or `async` that the caller declared it awaits.
     *
     * The consequence rather than the encoding, because that is what a rule is
     * ever about — and because the two spellings are one fact. `isAwaited`
     * in `solver/edge.ts` is the same predicate, and its docstring says why it
     * is a single function: `DesignIndex.awaitedEdges`, `findCriticalEdgeIds`
     * and `toEdgeState` all read it "so all three can never drift out of
     * agreement about which edges are on a caller's budget". A rule asking the
     * question separately would have been a fourth answer.
     *
     * `mode: sync` remains for a rule that means the DRAWING rather than the
     * consequence. Most mean this.
     */
    awaited: z.boolean().optional(),

    /** Whether a request class that reaches the edge declares one. A timeout of `0` is one. */
    hasRetry: z.boolean().optional(),
    hasTimeout: z.boolean().optional(),
    hasCircuitBreaker: z.boolean().optional(),
    /**
     * Whether the edge prices its hop: `networkMs` present. A hop priced at `0` is
     * priced, because the user said that it is free.
     */
    hasNetworkTime: z.boolean().optional(),
    /**
     * Matches if the edge's two endpoints are on opposite sides of a group
     * carrying this tag — one has it (through a group it belongs to), the
     * other does not, or they belong to different groups that both carry it.
     */
    crossesGroup: z.string().optional(),
    /**
     * Matches if the two endpoints share no owner. A node that names no `owners` takes those of
     * the nearest group around it that names some. An end with no owners shares none with an
     * end that has some, and two ends with none do not cross (ADR-048).
     */
    crossesOwnership: z.boolean().optional(),

    /**
     * Solver output — `EdgeState.amplification`, attempted over base. `1` is a
     * call tried once; `3` is a call that landed three times for every request
     * that asked for it.
     *
     * Here for the same reason `NodePredicate` gained `status` and the rest in
     * Phase 3: the rule language could see less than the user could. A retry
     * storm was a hardcoded threshold in `solver/solve.ts`'s findings and is now
     * a rule, where the number is reviewable rather than compiled in.
     */
    amplification: NumericPredicate.optional(),

    /**
     * Solver output — `EdgeState.timeoutRate`, the fraction of calls on this
     * edge that give up waiting. `0` is an edge with no timeout at all, since a
     * caller that waits forever never times out.
     *
     * Here because the rule language could see an edge's retries and not its
     * losses, which left the one claim a CLOCKLESS model can make about a
     * circuit breaker unwritable. `hasCircuitBreaker` has matched on the field's
     * presence since Phase 3 and there was nothing to pair it with.
     *
     * Attempt-weighted across request classes, so an edge whose writes time out and
     * whose reads do not reads somewhere in between — `byRequestClass` carries the
     * per request class figures for anything that needs to tell them apart.
     */
    timeoutRate: NumericPredicate.optional(),

    /**
     * The share of the retried calls on this edge that the stated rate limit of its target
     * refuses, over the request classes that the edge carries. Zero where the edge retries
     * nothing. Absent unless the target states a limit.
     *
     * On the edge rather than on the target, because a limit for each request class refuses
     * some classes and not others, and an edge that carries only the others is not refused.
     * A number rather than the status `limited`, because a fleet that is also full behind its
     * limit reads `saturated` or `shedding`, which outrank `limited`, and its limit still refuses.
     */
    refusedShare: NumericPredicate.optional(),

    /**
     * What the declared timeout leaves the far end after the wire is paid:
     * `timeoutMs − networkMs`, in milliseconds.
     *
     * A derived fact rather than a field, and the second one on this predicate
     * after `hasDownstream` — because the thing worth asking about is a
     * RELATION between two numbers the edge states separately, and neither
     * alone says it. A 50ms budget is fine or impossible depending entirely on
     * what the hop costs.
     *
     * Per request class that reaches the edge, because the tightest budget is the
     * one that fails.
     *
     * An edge with no timeout states no headroom and matches nothing here,
     * which is correct rather than convenient: a caller that waits forever has
     * infinite headroom, not none.
     */
    timeoutHeadroomMs: NumericPredicate.optional(),

    /**
     * The nodes at either end. This is what `path` was removed in favour of.
     *
     * Almost every useful edge rule is really about an endpoint — a call INTO
     * something saturated, a client talking straight TO a datastore — and a
     * general walker was a lot of machinery to express a shape that is always
     * exactly three steps long. Recursion is not a concern: `NodePredicate`
     * cannot reach back to an edge, so this bottoms out immediately and needs
     * no `z.lazy`.
     */
    from: NodePredicate.optional(),
    to: NodePredicate.optional(),
  }),
});
export type EdgePredicate = z.infer<typeof EdgePredicate>;

/**
 * A small declarative graph-pattern language. Deliberately weak: if a
 * check can't be expressed here it probably belongs in the solver as a
 * derived metric, not in a rule.
 *
 * A matcher evaluates to a SET of subjects, not to a boolean over one: `all`
 * intersects, `any` unions, `none` complements. That is what lets the natural
 * rule read naturally — an archetype clause and a replica clause under one
 * `all` — without a subject having to be a node and an edge at once. It is
 * also the trap: `all` of a node matcher and an edge matcher intersects to
 * empty on both kinds, so it parses, validates, and never fires. Neither the
 * type system nor a schema check can see that; the corpus test is the guard.
 *
 * Recursive through `all` / `any` / `none`, so the TypeScript type is written
 * by hand and the schema is annotated with it — inference cannot close a cycle
 * on its own. The same applies to `Command` below. These are the only two
 * hand-written types above the divider; keep them in step with the schema.
 *
 * A `path` arm was removed in favour of `EdgePredicate.from`/`to`; reinstating
 * it is one arm. Why, and when to re-ask, is ADR-014.
 */
export type Matcher =
  | { kind: "node"; where: NodePredicate }
  | { kind: "edge"; where: EdgePredicate }
  | { kind: "all"; of: Matcher[] }
  | { kind: "any"; of: Matcher[] }
  | { kind: "none"; of: Matcher };

export const Matcher: z.ZodType<Matcher> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("node"), where: NodePredicate }),
    z.object({ kind: z.literal("edge"), where: EdgePredicate }),
    // `.min(1)` for the same reason an empty `NumericPredicate` is rejected: an
    // empty `all` conjoins over nothing and matches everything, an empty `any`
    // disjoins over nothing and matches nothing, and both look deliberate.
    z.object({ kind: z.literal("all"), of: z.array(Matcher).min(1) }),
    z.object({ kind: z.literal("any"), of: z.array(Matcher).min(1) }),
    z.object({ kind: z.literal("none"), of: Matcher }),
  ]),
);

/**
 * Ordered, and the order is load-bearing: findings are ranked by it before
 * anything is shown, because a surface that is collapsed by default has to
 * decide what the one visible line says.
 *
 * Named rather than inlined on `Rule` so `Finding` and the ranking comparator
 * can both refer to it. Three levels against the board's six-level status ramp
 * is deliberate — severity is how much this matters, not how loaded a node is.
 */
export const Severity = z.enum(["info", "warn", "error"]);
export type Severity = z.infer<typeof Severity>;

/**
 * What clears this rule's own finding, expressed against the same `match` it
 * already declared rather than as a second, independent claim.
 *
 * `field` is a path spelled the way `EdgePredicate` already nests things —
 * bare (`"replicas"`, `"mode"`) when the fixable value lives on whatever
 * `match` matched directly; dotted (`"from.replicas"`) only when it lives on
 * one of an edge's two endpoint nodes instead, mirroring the identical
 * `edge.from.node...` nesting a rule like that already wrote in its own
 * `match`. One concept, not two: there is no separate field naming "which
 * kind of thing this is," because the ordinary case needs nothing beyond a
 * field name and the exception is a longer string in the same slot.
 *
 * Omitting `valueFrom` means the clearing value is computable from `match`
 * itself — a `NumericPredicate`'s boundary, or the other value of a
 * two-valued enum — so most fixes carry no authored number at all. Phase 12
 * has the full reasoning and the tier split it produced.
 */
export const Fix = z.object({
  field: z.string(),
  /**
   * Present only when `field` names something absent rather than out of
   * range — a boolean presence check like `hasTimeout` has no boundary to
   * derive a replacement from. `callerWait` solves the design at a higher
   * traffic factor and reads how long the caller waits on the edge there. A
   * timeout that is a margin above that wait stops a wait with no end, and does
   * not fail calls that the design serves up to that traffic (ADR-049).
   *
   * The other three kinds all clear a conjunct that IS solved state, by
   * inverting the closed-form arithmetic behind it rather than by
   * guessing — Phase 13 has the derivations.
   * `replicasForUtilisation` and `replicasForTimeoutRate` still need no
   * `solve()` beyond the one already sitting in `context.solution`;
   * `scaleOutSearch` searches with `solve()`, because what it inverts —
   * retry amplification — is a fixed-point output with no algebraic shortcut
   * through it. `callerWait` calls `solve()` once, at its traffic factor.
   */
  valueFrom: z
    .discriminatedUnion("kind", [
      z.object({
        kind: z.literal("callerWait"),
        /** The traffic factor the design is solved at to read the wait. */
        trafficFactor: z.number().positive(),
        percentile: z.enum(["p50", "p99"]),
        /** Multiplier over the caller wait. A judgement call — argue with it
         *  in the rule file that sets it, the same way
         *  `datastore.hot-shard`'s 1.5 skew threshold argues for itself. */
        marginFactor: z.number(),
      }),
      /**
       * Inverts `skewPenalty`/`utilisation`'s closed-form capacity formula
       * for the minimum `replicas` (and `shards`, past the leader
       * bound) that clears a node-kind rule's own stated boundary. No
       * authored number: the boundary comes from `match` itself, and the
       * offered load comes from the solve already in hand.
       */
      z.object({ kind: z.literal("replicasForUtilisation") }),
      /**
       * Inverts `getEdgeTimeoutRate`'s exceedance formula, through the same
       * capacity arithmetic, for the minimum `replicas` on an edge's `to`
       * node that clears the edge's own stated `timeoutRate` boundary.
       */
      z.object({ kind: z.literal("replicasForTimeoutRate") }),
      /**
       * The one kind that calls `solve()` more than once: bisects
       * `replicas` (and `shards`, past the leader bound) on an edge's
       * `to` node until the edge's own `amplification` clears its stated
       * boundary — a genuine fixed-point output with no closed form to
       * invert.
       */
      z.object({ kind: z.literal("scaleOutSearch") }),
    ])
    .optional(),
});
export type Fix = z.infer<typeof Fix>;

export const Rule = SchemaFileBase.extend({
  schema: z.literal("kzkt/rule@1"),
  /** `solve.` marks a finding of the solver, so a rule that wore it would be listed as one. */
  id: z.string().refine((id) => !id.startsWith("solve."), {
    message: "a rule id may not start with `solve.`, which marks the solver's own findings",
  }),
  severity: Severity,
  title: z.string(),
  /**
   * Shown when the user asks why. Should teach, not scold. A line break starts a new paragraph,
   * which in a folded YAML block is a blank line, and the issues panel shows each one on its own.
   */
  explain: z.string(),
  message: z.string(),
  match: Matcher,
  /** Suppress when another rule already fired — avoids nagging pile-ups. */
  supersededBy: z.array(z.string()).optional(),
  /**
   * The kzkt version that added this rule. `kzkt check` reports a rule in the version that
   * adds it and does not block on it, so a team sees a new rule for one release before it can
   * fail their build. The next version blocks on it with no edit.
   */
  introducedIn: z.string().optional(),
  /** Absent means this finding has no fix a contributor could author yet —
   *  see Phase 12 for which rules do and why the rest don't. */
  fix: Fix.optional(),
});
export type Rule = z.infer<typeof Rule>;
