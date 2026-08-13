import { z } from "zod";

import { bySegment, NumericValue, SchemaFileBase } from "@/shared/lib/primitives";

export const LayoutHint = z.looseObject({
  x: z.number(),
  y: z.number(),
  /**
   * Which layer the node paints in. Higher is in front; absent is zero, so a
   * board nobody has restacked is entirely on layer zero and paints in document
   * order.
   *
   * **Layout, not semantics** — invariant 5 bans z-order from the semantic model
   * and this is the sidecar it points at, alongside `x` and `y`. Delete `layout`
   * and every node falls back to layer zero, which is a valid, simulable design;
   * `canonicalDesignForm` excludes it, so restacking costs no solve-cache miss
   * and reports nothing in the diff, exactly like a drag.
   *
   * It is the ONLY channel that can express "in front". Under a square-on camera
   * every ground point shares one depth, so overlap resolves by paint order and
   * nothing spatial can carry the answer — see `CLAUDE.md`, "Square-on camera".
   * `placedNodes` is where this becomes an order, so the painter and the picker
   * read it from one place.
   */
  layer: z.number().optional(),
  /** Renderer-specific extras (grid cell, sprite variant, collapsed state). */
});
export type LayoutHint = z.infer<typeof LayoutHint>;

/**
 * Sparse sidecar, and deliberately NOT implemented yet.
 *
 * `default` and `stated` are already encoded by absence/presence in `params`, so
 * the only states needing storage are the ones that arrive from outside — and
 * import is post-v1. Adding this later is purely additive.
 *
 * Resolution order: absent from params → default. In params, not here →
 * stated. Here → whatever this says.
 */
const Provenance = z.record(
  z.string(),
  z.object({
    /** `derived` = back-computed by the tool (e.g. rpsPerReplica from an
     *  observed p99). Calling that `measured` would be a lie. */
    source: z.enum(["measured", "derived"]),
    /** A number imported three months ago is not one from this morning.
     *  Lets the UI grey out stale values instead of overstating them.
     *  When the import ran, not when the value was observed — both importers
     *  stamp `now()`, so a `measured` number dates from its import rather than
     *  from the trace it came out of. */
    createdAt: z.string().optional(),
  }),
);

export const NodeInstance = z.object({
  id: z.string(),
  /** ComponentDef.id */
  component: z.string(),
  label: z.string().optional(),
  replicas: z.number(),

  /**
   * SPARSE — only what the user actually touched. Absent keys resolve to the
   * ComponentDef default at solve time, they are not written in.
   *
   * Three things fall out of this:
   *  - defaults improve retroactively; dense designs freeze whatever the
   *    default was the day they were drawn
   *  - DesignDiff stays readable, instead of noisy with untouched values
   *  - `default` vs `stated` provenance is free, as absence vs presence
   *
   * Cost: a design is not self-contained — it needs the registry to be
   * interpretable, which is why SolveInput pins `registryVersion`. A
   * self-contained design is an export format, not the storage format.
   */
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),

  provenance: Provenance.optional(),

  /**
   * Ownership. Not used by the solver — but a graph that knows which team
   * owns which service can answer questions no other tool can:
   * bus factor, unowned services, boundaries that cut across teams.
   * Cheap to carry now, expensive to retrofit.
   */
  owners: z.array(z.string()).optional(),
});
export type NodeInstance = z.infer<typeof NodeInstance>;

export const RetryPolicy = z.object({
  attempts: z.number(),
  backoff: z.enum(["none", "fixed", "exponential"]).optional(),
  jitter: z.boolean().optional(),
  /** Retry budget as a fraction of base load — the actual fix for storms. */
  budget: z.number().optional(),
});
export type RetryPolicy = z.infer<typeof RetryPolicy>;

