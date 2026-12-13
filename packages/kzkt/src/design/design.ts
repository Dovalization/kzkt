import { buildByRequestClass, NumericValue, Provenance, SchemaFileBase } from "kzkt/primitives";
import { z } from "zod";

export const LayoutHint = z.looseObject({
  x: z.number(),
  y: z.number(),
  /**
   * Which layer the node paints in. Higher is in front; absent is zero, so a
   * board nobody has restacked paints in document order.
   *
   * **Layout, not semantics** — invariant 5 bans z-order from the semantic model
   * and this is the sidecar it points at, alongside `x` and `y`. It is also the
   * ONLY channel that can express "in front", since under a square-on camera
   * every ground point shares one depth. `placedNodes` is where it becomes an
   * order, so the painter and the picker read it from one place.
   */
  layer: z.number().optional(),
  /** Renderer-specific extras (grid cell, sprite variant, collapsed state). */
});
export type LayoutHint = z.infer<typeof LayoutHint>;

/**
 * What production shows at a node, beside what the board computes for it.
 *
 * The solver never reads it. `rps` is on each node, and not once on the design, so that
 * each comparison is valid alone: a board figure sits beside an observed figure only where
 * the two rates agree.
 */
export const ObservedFigures = z.object({
  rps: z.number().optional(),
  latencyP50Ms: z.number().optional(),
  /** The 90% interval of the median of the `requestCount`, as `docs/reference/FORMAT.md` §5.3.2 defines it. */
  latencyP50LowMs: z.number().optional(),
  latencyP50HighMs: z.number().optional(),
  latencyP99Ms: z.number().optional(),
  /** How many requests gave a time to `latencyP50Ms`. */
  requestCount: z.number().int().min(1).optional(),
});
export type ObservedFigures = z.infer<typeof ObservedFigures>;

/**
 * What a fleet does when the load asks for more than it has.
 *
 * Named rather than inline because `setAutoscale` carries one, and a command
 * declaring its own copy of this shape is two schemas to keep in step over a
 * field the document already defines.
 */
export const AutoscalePolicy = z.object({
  maxReplicas: z.number().int().min(1),
  /**
   * What the scaler holds, as a fraction. Absent takes
   * `DEFAULT_AUTOSCALE_TARGET` — 70%, the conventional hold, with room for
   * a spike above it.
   */
  targetUtilisation: z.number().gt(0).max(1).optional(),
});
export type AutoscalePolicy = z.infer<typeof AutoscalePolicy>;

export const NodeInstance = z.object({
  id: z.string(),
  /** ComponentDefinition.id */
  componentId: z.string(),
  label: z.string().optional(),
  replicas: z.number(),

  /**
   * The fleet grows with the load, between `replicas` and `maxReplicas`.
   *
   * **Absent is a FIXED fleet, and that is a real deployment rather than an
   * unset field.** A fixed fleet answers a traffic spike by shedding — which is
   * what the solver modelled for every node, everywhere, and why the traffic
   * slider moved latency and errors and never the bill. Both behaviours are
   * true of real systems; the design has to say which, and saying nothing means
   * the one it meant before this field existed.
   *
   * `replicas` becomes the floor rather than changing meaning: it is still what
   * this node always has, and a design that never scales up never leaves it.
   * `maxReplicas` is required because an autoscaler with no ceiling is not a
   * thing anyone deploys, and because the ceiling is half the value — a fleet
   * pinned at its limit is a finding, where a fleet that grows forever is a
   * daydream.
   */
  autoscale: AutoscalePolicy.optional(),

  /**
   * The most requests a second that this node admits, for all traffic or for each request
   * class. It refuses the rest at once and adds no wait. Absent is no limit.
   */
  rateLimitRps: buildByRequestClass(NumericValue.min(0)).optional(),

  /**
   * SPARSE — only what the user actually touched (invariant 3). Absent keys
   * resolve to the ComponentDefinition default at solve time rather than being written
   * in, so defaults improve retroactively and a diff stays readable.
   *
   * The cost is that a design needs the registry to be interpretable, which is
   * why SolveInput pins `registryVersion`.
   */
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),

  provenance: Provenance.optional(),

  observed: ObservedFigures.optional(),

  /**
   * Not used by the solver. Carried because a graph that knows which team owns
   * which service can answer bus factor and cross-team boundaries later, and
   * that is expensive to retrofit.
   */
  owners: z.array(z.string()).optional(),
});
export type NodeInstance = z.infer<typeof NodeInstance>;

export const RetryPolicy = z.object({
  attempts: z.number(),
  backoff: z.enum(["none", "fixed", "exponential"]).optional(),
  jitter: z.boolean().optional(),
  /** Retry budget as a fraction of base load — the actual fix for storms. */
  budgetShare: z.number().optional(),
});
export type RetryPolicy = z.infer<typeof RetryPolicy>;

