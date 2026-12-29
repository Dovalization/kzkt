import { Edge } from "kzkt/design/design";
import { LoadStatus, SchemaFileBase } from "kzkt/primitives";
import { RequestClass } from "kzkt/simulation/workload";
import { z } from "zod";

import { Archetype } from "./component";

/**
 * A test against a number, wherever a rule needs one.
 *
 * A bare number means equality; the object form conjoins every key present, so
 * `{ gte: 0.8, lt: 1 }` is a band.
 */
const comparison = z.strictObject({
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

export const NodePredicate = z.strictObject({
  node: z.strictObject({
    archetype: z.union([Archetype, z.array(Archetype)]).optional(),
    component: z.union([z.string(), z.array(z.string())]).optional(),
    replicas: NumericPredicate.optional(),
    params: z.record(z.string(), z.union([NumericPredicate, z.string(), z.boolean()])).optional(),

    /**
     * Derived from the last solve — this is what lets rules reason about
     * simulated state rather than only about topology.
     */
    utilisation: NumericPredicate.optional(),
    status: z.union([LoadStatus, z.array(LoadStatus)]).optional(),
    /**
     * Whether the node refuses at least `FAILING_ERROR_SHARE` of what it is offered, the share at
     * which a node is failing. It reads the offered and the served rate and not the status, because
     * a full thread pool can refuse nothing. A smaller share is a burst that a short queue drops,
     * from a node that keeps up. A node's own error rate is not a refusal.
     */
    refusesCalls: z.boolean().optional(),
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
    /**
     * The share of calls that this node fails by itself, at any load: the setting, not what it
     * refuses. Every component has one; no default is 1% or more.
     */
    ownErrorRate: NumericPredicate.optional(),

    /**
     * False where no size of a store takes its writes: each replica takes every write, the writes
     * alone pass the limit of a replica, and the component has no shards to add. Absent for what is
     * not a store.
     */
    sizeCanTakeWrites: z.boolean().optional(),

    /**
     * Whether the node refuses nothing now and would refuse with one of the caches empty. It costs
     * one more solve of the design for each cache.
     */
    refusesWithoutCaches: z.boolean().optional(),

    /** Matches if the node belongs to a group carrying this tag. */
    inGroup: z.strictObject({ tag: z.string() }).optional(),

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
     * still answers with what it was drawn with.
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
     * Whether a retry storm alone holds it full: it keeps up in the calm state, and the retries of
     * a call into it fill it. A rule about its capacity says `false`, so that the issue stands at
     * the storm. Where the node is full in the calm state too, its capacity is a cause of its own.
     */
    heldByStorm: z.boolean().optional(),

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
export const EdgePredicate = z.strictObject({
  edge: z.strictObject({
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
     * `mode: sync` remains for a rule that means the DRAWING rather than the
     * consequence. Most mean this.
     */
    awaited: z.boolean().optional(),

    /** Whether a request class that reaches the edge declares one. A timeout of `0` is one. */
    hasRetry: z.boolean().optional(),
    hasTimeout: z.boolean().optional(),
    hasCircuitBreaker: z.boolean().optional(),
    /** The share of the time that the edge declares its breaker open. Absent where it declares none. */
    breakerOpenShare: NumericPredicate.optional(),
    /**
     * Whether the share of the calls that time out reaches the `errorRateThreshold` of the edge's
     * breaker, or `DEFAULT_BREAKER_THRESHOLD_SHARE` where it states none. Never on an edge with no breaker.
     */
    breakerThresholdReached: z.boolean().optional(),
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
     * Whether another edge makes the same call: the same two nodes in the same direction, the
     * same kind of call, the same request classes, and the same settings. `rules/same-call.ts`.
     */
    repeatsCall: z.boolean().optional(),

    /**
     * Solver output — `EdgeState.amplification`, attempted over base. `1` is a
     * call tried once; `3` is a call that landed three times for every request
     * that asked for it.
     */
    amplification: NumericPredicate.optional(),

    /**
     * Solver output — `EdgeState.timeoutRate`, the fraction of calls on this
     * edge that give up waiting. `0` is an edge with no timeout at all, since a
     * caller that waits forever never times out.
     *
     * Attempt-weighted across request classes, so an edge whose writes time out and
     * whose reads do not reads somewhere in between — `byRequestClass` carries the
     * per request class figures for anything that needs to tell them apart.
     */
    timeoutRate: NumericPredicate.optional(),

    /**
     * Solver output — the state that the retries of this call can hold: `storm` where ordinary
     * variation starts it and the figures are the storm, `burst` where it takes a burst and the
     * figures are calm. `solveWithRetryStorm` names one call. Where it names none, as when the
     * calls retry with no timeout, each retried call matches.
     */
    retryStorm: z.enum(["storm", "burst"]).optional(),

    /**
     * The share of the retried calls on this edge that the stated rate limit of its target
     * refuses, over the request classes that the edge carries. Zero where the edge retries
     * nothing. Absent unless the target states a limit.
     */
    refusedShare: NumericPredicate.optional(),

    /**
     * The share of the caller's requests that fail because one request makes many calls here, and
     * one failure fails it: `1 - (1 - p) ^ fanout`. Only where each call fails rarely (`p` under
     * 1%), so that a target which fails by itself is not read as this. It counts `fanout`, never
     * the tries of a retry. Absent with a fanout of 1.
     */
    manyCallsFailureShare: NumericPredicate.optional(),

    /**
     * What the declared timeout leaves the far end after the wire is paid:
     * `timeoutMs − networkMs`, in milliseconds.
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
 * on its own. Keep the two in step.
 */
export type Matcher =
  | { kind: "node"; where: NodePredicate }
  | { kind: "edge"; where: EdgePredicate }
  | { kind: "all"; of: Matcher[] }
  | { kind: "any"; of: Matcher[] }
  | { kind: "none"; of: Matcher };

export const Matcher: z.ZodType<Matcher> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("node"), where: NodePredicate }),
    z.strictObject({ kind: z.literal("edge"), where: EdgePredicate }),
    // `.min(1)` for the same reason an empty `NumericPredicate` is rejected: an
    // empty `all` conjoins over nothing and matches everything, an empty `any`
    // disjoins over nothing and matches nothing, and both look deliberate.
    z.strictObject({ kind: z.literal("all"), of: z.array(Matcher).min(1) }),
    z.strictObject({ kind: z.literal("any"), of: z.array(Matcher).min(1) }),
    z.strictObject({ kind: z.literal("none"), of: Matcher }),
  ]),
);

/**
 * Ordered, and the order is load-bearing: issues are ranked by it before
 * anything is shown, because a surface that is collapsed by default has to
 * decide what the one visible line says.
 *
 * Named rather than inlined on `Rule` so `Issue` and the ranking comparator
 * can both refer to it. Three levels against the board's six-level status ramp
 * is deliberate — severity is how much this matters, not how loaded a node is.
 */
export const Severity = z.enum(["info", "warn", "error"]);
export type Severity = z.infer<typeof Severity>;

/**
 * A change that the engine works out, the board previews and the user applies. It is expressed
 * against the same `match` the rule already declared rather than as a second, independent claim.
 */
export const ChangeFix = z.strictObject({
  kind: z.literal("change"),
  field: z.string(),
  valueFrom: z
    .discriminatedUnion("kind", [
      z.strictObject({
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
       * The capacity kinds size a node by solving the design at each candidate size, from the
       * replicas it has now (and `shards`, where replicas alone cannot), until what `match`
       * states is gone. None has an authored number. They differ in what they read: a node's own
       * `utilisation`, the `timeoutRate` or the `amplification` of an edge, or whether the target
       * of an edge still refuses requests, for its rate or for its threads. One reads the design with
       * one cache empty at a time. The last one reads only whether the call can still start a
       * retry storm.
       */
      z.strictObject({ kind: z.literal("replicasForUtilisation") }),
      z.strictObject({ kind: z.literal("replicasForTimeoutRate") }),
      z.strictObject({ kind: z.literal("replicasThatRefuseNothing") }),
      z.strictObject({ kind: z.literal("replicasThatRefuseNothingWithoutCaches") }),
      z.strictObject({ kind: z.literal("scaleOutSearch") }),
      z.strictObject({ kind: z.literal("replicasThatEndTheStorm") }),
    ])
    .optional(),
  /**
   * The fix offers a retry budget on the calls first, and changes `field` only where no budget
   * holds: with no retry storm now, and few failed requests with more traffic.
   */
  retryBudgetFirst: z.boolean().optional(),
});
export type ChangeFix = z.infer<typeof ChangeFix>;

/**
 * A figure that only the user knows. The board takes them to the field and changes nothing. A
 * closed list, because each entry needs a field that the inspector shows.
 */
export const AskFix = z.strictObject({
  kind: z.literal("ask"),
  field: z.enum(["networkMs", "timeoutMs", "maxReplicas", "retryBudget"]),
});
export type AskFix = z.infer<typeof AskFix>;

/** How the board helps with an issue: it can change the design, or it can ask the user. */
export const Fix = z.discriminatedUnion("kind", [ChangeFix, AskFix]);
export type Fix = z.infer<typeof Fix>;

/** A version of kzkt, as a rule file names it. */
const KzktVersion = z.string().regex(/^\d+\.\d+\.\d+$/, {
  message: "a kzkt version has three numbers, as in `0.5.0`",
});

export const Rule = SchemaFileBase.extend({
  schema: z.literal("kzkt/rule@1"),
  /** `solve.` marks an issue of the solver, so a rule that wore it would be listed as one. */
  id: z.string().refine((id) => !id.startsWith("solve."), {
    message: "a rule id may not start with `solve.`, which marks the solver's own issues",
  }),
  severity: Severity,
  /**
   * A warning whose subject is why nodes fail: it lists them, as an error does. An error always
   * does.
   */
  explainsFailures: z.boolean().optional(),
  title: z.string(),
  /** The one line about this design. */
  message: z.string(),
  /**
   * What follows `message` where the figures are those of a retry storm. It gives the share of the
   * requests that fail in the storm as `{inStorm}`, and the share before it as `{beforeStorm}`.
   */
  messageInStorm: z
    .string()
    .refine((text) => text.includes("{inStorm}") && text.includes("{beforeStorm}"), {
      message: "has to give both shares, as `{inStorm}` and `{beforeStorm}`",
    })
    .optional(),
  /** What the issue means for the system, in one or two sentences. It does not repeat `message`. */
  meaning: z.string(),
  /** What a person can do about it, in one to three sentences, with what each way costs. */
  howToFix: z.string(),
  match: Matcher,
  /**
   * Not reported on a node or an edge that a rule of this list is about, which says more. An issue
   * of the solver in this list hides the rule in the whole design.
   */
  supersededBy: z.array(z.string()).optional(),
  /**
   * The kzkt version that added this rule. `kzkt check` reports a rule in the version that
   * adds it and does not block on it, so a team sees a new rule for one release before it can
   * fail their build. The next version blocks on it with no edit.
   *
   * In that version the rule takes the place of no rule that yields to it (`supersededBy`), so
   * `kzkt check` reports both and the older issue counts as it did. The board has no version: it
   * shows the new rule alone.
   */
  introducedIn: KzktVersion.optional(),
  /**
   * The kzkt version that raised `severity`, and the level before it. In that version an issue
   * counts against `failOn` at the level before, and it is printed at `severity`.
   */
  raisedIn: z.strictObject({ version: KzktVersion, from: Severity }).optional(),
  /**
   * The kzkt version in which `match` began to find more, and the matcher before it. In that
   * version `kzkt check` reports a place that `before` does not find, and does not block on it.
   * At such a place the rule takes the place of no other rule, as a new rule does.
   */
  stricterIn: z.strictObject({ version: KzktVersion, before: Matcher }).optional(),
  /**
   * Why a change of `match` since the last release finds no more than before. It has no effect
   * on a check. `scripts/upgrade-promise.ts` reads it, because a machine cannot compare what two
   * matchers find.
   */
  notStricter: z.string().min(1).optional(),
  fix: Fix.optional(),
})
  .strict()
  .superRefine(({ severity, raisedIn }, ctx) => {
    if (raisedIn === undefined) return;
    if (Severity.options.indexOf(raisedIn.from) < Severity.options.indexOf(severity)) return;
    ctx.addIssue({
      code: "custom",
      path: ["raisedIn", "from"],
      message: `is \`${raisedIn.from}\`, which is not below the rule's \`${severity}\`. \`from\` is the level before the raise`,
    });
  })
  .superRefine(({ fix, match }, ctx) => {
    if (fix?.kind !== "ask" || fix.field !== "networkMs") return;

    const isFieldMissing = match.kind === "edge" && match.where.edge.hasNetworkTime === false;
    if (isFieldMissing) return;
    ctx.addIssue({
      code: "custom",
      path: ["fix"],
      message:
        "asks for `networkMs`, so `match` must be about an edge with `hasNetworkTime: false`. Else the board leads to a figure that is there already",
    });
  });
export type Rule = z.infer<typeof Rule>;

/** A rule whose fix the engine can work out. */
export type ChangeRule = Rule & { fix: ChangeFix };

export const hasChangeFix = (rule: Rule): rule is ChangeRule => rule.fix?.kind === "change";