export const Edge = z.object({
  id: z.string(),
  from: z.object({ node: z.string(), port: z.string().optional() }),
  to: z.object({ node: z.string(), port: z.string().optional() }),

  /** async edges don't contribute to the caller's latency budget, unless `awaited`. */
  mode: z.enum(["sync", "async"]),

  /**
   * An async edge the caller genuinely waits on — request/reply over a queue, not
   * fire-and-forget. Meaningful only alongside `mode: "async"`; a no-op on `sync`
   * rather than rejected, the same looseness `carries` already extends to a
   * segment id nothing declares.
   *
   * Widens which edges the latency and failure walk treats as a child, exactly as
   * if this one were `sync` — everything downstream of it is on the caller's
   * budget from here, the same way a synchronous callee's chain already is. Load
   * is unaffected either way: nothing here ever branched on `mode` for load, only
   * for the walk.
   *
   * Explicit per edge, deliberately not propagated through a chain: a round trip
   * through a queue and its consumer needs both edges marked. Answering "is this
   * edge on my caller's budget" by looking at the edge alone is worth more than
   * saving a second flag.
   */
  awaited: z.boolean().optional(),

  /**
   * Which traffic segments traverse this edge. Omit for all of them.
   * Segment ids are declared in WorkloadSpec.segments — an open set, not an enum.
   */
  carries: z.array(z.string()).optional(),

  /**
   * Downstream calls per inbound request. 1 = pass-through, 150 = fan-out.
   * Per-segment because this is exactly where segments diverge: a timeline write
   * fans out to every follower; the read of the same data does not.
   */
  fanout: bySegment(NumericValue),

  /**
   * Fraction of the caller's traffic on this path, when a node branches.
   *
   * Read by the solver — `graph.ts` folds it into an edge's reach — and absent
   * means 1 rather than an even split, so an undeclared branch sends the FULL
   * rate down every path. Nothing checks that a node's outbound shares sum to 1,
   * deliberately: invariant 6 keeps every design simulable, so a branch summing to
   * 1.4 solves and is a candidate for a rule rather than a rejection.
   */
  share: bySegment(NumericValue).optional(),

  // ── The failure model. This is the depth. ──
  timeoutMs: bySegment(NumericValue).optional(),
  /** Per-segment because reads are safe to retry and writes usually aren't. */
  retry: bySegment(RetryPolicy).optional(),
  /**
   * Lives on the caller side, as it does in reality.
   *
   * `errorThreshold`, `openMs` and `halfOpenProbes` are NOT read by the solver —
   * `openMs` is why there is no `EdgeState.breakerOpen`: a duration makes "is it
   * open" a question about a moment, and a closed-form steady state with no
   * clock (invariant 1) can only answer permanently. What a clockless model CAN
   * say is a claim about the design — "this edge fails often enough that its
   * breaker would be tripping" (`breaker.would-be-tripping`, reading
   * `EdgePredicate.hasCircuitBreaker` and `timeoutRate`).
   *
   * `openFraction` is the one field of the four the solver DOES read — see
   * below. `simulation/output.ts` has the long version of why the boolean
   * stayed deleted even once a fraction became assertable.
   */
  circuitBreaker: z
    .object({
      errorThreshold: z.number(),
      openMs: z.number(),
      halfOpenProbes: z.number().optional(),
      /**
       * How much of the time you assert this breaker is open — asserted, not
       * derived, the same bargain `keySkew` and `hitRate` already strike: the
       * model cannot know it without a clock, so the user states it and the
       * arithmetic downstream is honest from there.
       *
       * That share of calls fails fast rather than reaching the callee: the
       * caller's latency falls, its error rate rises, and the callee is
       * offered that much less load. Absent behaves exactly like `0` —
       * an edge that declares no fraction solves exactly as it always has.
       */
      openFraction: z.number().min(0).max(1).optional(),
    })
    .optional(),
  /**
   * Caller degrades instead of failing when the callee is down.
   *
   * Read by NOTHING today — not the solver, not a rule, not a panel — and that
   * is scheduling rather than an oversight: `ROADMAP.md` puts fallbacks in Phase
   * 5 with circuit breakers and cost. Said here because the field cannot say it
   * itself, and finding out otherwise means grepping three documents.
   *
   * Worth keeping straight from the deleted `EdgeState.breakerOpen`, which the
   * schema notes above are careful about: that field could never be honest,
   * because it asked a question about a moment. This one has no such problem.
   * "When the callee is down the caller serves stale data instead of failing" is
   * a steady-state claim needing no clock — so this is deferred work, not
   * impossible work, and deleting it would throw away a legitimate field.
   *
   * Wiring it attenuates the residual an edge hands its caller in `resolve.ts`,
   * turning some inherited failure into a degraded success. That moves settled
   * numbers, which is the other reason it waits for its phase.
   */
  fallback: z.enum(["none", "stale_cache", "default_value", "shed"]).optional(),

  label: z.string().optional(),

  /** Same sparse convention as NodeInstance — edge timeouts and retries are
   *  just as defaulted as node params. Deferred alongside it. */
  provenance: Provenance.optional(),
});
export type Edge = z.infer<typeof Edge>;