export const Edge = z.object({
  id: z.string(),
  from: z.object({ nodeId: z.string(), port: z.string().optional() }),
  to: z.object({ nodeId: z.string(), port: z.string().optional() }),

  /** async edges don't contribute to the caller's latency budget, unless `awaited`. */
  mode: z.enum(["sync", "async"]),

  /**
   * An async edge the caller genuinely waits on — request/reply over a queue,
   * not fire-and-forget. A no-op on `sync` rather than rejected.
   *
   * Widens which edges the latency and failure walk treats as a child, exactly
   * as if this one were `sync`. Load is unaffected either way.
   *
   * Explicit per edge and deliberately not propagated through a chain, so a
   * round trip through a queue and its consumer needs both edges marked.
   */
  awaited: z.boolean().optional(),

  /**
   * Which request classes traverse this edge. Omit for all of them.
   * Request class ids are declared in WorkloadInput.requestClasses — an open set, not an enum.
   */
  carries: z.array(z.string()).optional(),

  /**
   * Downstream calls per inbound request. 1 = pass-through, 150 = fan-out.
   * Per request class because this is exactly where request classes diverge: a timeline write
   * fans out to every follower; the read of the same data does not.
   */
  fanout: buildByRequestClass(NumericValue),

  /**
   * Fraction of the caller's traffic on this path, when a node branches. Absent
   * means 1 rather than an even split, so an undeclared branch sends the FULL
   * rate down every path. Nothing checks that a node's outbound shares sum to 1
   * — invariant 6 keeps a design summing to 1.4 simulable, and a rule's problem.
   */
  trafficShare: buildByRequestClass(NumericValue).optional(),

  // ── The failure model. This is the depth. ──
  /**
   * What crossing the wire costs a caller, in milliseconds, before the target
   * has done anything.
   *
   * **A scalar where every other numeric edge field is `byRequestClass`**, and that
   * is the claim rather than an omission: propagation delay is a property of
   * the LINK, not of the traffic on it. Reads and writes to the same replica in
   * the same region pay the same round trip. Transfer time does differ by
   * payload and this is not that — `RequestClass.payloadBytes` is where a
   * bandwidth model would start, and there is no bandwidth model.
   *
   * Absent means zero, which is the honest default for the same rack and keeps
   * every design written before this identical to the digit. It is not a claim
   * that the network is free — it is the absence of a claim, and a design that
   * spans regions and says nothing here is a design nobody has told.
   */
  networkMs: NumericValue.min(0).optional(),

  timeoutMs: buildByRequestClass(NumericValue).optional(),
  /** Per request class because reads are safe to retry and writes usually aren't. */
  retry: buildByRequestClass(RetryPolicy).optional(),
  /**
   * Lives on the caller side, as it does in reality.
   *
   * `openShare` is the one field of the four the solver reads. The other
   * three describe timing, and a closed-form steady state with no clock
   * (invariant 1) cannot answer a question about a moment — `simulation/output.ts`
   * has the long version, and `circuit-breaker.would-be-tripping` is what a clockless
   * model can say instead.
   */
  circuitBreaker: z
    .object({
      errorRateThreshold: z.number().optional(),
      openMs: z.number().optional(),
      halfOpenProbes: z.number().optional(),
      /**
       * How much of the time you ASSERT this breaker is open — the same bargain
       * `keySkew` and `hitRate` strike, since the model cannot know it without
       * a clock. That share of calls fails fast rather than reaching the
       * downstream service. Absent behaves like `0`.
       */
      openShare: z.number().min(0).max(1).optional(),
    })
    .optional(),
  /**
   * Caller degrades instead of failing when what it calls is down.
   *
   * `stale-cache` and `default-value` attenuate the residual an edge hands its
   * caller (`attenuateResidual`), turning inherited failure into a degraded
   * success; `fail` instead subtracts the doomed final attempt. A stale-cache
   * edge also raises a model limit, since staleness itself is not modelled.
   */
  fallback: z.enum(["none", "stale-cache", "default-value", "fail"]).optional(),

  label: z.string().optional(),

  /** Same sparse convention as NodeInstance, and read by as little. */
  provenance: Provenance.optional(),
});
export type Edge = z.infer<typeof Edge>;

/**
 * A sparse edge update. Derived from the schema rather than written as
 * `Partial<Edge>`: under `exactOptionalPropertyTypes` those are different
 * types, since `Partial` forbids an explicit `undefined` where Zod permits it.
 */
export const EdgePatch = Edge.partial();
export type EdgePatch = z.infer<typeof EdgePatch>;

/**
 * Suggested, not exhaustive — starter chips, never enforced by the schema. A
 * plain array rather than a `z.enum`, so a fifth suggestion is a UI change
 * rather than a schema migration.
 */
export const SUGGESTED_GROUP_TAGS = ["deployment", "trust-zone", "logical"] as const;