/**
 * A sparse edge update. Derived from the schema rather than written as
 * `Partial<Edge>`, because under `exactOptionalPropertyTypes` those are
 * different types — `Partial` forbids an explicit `undefined` where Zod
 * permits it, and the two then refuse to line up.
 */
export const EdgePatch = Edge.partial();
export type EdgePatch = z.infer<typeof EdgePatch>;

/**
 * Suggested, not exhaustive — offered by the UI as starter chips, never
 * enforced by the schema. `Group.tags` is an open set, the same shape
 * `TrafficSegment.id` already is: a rule can match reliably on one of these
 * because most designs will use them, not because nothing else is legal.
 * Kept as a plain array rather than a `z.enum`, so adding a fifth suggestion
 * is a one-line UI change, never a schema migration.
 */
export const SUGGESTED_GROUP_TAGS = ["deployment", "trust_zone", "ownership", "logical"] as const;

export const Group = z.object({
  id: z.string(),
  label: z.string(),
  /**
   * Open, deliberately — the same split `TrafficSegment` already draws
   * between an open `id` and a closed `kind`, except here it's one field
   * doing both jobs at once: a user names whatever they want
   * ("payments-team", "us-east-1"), and `SUGGESTED_GROUP_TAGS` are the
   * ones a rule can lean on because most designs will reach for them.
   * A group can carry several at once — "trust_zone" and "payments-team"
   * both apply to the same box — which a single closed `kind` could not
   * express. Untagged (`[]`) is what "just a visual grouping, no specific
   * story" looks like now; no `"logical"` sentinel is required to say it.
   */
  tags: z.array(z.string()),
  children: z.array(z.string()),
  parent: z.string().optional(),
});
export type Group = z.infer<typeof Group>;

/**
 * A new design is seeded with a single `client` node.
 *
 * Not just convenience: contextual insertion can't place the first node, and
 * `TrafficSegment.source` must name one — so a design with zero nodes cannot
 * carry a workload at all. Seeding is schema-implied.
 *
 * NOTE: workload deliberately does NOT live here.
 *
 * Diffing two topologies under one workload, and one topology under two
 * workloads, are both first-class operations. If the workload is embedded
 * in the design, each requires surgery. It's a separate pinned input to
 * `solve()` instead — see SolveInput.
 */
export const Design = SchemaFileBase.extend({
  schema: z.literal("sdc/design@1"),
  title: z.string(),
  nodes: z.array(NodeInstance),
  edges: z.array(Edge),
  groups: z.array(Group).optional(),
  /**
   * Positions live apart from semantics so a second renderer (isometric
   * pixel grid, dense vector) can keep its own hints without forking the
   * document. Deleting `layout` entirely must leave a valid, simulable design.
   */
  layout: z.record(z.string(), LayoutHint).optional(),
  /** Set when this design answers a Scenario. */
  scenarioId: z.string().optional(),
});
export type Design = z.infer<typeof Design>;