export const Group = z.object({
  id: z.string(),
  label: z.string(),
  /**
   * Open, deliberately: a user names whatever they want, and
   * `SUGGESTED_GROUP_TAGS` are the ones a rule can lean on. Several at once —
   * "trust-zone" and "payments-team" both apply to one box — which a closed
   * `kind` could not express. Untagged is a purely visual grouping.
   */
  tags: z.array(z.string()),
  childIds: z.array(z.string()),
  parentId: z.string().optional(),
  /** The owners of each member that names none of its own (ADR-048). */
  owners: z.array(z.string()).optional(),
});
export type Group = z.infer<typeof Group>;

/** Which side of a card an edge leaves or arrives on. */
export const EdgeSide = z.enum(["top", "right", "bottom", "left"]);
export type EdgeSide = z.infer<typeof EdgeSide>;

/**
 * Which of a side's ports an end holds, counted in READING order — top to bottom on
 * `left` and `right`, left to right on `top` and `bottom`.
 *
 * Reading order rather than the resolver's own. World y grows upward, so the resolver
 * counts a right-hand side from the BOTTOM; a `slot: 0` meaning "bottom" in a document a
 * colleague reads in a pull request is a fact about the projection leaking into a file
 * format. The inversion happens once, in `side-geometry.ts`.
 *
 * **A place, not an index into a list of edges.** A side offers a fixed row of ports that
 * do not move when an edge joins or leaves, so slot 1 is the same point on the card
 * whatever else is attached. That is what makes it worth storing: an index into a list
 * would mean something different every time the list changed.
 *
 * Absent means the router chooses, which is the default and what almost every edge has.
 * Present means the user chose it, and the board never re-picks it. ADR-039
 */
const EdgeSlot = z.number().int().min(0);

/**
 * One edge's drawn shape, every part of it optional.
 *
 * Absent means generated: no `from` and the side is chosen from where the other
 * node sits, no `waypoints` and the elbow is computed. That is what makes this
 * shippable against every design that already exists — none of them has a
 * `routes` key, and all of them draw.
 */
export const EdgeRoute = z.object({
  from: z.object({ side: EdgeSide, slot: EdgeSlot.optional() }).optional(),
  to: z.object({ side: EdgeSide, slot: EdgeSlot.optional() }).optional(),
  /**
   * Points the drawn path must pass through, in world coordinates.
   *
   * Coordinates and not sides: move one endpoint and a bend stays where it was
   * put, and the line still passes through it. Move both together and the bend
   * moves with them. Only the user straightening the edge, or an arrange, takes
   * it away. ADR-039, reversing Phase 45's drop-on-move.
   */
  waypoints: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
});
export type EdgeRoute = z.infer<typeof EdgeRoute>;

/**
 * Seeded with a single `client` node, which the schema implies rather than
 * merely preferring: contextual insertion cannot place the first node, and
 * `RequestClass.source` must name one.
 *
 * The workload deliberately does NOT live here — invariant 4.
 *
 * **No `id`, which is why the base is omitted from rather than extended.** A
 * design is identified by where it lives — the Postgres row today, the
 * directory path once designs are files (FORMAT §3). It carried one
 * anyway until Phase 19, written by `buildSeedDesign` and read essentially
 * nowhere: every route, link, history entry and permission check keys on the
 * row id, and `DesignSnapshot.id` is the row id too. Keeping it would have meant
 * promoting a dead field to load-bearing and inheriting its failure mode —
 * copy a design and two documents claim to be one design, which nothing
 * notices. `SchemaFileBase` still requires `id` for the registry documents,
 * where ids are genuinely referenced.
 */
export const Design = SchemaFileBase.omit({ id: true, schema: true }).extend({
  /** Free-form, for attribution. */
  meta: z
    .object({
      title: z.string().optional(),
      author: z.string().optional(),
      license: z.string().optional(),
      tags: z.array(z.string()).optional(),
    })
    .optional(),
  title: z.string(),
  nodes: z.array(NodeInstance),
  edges: z.array(Edge),
  groups: z.array(Group).optional(),
  /** Invariant 5: deleting this entirely must leave a valid, simulable design. */
  layout: z.record(z.string(), LayoutHint).optional(),
  /**
   * How each edge is drawn, keyed by edge id — the sidecar beside `layout`.
   *
   * **Its own key rather than entries in `layout`**, which means "where a node
   * is" and is keyed by node id. Both ids come from one `crypto.randomUUID()`
   * factory, so a shared record would work right up until it did not, and a
   * collision between a node and an edge is a bug nobody could reproduce.
   *
   * Invariant 5 binds it exactly as it binds `layout`: delete `routes` and every
   * edge falls back to the shape `resolveEdgeAnchors` generates, which is a
   * valid, simulable, fully drawable design. Invariant 11 binds it too — it
   * stays OUT of `toCanonicalDesignForm`, or pinning an edge would change what a
   * design compares as and the diff would report a change to a document nobody
   * altered.
   */
  routes: z.record(z.string(), EdgeRoute).optional(),
  /** Set when this design answers a Scenario. */
  scenarioId: z.string().optional(),
});
export type Design = z.infer<typeof Design>;
