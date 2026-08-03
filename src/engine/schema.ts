/**
 * System Design Canvas — core schema
 * v0.1 — draft
 *
 * Four document kinds, all serialisable, all diffable, none containing
 * renderer state:
 *
 *   ComponentDef  what a block IS          (contributed, data-only)
 *   Rule          a static check            (contributed, data-only)
 *   Scenario      a problem + workload      (contributed, data-only)
 *   Scene         the user's design         (authored in the app)
 *
 * The engine ships with none of these hardcoded. Adding "Elasticsearch"
 * or "Design Dropbox" is a pull request against a folder, not a code change.
 *
 * ── Where Zod stops ──────────────────────────────────────────
 *
 * Everything down to the "Solver output" divider is parsed from outside the
 * process — contributor YAML, IndexedDB, a stranger's share link — so it is
 * defined as a Zod schema and the TypeScript type is inferred from it. The
 * schema is canonical; there is no hand-written type to drift from it.
 *
 * Below that divider nothing is ever parsed. `solve()` is pure, so results are
 * re-derived rather than stored and never cross a boundary in either direction.
 * Those stay plain interfaces: they erase at build time, which keeps `solve/`
 * free of a runtime import, and `Derivation` in particular is emitted per node
 * per solve with a live ticker running.
 */

import { z } from "zod";

// ─────────────────────────────────────────────────────────────
// Shared
// ─────────────────────────────────────────────────────────────

export const Unit = z.enum(["rps", "ms", "bytes", "percent", "count", "usd_month"]);
export type Unit = z.infer<typeof Unit>;

/**
 * What a node is doing, as one word. Solver output — but Zod, and up here with
 * the shared vocabulary, because `NodePredicate` has to match on it and the
 * rule language is parsed from contributor YAML.
 *
 * `NodeState.status` is typed from this rather than repeating the union, so the
 * two cannot drift: a seventh status would otherwise be reportable by the
 * solver and unmatchable by every rule, silently.
 *
 * `down` breaks the idle→healthy→saturated ramp deliberately. It is not the far
 * end of "busy", it is a different kind of thing.
 */
export const NodeStatus = z.enum(["idle", "healthy", "queueing", "saturated", "shedding", "down"]);
export type NodeStatus = z.infer<typeof NodeStatus>;

/**
 * A number in a position that may one day accept a computed value.
 *
 * An alias for `z.number()` rather than the thing itself, because it marks
 * every position such a value could occupy: reinstating the `Expr` escape hatch
 * is then one union arm, not a hunt through fifteen fields. Why the hatch was
 * removed, and when to re-ask, is `docs/DESIGN.md` §3.
 */
export const NumericValue = z.number();
export type NumericValue = z.infer<typeof NumericValue>;

/**
 * A value that is either uniform across traffic classes, or specified per class.
 *
 * One helper rather than parallel fields, so adding a class never means adding
 * a property. Omitted classes fall back to the uniform value.
 */
const byClass = <T extends z.ZodType>(inner: T) =>
  z.union([
    inner,
    z.object({
      byClass: z.record(z.string(), inner),
      default: inner.optional(),
    }),
  ]);

const Doc = z.object({
  /** e.g. "sdc/component@1" — every file self-identifies for migration. */
  schema: z.string(),
  id: z.string(),
  /** Free-form, for the palette and for attribution. */
  meta: z
    .object({
      title: z.string().optional(),
      author: z.string().optional(),
      license: z.string().optional(),
      tags: z.array(z.string()).optional(),
    })
    .optional(),
});

// ─────────────────────────────────────────────────────────────
// ComponentDef — "what is a Cache?"
// ─────────────────────────────────────────────────────────────

/**
 * Archetypes are the trick that keeps contributions data-only.
 *
 * The solver knows how to simulate seven things. A contributor adding
 * Memcached, Varnish or a CDN doesn't write behaviour — they pick
 * `cache` and set numbers. This is the single most important constraint
 * in the schema: it's what stops the component format from turning into
 * a programming language.
 *
 * Adding an eighth archetype is an engine change and should be rare.
 */
export const Archetype = z.enum([
  "client", // traffic source; has no capacity
  "proxy", // LB / gateway / WAF / CDN — forwards, cheap, can shed
  "service", // app server / worker / auth — does work, has concurrency
  "datastore", // SQL / NoSQL / object store — capacity, optional sharding
  "cache", // hit rate, TTL, absorbs reads only
  "queue", // bounded buffer, decouples, produces backpressure
  "stream", // pub/sub — fans one message out to N consumers
]);
export type Archetype = z.infer<typeof Archetype>;

export const PortSpec = z.object({
  key: z.string(),
  label: z.string(),

  /**
   * RANKS, does not forbid.
   *
   * Listed archetypes sort to the top of the insertion menu; everything else
   * is one click away under "show all". Hard-blocking a connection is a gate,
   * and gates contradict the always-simulable principle — let someone wire a
   * cache straight to a load balancer, then have a Rule tell them it's odd.
   * Guidance beats prohibition, and it's also more honest: the tool's opinion
   * about what connects to what is an opinion.
   */
  accepts: z.array(Archetype).optional(),

  /** A component with a required port left unconnected is a lint finding. */
  required: z.boolean().optional(),
});
export type PortSpec = z.infer<typeof PortSpec>;

// ── Params ────────────────────────────────────────────────────

/**
 * `affects` declares which solver inputs a param feeds. Params that
 * affect nothing are annotation only — still useful (the LLM reads them,
 * the user reasons with them) but they never silently change the numbers.
 * Being explicit here is what keeps the sim honest.
 */
export const SolverField = z.enum([
  "rpsPerReplica",
  "serviceTimeMs",
  "concurrency",
  "queueDepth",
  "errorRate",
  "hitRate",
  "shardCount",
  "keySkew",
]);
export type SolverField = z.infer<typeof SolverField>;

const paramBase = {
  key: z.string(),
  label: z.string(),
  help: z.string().optional(),
  affects: z.array(SolverField).optional(),
};

export const ParamSpec = z.discriminatedUnion("kind", [
  z.object({
    ...paramBase,
    kind: z.literal("number"),
    unit: Unit.optional(),
    min: z.number(),
    max: z.number(),
    step: z.number().optional(),
    /** Log scale for things like shard count that span orders of magnitude. */
    scale: z.enum(["linear", "log"]).optional(),
    default: z.number(),
  }),
  z.object({
    ...paramBase,
    kind: z.literal("enum"),
    options: z.array(
      z.object({ value: z.string(), label: z.string(), help: z.string().optional() }),
    ),
    default: z.string(),
  }),
  z.object({ ...paramBase, kind: z.literal("boolean"), default: z.boolean() }),
  z.object({
    ...paramBase,
    /**
     * Free text. Never touches the solver. This is the "implementation
     * notes" field — the bridge between the deterministic layer and the
     * language layer. The grader reads it; the maths ignores it.
     */
    kind: z.literal("text"),
    placeholder: z.string().optional(),
    multiline: z.boolean().optional(),
  }),
]);
export type ParamSpec = z.infer<typeof ParamSpec>;

// ── Capacity ──────────────────────────────────────────────────

/**
 * How much a number should be trusted.
 *
 * The point of this is less user-facing trust than **contribution review**: a PR
 * containing `rpsPerReplica: 40000` is unreviewable on its own. A tier makes it
 * arguable. Without one you either accept everything and the registry becomes
 * unreliable, or accept nothing and the openness is theatre.
 *
 * A tier is also more honest than a citation alone — someone who has run Redis for
 * five years can tag `rule_of_thumb` truthfully without hunting for a link, and
 * that's worth more than a stale benchmark URL presented authoritatively.
 */
export const ConfidenceTier = z.enum([
  "benchmarked", // measured, reproducible, ideally linked
  "vendor_claim", // the vendor says so
  "rule_of_thumb", // practitioner experience
  "estimate", // someone's best guess, honestly labelled
]);
export type ConfidenceTier = z.infer<typeof ConfidenceTier>;

export const Cited = z.object({
  tier: ConfidenceTier,
  url: z.string().optional(),
  note: z.string().optional(),
});
export type Cited = z.infer<typeof Cited>;

/** All values are per replica. The solver multiplies by `replicas`. */
export const CapacitySpec = z.object({
  /** Throughput ceiling. Omit for `client`. */
  rpsPerReplica: NumericValue.optional(),
  /** Latency when comfortably below saturation. Queueing is derived, not stated. */
  serviceTimeMs: z.object({ p50: NumericValue, p99: NumericValue }).optional(),
  /** Max in-flight requests. Bounded concurrency is where backpressure comes from. */
  concurrency: NumericValue.optional(),
  /** Bounded queue in front of the component. Overflow → rejection, not infinite wait. */
  queueDepth: NumericValue.optional(),
  /** Utilisation at which it begins shedding rather than queueing (0–1). */
  shedAbove: NumericValue.optional(),
  /** Failure rate under no load at all. Nothing is perfect. */
  baseErrorRate: NumericValue.optional(),

  /**
   * Confidence per capacity field, keyed by field name (`"rpsPerReplica"`, …).
   * Scoped to capacity only — confidence is meaningless for an eviction policy.
   *
   * Coverage cannot be expressed in the shape, so it is enforced as a check on
   * `ComponentDef` below. The key is left open here so that check can report a
   * misspelled field itself, with a message better than "unrecognised key".
   */
  confidence: z.record(z.string(), Cited).optional(),

  /** cache archetype only */
  hitRate: NumericValue.optional(),
  /** datastore archetype only */
  sharding: z
    .object({
      shardCount: NumericValue,
      strategy: z.enum(["hash", "range", "round_robin", "geo"]),
      /**
       * Fraction of traffic landing on the hottest shard beyond an even
       * split (0–1). This is the parameter that makes "just add replicas"
       * visibly fail to fix a skewed key — arguably the single most
       * valuable teaching moment the simulator can produce.
       */
      keySkew: NumericValue.optional(),
    })
    .optional(),
});
export type CapacitySpec = z.infer<typeof CapacitySpec>;

/**
 * Capacity fields that state a number a contributor could have got wrong, and
 * therefore have to carry a confidence tier. Structural fields (`sharding`,
 * `shedAbove`) describe configuration rather than measured behaviour.
 */
const CITED_CAPACITY_FIELDS = ["rpsPerReplica", "serviceTimeMs", "hitRate"] as const;

const componentDefBase = Doc.extend({
  schema: z.literal("sdc/component@1"),
  /** Stable id used by scenes: "storage.nosql", "cache.redis". */
  id: z.string(),
  name: z.string(),
  archetype: Archetype,
  /** Palette grouping: "Traffic & Edge", "Compute", "Storage", "Messaging". */
  category: z.string(),
  summary: z.string(),

  /**
   * What this component does NOT do. Rendered in the inspector.
   *
   * Stolen shamelessly, because it's the cheapest known defence against
   * plausible-sounding nonsense: "It does NOT help writes" teaches more
   * per word than three paragraphs of what a cache is.
   */
  doesNot: z.array(z.string()).optional(),

  icon: z.string().optional(),

  /**
   * REQUIRED. Ports are load-bearing UI, not just validation: drag-from-port
   * is the primary way nodes get added, and `accepts` is what filters the
   * insertion menu. A component without ports degrades that menu to the full
   * catalogue.
   */
  ports: z.object({ in: z.array(PortSpec).optional(), out: z.array(PortSpec).optional() }),
  params: z.array(ParamSpec),
  capacity: CapacitySpec,

  /** Rough unit economics, so cost is a first-class output, not an afterthought. */
  cost: z
    .object({
      perReplicaMonth: NumericValue.optional(),
      perGbMonth: NumericValue.optional(),
      perMillionReq: NumericValue.optional(),
    })
    .optional(),
});

/**
 * The registry validator, as a schema check rather than a separate CI script.
 *
 * Two directions, because only one of them was ever checked and the other is
 * the one that fails silently: a `confidence` entry for a field the component
 * doesn't set is a typo that looks like diligence.
 */
export const ComponentDef = componentDefBase.superRefine((component, ctx) => {
  // Ports are load-bearing UI, not validation: drag-from-port is the primary
  // insertion affordance. A component with none degrades the insertion menu to
  // the full catalogue, so an empty `ports` object is a defect, not a choice.
  if ((component.ports.in ?? []).length + (component.ports.out ?? []).length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["ports"],
      message: "declares no ports — drag-from-port insertion has nothing to filter on",
    });
  }

  const cited = component.capacity.confidence ?? {};

  CITED_CAPACITY_FIELDS.filter(
    (field) => component.capacity[field] !== undefined && cited[field] === undefined,
  ).forEach((field) =>
    ctx.addIssue({
      code: "custom",
      path: ["capacity", "confidence", field],
      message: `capacity.${field} states a number but cites no confidence tier`,
    }),
  );

  const statedCapacityFields = new Set(
    Object.entries(component.capacity)
      .filter(([key, value]) => key !== "confidence" && value !== undefined)
      .map(([key]) => key),
  );

  Object.keys(cited)
    .filter((field) => !statedCapacityFields.has(field))
    .forEach((field) =>
      ctx.addIssue({
        code: "custom",
        path: ["capacity", "confidence", field],
        message: `cites a confidence tier for capacity.${field}, which this component does not set`,
      }),
    );
});
export type ComponentDef = z.infer<typeof ComponentDef>;

// ─────────────────────────────────────────────────────────────
// Scene — the user's design
// ─────────────────────────────────────────────────────────────

export const LayoutHint = z.looseObject({
  x: z.number(),
  y: z.number(),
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
     *  Lets the UI grey out stale values instead of overstating them. */
    at: z.string().optional(),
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
   *  - defaults improve retroactively; dense scenes freeze whatever the
   *    default was the day they were drawn
   *  - SceneDiff stays readable, instead of noisy with untouched values
   *  - `default` vs `stated` provenance is free, as absence vs presence
   *
   * Cost: a scene is not self-contained — it needs the registry to be
   * interpretable, which is why SolveInput pins `registryVersion`. A
   * self-contained scene is an export format, not the storage format.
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

  /** async edges don't contribute to the caller's latency budget. */
  mode: z.enum(["sync", "async"]),

  /**
   * Which traffic classes traverse this edge. Omit for all of them.
   * Class ids are declared in WorkloadSpec.classes — an open set, not an enum.
   */
  carries: z.array(z.string()).optional(),

  /**
   * Downstream calls per inbound request. 1 = pass-through, 150 = fan-out.
   * Per-class because this is exactly where classes diverge: a timeline write
   * fans out to every follower; the read of the same data does not.
   */
  fanout: byClass(NumericValue),

  /** Fraction of the caller's traffic on this path, when a node branches. */
  share: byClass(NumericValue).optional(),

  // ── The failure model. This is the depth. ──
  timeoutMs: byClass(NumericValue).optional(),
  /** Per-class because reads are safe to retry and writes usually aren't. */
  retry: byClass(RetryPolicy).optional(),
  /** Lives on the caller side, as it does in reality. */
  circuitBreaker: z
    .object({
      errorThreshold: z.number(),
      openMs: z.number(),
      halfOpenProbes: z.number().optional(),
    })
    .optional(),
  /** Caller degrades instead of failing when the callee is down. */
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

export const Container = z.object({
  id: z.string(),
  label: z.string(),
  /**
   * Typed, deliberately. An untyped group is a rectangle; a typed one
   * lets you ask "what fails together", "what crosses a trust boundary",
   * "which team owns this". Half the interesting checks need this field.
   */
  kind: z.enum(["deployment", "trust_zone", "ownership", "logical"]),
  children: z.array(z.string()),
  parent: z.string().optional(),
});
export type Container = z.infer<typeof Container>;

/**
 * A new scene is seeded with a single `client` node.
 *
 * Not just convenience: contextual insertion can't place the first node, and
 * `TrafficClass.source` must name one — so a scene with zero nodes cannot
 * carry a workload at all. Seeding is schema-implied.
 *
 * NOTE: workload deliberately does NOT live here.
 *
 * Diffing two topologies under one workload, and one topology under two
 * workloads, are both first-class operations. If the workload is embedded
 * in the scene, each requires surgery. It's a separate pinned input to
 * `solve()` instead — see SolveInput.
 */
export const Scene = Doc.extend({
  schema: z.literal("sdc/scene@1"),
  title: z.string(),
  nodes: z.array(NodeInstance),
  edges: z.array(Edge),
  containers: z.array(Container).optional(),
  /**
   * Positions live apart from semantics so a second renderer (isometric
   * pixel grid, dense vector) can keep its own hints without forking the
   * document. Deleting `layout` entirely must leave a valid, simulable scene.
   */
  layout: z.record(z.string(), LayoutHint).optional(),
  /** Set when this scene answers a Scenario. */
  scenarioId: z.string().optional(),
});
export type Scene = z.infer<typeof Scene>;

// ─────────────────────────────────────────────────────────────
// Workload & Scenario
// ─────────────────────────────────────────────────────────────

export const TrafficClass = z.object({
  id: z.string(),
  label: z.string(),

  /**
   * Where this class ENTERS the graph — any node, not just the front door.
   *
   * This is the part that's easy to miss: batch and analytics traffic almost
   * never arrives via the client. It comes from a scheduler, a worker, a
   * replication process. If load could only enter at a single entry point,
   * you couldn't express the most common third class even after adding it.
   */
  source: z.string(),

  /**
   * A share of `rps` (scales with the traffic slider) or an absolute rate
   * (independent of it). User read/write splits are shares; batch is absolute.
   */
  rate: z.union([z.object({ share: z.number() }), z.object({ rps: NumericValue })]),

  /**
   * What this class does to the data, for the archetypes whose behaviour
   * depends on it.
   *
   * A closed pair, unlike `id`, and deliberately: this is not a label, it is
   * the discriminator a cache reads to decide whether it can absorb a request
   * at all. `"batch"` or `"analytics"` are not missing values — they describe
   * where traffic comes from, which `source` and `rate` already say.
   *
   * Optional, and absent means read. Every workload in existence predates it,
   * and requiring it would invalidate every stored row to state what they all
   * already mean.
   */
  kind: z.enum(["read", "write"]).optional(),

  payloadBytes: NumericValue.optional(),
  /** Legend colour on the canvas. */
  color: z.string().optional(),
});
export type TrafficClass = z.infer<typeof TrafficClass>;
/** Resolved — `kind` is optional on the class and absent means read. */
export type TrafficClassKind = NonNullable<TrafficClass["kind"]>;

export const WorkloadSpec = z.object({
  /**
   * Headline user-facing traffic figure. The traffic slider multiplies this,
   * so share-based classes scale with it and absolute ones don't — which is
   * the correct behaviour: turning up user traffic doesn't speed up your
   * nightly batch job.
   */
  rps: NumericValue,

  /**
   * Traffic classes. An open set, not an enum — a scenario declares whatever
   * it needs. Two (read/write) covers most cases; the point is that a third
   * doesn't require a schema change.
   */
  classes: z.array(TrafficClass),

  /** Named presets the user can flip between. */
  profiles: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        rps: NumericValue,
        classes: z.array(TrafficClass.partial()).optional(),
      }),
    )
    .optional(),
});
export type WorkloadSpec = z.infer<typeof WorkloadSpec>;

export const Slo = z.object({
  metric: z.enum(["p95", "p99", "availability", "errorRate", "costMonthly"]),
  op: z.enum(["<=", ">="]),
  value: z.number(),
  unit: Unit,
});
export type Slo = z.infer<typeof Slo>;

export const TeachingBeat = z.object({
  id: z.string(),
  /** Condition that triggers the beat, e.g. traffic ≥ 4x. */
  at: z.object({
    trafficFactor: z.number().optional(),
    afterBeat: z.string().optional(),
  }),
  /** What the solver is expected to show. */
  expect: z.string(),
  /** The lesson. Shown after the fact in practice mode, never before. */
  lesson: z.string(),
  /** Component ids or rule ids that resolve it. */
  resolvedBy: z.array(z.string()).optional(),
});
export type TeachingBeat = z.infer<typeof TeachingBeat>;

export const Scenario = Doc.extend({
  schema: z.literal("sdc/scenario@1"),
  title: z.string(),
  difficulty: z.enum(["easy", "medium", "hard"]),
  brief: z.string(),
  requirements: z.array(z.string()),
  workload: WorkloadSpec,
  slos: z.array(Slo),

  /**
   * The guided path: what should break, in what order, and what fixes it.
   * Lets a scenario teach without the engine hardcoding a curriculum —
   * and gives practice mode something to grade against that isn't vibes.
   */
  beats: z.array(TeachingBeat).optional(),

  /** Extra criteria for the language layer, beyond what rules can check. */
  rubric: z
    .array(z.object({ id: z.string(), weight: z.number(), criterion: z.string() }))
    .optional(),
});
export type Scenario = z.infer<typeof Scenario>;

// ─────────────────────────────────────────────────────────────
// Rule — the linter, as data
// ─────────────────────────────────────────────────────────────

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
     * All six mirror `NodeState` exactly, and the totality is the point: a rule
     * that cannot name the number it means has to match a proxy instead, and a
     * proxy keeps firing after the fix.
     *
     * `status` is the one that is not a number, and it earns its place on its
     * own: a service `queueing` at 27% utilisation is the case where every
     * measure looks comfortable and no work can proceed. No numeric threshold
     * expresses it, because the number in question is low.
     */
    utilisation: NumericPredicate.optional(),
    status: z.union([NodeStatus, z.array(NodeStatus)]).optional(),
    queueDepth: NumericPredicate.optional(),
    latencyMs: NumericPredicate.optional(),
    errorRate: NumericPredicate.optional(),
    /**
     * What `utilisation` would be with an even key. Absent unless the component
     * is sharded, so a rule on it skips the rest.
     *
     * Pair it with `utilisation` to ask about the GAP, which is the only way to
     * write a skew rule that stops firing once the skew is gone: a store busy
     * for ordinary reasons has the two close together.
     */
    evenlyDistributedUtilisation: NumericPredicate.optional(),
    /**
     * The ratio between the two — how many times over an even key would
     * out-serve this one. The gap as a multiplier rather than as two bounds,
     * because "skew is most of why this is over its ceiling" must keep firing
     * when the store would be over even on the counterfactual, and
     * `evenlyDistributedUtilisation: { lt: 1 }` cannot.
     */
    skewPenalty: NumericPredicate.optional(),

    inContainer: z.object({ kind: Container.shape.kind }).optional(),
  }),
});
export type NodePredicate = z.infer<typeof NodePredicate>;

export const EdgePredicate = z.object({
  edge: z.object({
    mode: Edge.shape.mode.optional(),
    /** Matches if the edge carries any of these classes. */
    carries: z.union([z.string(), z.array(z.string())]).optional(),
    /**
     * Matches if the edge carries any class of this kind.
     *
     * The kind and not the name, because `TrafficClass.id` is an open set a
     * scenario invents: a rule spelling `carries: "write"` matches a workload
     * that happened to call it that and misses `writes`, `mutations` and
     * `checkout`. `kind` is the closed pair, so a rule keyed on it asks about
     * the traffic rather than about someone's naming.
     */
    carriesKind: TrafficClass.shape.kind.unwrap().optional(),
    /**
     * Scalar here, per class on the edge. Matches if ANY class satisfies it —
     * there is one class today, so this is invisible until there is not.
     */
    fanout: NumericPredicate.optional(),
    /** "Declared for any class", not "declared uniformly". */
    hasRetry: z.boolean().optional(),
    hasTimeout: z.boolean().optional(),
    hasCircuitBreaker: z.boolean().optional(),
    crossesContainer: Container.shape.kind.optional(),

    /**
     * Solver output — `EdgeState.amplification`, attempted over base. `1` is a
     * call tried once; `3` is a call that landed three times for every request
     * that asked for it.
     *
     * Here for the same reason `NodePredicate` gained `status` and the rest in
     * Phase 3: the rule language could see less than the user could. A retry
     * storm was a hardcoded threshold in `solver/findings.ts` and is now a rule,
     * where the number is reviewable rather than compiled in.
     */
    amplification: NumericPredicate.optional(),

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
 * it is one arm. Why, and when to re-ask, is `docs/DESIGN.md` §3.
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

export const Rule = Doc.extend({
  schema: z.literal("sdc/rule@1"),
  severity: Severity,
  title: z.string(),
  /** Shown when the user asks why. Should teach, not scold. */
  explain: z.string(),
  message: z.string(),
  match: Matcher,
  /** Suppress when another rule already fired — avoids nagging pile-ups. */
  supersededBy: z.array(z.string()).optional(),
});
export type Rule = z.infer<typeof Rule>;

// ─────────────────────────────────────────────────────────────
// History — undo, diff and run history are one mechanism
// ─────────────────────────────────────────────────────────────

/**
 * Every mutation is a serialisable command. This is the decision that makes
 * three separately-scoped features fall out of one implementation:
 *
 *   undo/redo   walk the log
 *   diff        compare the scene at any two points in the log
 *   run history re-solve an earlier snapshot (solve is pure, so this is exact)
 *
 * Built the usual way — an ad-hoc stack of inverse operations — you get undo,
 * and then rebuild the machinery twice.
 *
 * Recursive through `batch`; see the note on `Matcher` for why the type is
 * hand-written. Optionals are spelled `| undefined` to match what Zod infers
 * under `exactOptionalPropertyTypes`.
 */
export type Command =
  | { op: "addNode"; node: NodeInstance; layout?: LayoutHint | undefined }
  | { op: "removeNode"; nodeId: string }
  | { op: "setParam"; nodeId: string; key: string; value: number | string | boolean }
  | { op: "setReplicas"; nodeId: string; replicas: number }
  | { op: "addEdge"; edge: Edge }
  | { op: "removeEdge"; edgeId: string }
  | { op: "patchEdge"; edgeId: string; patch: EdgePatch }
  | { op: "setContainer"; container: Container }
  | { op: "move"; nodeId: string; to: LayoutHint }
  | { op: "batch"; label: string; commands: Command[] };

export const Command: z.ZodType<Command> = z.lazy(() =>
  z.discriminatedUnion("op", [
    z.object({ op: z.literal("addNode"), node: NodeInstance, layout: LayoutHint.optional() }),
    z.object({ op: z.literal("removeNode"), nodeId: z.string() }),
    z.object({
      op: z.literal("setParam"),
      nodeId: z.string(),
      key: z.string(),
      value: z.union([z.number(), z.string(), z.boolean()]),
    }),
    z.object({ op: z.literal("setReplicas"), nodeId: z.string(), replicas: z.number() }),
    z.object({ op: z.literal("addEdge"), edge: Edge }),
    z.object({ op: z.literal("removeEdge"), edgeId: z.string() }),
    z.object({ op: z.literal("patchEdge"), edgeId: z.string(), patch: EdgePatch }),
    z.object({ op: z.literal("setContainer"), container: Container }),
    z.object({ op: z.literal("move"), nodeId: z.string(), to: LayoutHint }),
    z.object({ op: z.literal("batch"), label: z.string(), commands: z.array(Command) }),
  ]),
);

export const HistoryEntry = z.object({
  seq: z.number(),
  at: z.string(),
  command: Command,
  /** Human label for the history rail: "added cache", "scaled DB to 9". */
  label: z.string(),
  /** Full scene every N commands, so replay stays cheap on long sessions. */
  snapshot: Scene.optional(),
});
export type HistoryEntry = z.infer<typeof HistoryEntry>;

// ─────────────────────────────────────────────────────────────
// Export & content addressing
// ─────────────────────────────────────────────────────────────

/** Only the components a scene actually uses. Hundreds of bytes. */
export const RegistrySnapshot = z.record(
  z.string(),
  componentDefBase.pick({ id: true, name: true, archetype: true, capacity: true, params: true }),
);
export type RegistrySnapshot = z.infer<typeof RegistrySnapshot>;

/**
 * Storage is sparse and needs the registry. A share link is an EXPORT, so it
 * dense-resolves: the capacity actually used is embedded, and the link
 * reproduces forever with no infrastructure.
 *
 * The alternative — hosting every past registry version — is a permanent
 * operational burden for a benefit recipients don't want. If I open your link,
 * I want to see what you saw.
 *
 * `contentHash` identifies the SCENE (see `content-hash.ts`), so it catches a
 * link mangled in the scene and not one mangled in the workload. Whole-bundle
 * integrity would be a third hash, and is open.
 */
export const ShareBundle = z.object({
  schema: z.literal("sdc/share@1"),
  scene: Scene,
  workload: WorkloadSpec,
  registrySnapshot: RegistrySnapshot,
  contentHash: z.string(),
  createdAt: z.string(),
});
export type ShareBundle = z.infer<typeof ShareBundle>;

/** A recipient's copy stays pinned to the sender's defaults until they say otherwise. */
export const RegistryBinding = z.object({
  mode: z.enum(["pinned", "current"]),
  /** Present while pinned. Detaching is an explicit user action, never silent. */
  snapshot: RegistrySnapshot.optional(),
  pinnedAt: z.string().optional(),
});
export type RegistryBinding = z.infer<typeof RegistryBinding>;

// ─────────────────────────────────────────────────────────────
// Solver output — derived, never persisted
//
// Below this line nothing is parsed, so nothing is a Zod schema. These are
// plain interfaces: they erase at build time, which keeps `solve/` free of a
// runtime import, and they keep exact optionals, which `z.infer` would widen.
// ─────────────────────────────────────────────────────────────

/**
 * `solve` MUST be pure: same input, same output, no ambient state, no clock,
 * no RNG (seed it if you need jitter).
 *
 * Purity is what makes run history cheap — you store scenes, never results,
 * and re-derive on demand. It's also what makes diff meaningful: any
 * difference in output is attributable to a difference in input.
 *
 * `registryVersion` is pinned because a contributor editing cache.yaml would
 * otherwise silently rewrite your recorded past.
 */
export interface SolveInput {
  scene: Scene;
  workload: WorkloadSpec;
  registryVersion: string;
  /** Traffic slider. Multiplies workload.rps. */
  trafficFactor?: number;
}

/**
 * Which of four ways a solve landed. Only `settled` means the numbers below
 * are a fixed point rather than the state of an iteration still in flight.
 *
 * Non-convergence is not an error — it is reported as a finding, not a stack
 * trace — but it is not the retry storm either. Bounded attempts and bounded
 * capacity mean a retry storm converges, to a terrible fixed point:
 * `solve.retry-storm` fires on amplification at a SETTLED solution, not on
 * `converged: false`. `growing` is the narrower, less interesting case a
 * cycle with no ceiling anywhere produces. See `docs/MILESTONE-2.md` §4.
 */
export type SolveOutcome = "settled" | "growing" | "oscillating" | "unfinished";

/**
 * Which node to blame when the iteration did not settle, and in what sense.
 *
 * A union rather than one number, because the two cases measure genuinely
 * different things and there is no honest name for both. Normally the worst
 * node is the one furthest past its own ceiling. But the scene that most often
 * fails to settle is a cycle in which NOTHING declares a ceiling — and there
 * the only available signal is how fast load is still moving. Reporting a
 * growth rate under a name that means a capacity ratio is how a number gets
 * read as five times over capacity when it means five percent per round.
 *
 * Both were `amplification` before, and neither was amplification.
 */
export type Divergence =
  | {
      kind: "over-capacity";
      nodeId: string;
      /**
       * Offered over what it can serve — the same quantity as
       * `NodeState.utilisation`, and `3` means it was asked for three times
       * what it can do.
       */
      utilisation: number;
    }
  | {
      kind: "growth-per-round";
      nodeId: string;
      /** Round-over-round change as a fraction of the node's current load. */
      growthPerRound: number;
    };

export interface SolveResult {
  converged: boolean;
  outcome: SolveOutcome;
  iterations: number;
  /** Absent when `outcome` is `"settled"`, or when no node carries any load. */
  divergence?: Divergence;
  nodes: Record<string, NodeState>;
  edges: Record<string, EdgeState>;
  system: {
    totalRps: number;
    p50: number;
    p95: number;
    p99: number;
    errorRate: number;
    availability: number;
    costMonthly?: number;
    sloResults: { slo: Slo; pass: boolean; actual: number }[];
  };
  findings: Finding[];
}

export interface NodeState {
  /** Totals across all classes. */
  offeredRps: number;
  servedRps: number;
  /**
   * The breakdown. This is what the vector buys beyond extensibility:
   * "at 320%, of which 78% is analytics reads" is a finding that points at a
   * fix. A scalar can never produce it.
   */
  byClass?: Record<string, { offeredRps: number; servedRps: number; errorRate: number }>;
  utilisation: number; // >1 means saturated
  queueDepth: number;
  latencyMs: number;
  errorRate: number;
  status: NodeStatus;

  /**
   * What `utilisation` would be if the key were distributed evenly. Absent
   * unless the component is sharded.
   *
   * The COUNTERFACTUAL, not the hot shard's own figure. That was the previous
   * field, `hottestShardUtilisation`, and it was algebraically `utilisation` —
   * `effectiveRps` already divides capacity by `shardCount × hottestShardShare`,
   * so dividing offered load by it and computing the hot shard's own load
   * against a single shard's capacity are the same expression. The two agreed
   * to 1.1e-16, which is float noise, not a second measurement.
   *
   * A rule matching that was matching `utilisation` under another name, and the
   * proxy problem `NodePredicate` warns about was still there. This is a
   * genuinely different number: the gap between the two IS the skew penalty, so
   * "187% now, 47% if the key were even" is expressible, and a rule can require
   * that gap to be wide rather than merely require the store to be busy.
   */
  evenlyDistributedUtilisation?: number;

  /**
   * How many times over an even key would out-serve this one —
   * `utilisation / evenlyDistributedUtilisation`, precomputed. Absent unless
   * the component is sharded; `1` when the key is even.
   *
   * The RATIO of the two fields above, as its own field, because the matcher
   * deliberately has no arithmetic: a rule wanting "over its ceiling AND skew
   * is most of why" needs the gap to be wide RELATIVE to the load, and two
   * absolute bounds cannot say that once the store is overloaded even on the
   * counterfactual — `evenlyDistributedUtilisation: { lt: 1 }` goes quiet at
   * exactly the loads where the skew is doing the most damage.
   */
  skewPenalty?: number;

  /**
   * The solver's working, not just its answer. Feeds "why is this 320%?"
   * in the inspector.
   *
   * Emit this from day one. Retrofitting means re-running instrumented,
   * and by then the solver has grown enough branches that the trace and
   * the computation drift apart.
   */
  trace?: Derivation;
}

export interface Derivation {
  /**
   * The solver's working, shown to the user — an equation, with an `=`, and
   * never evaluated. Distinct from anything the registry might one day
   * evaluate; see the `NumericValue` note above.
   *
   * e.g. "utilisation = offered / (replicas × rpsPerReplica)"
   */
  equation: string;
  /** Named inputs, in the order they appear in the equation. */
  terms: { label: string; value: number; unit?: Unit; fromEdge?: string }[];
  result: number;
  /** Upstream edges contributing load, largest first. Clickable in the UI. */
  contributors?: { edgeId: string; classId?: string; rps: number; sharePct: number }[];
}

export interface EdgeState {
  attemptedRps: number; // includes retries
  baseRps: number; // excludes retries
  byClass?: Record<string, { attemptedRps: number; baseRps: number }>;
  amplification: number; // attempted / base — the retry-storm number
  timeoutRate: number;
  breakerOpen: boolean;
}

/**
 * What a finding is about, tagged with which side of the graph it lives on.
 *
 * A bare id cannot say. `solve.retry-storm` names edges and
 * `solve.did-not-converge` names nodes, and with both flattened into one
 * `string[]` nothing downstream could tell them apart — so "click a finding to
 * select what it names" had to either guess or scan the scene for each id.
 * `Selection` is already split by kind for the same reason.
 */
export interface FindingSubject {
  kind: "node" | "edge";
  id: string;
}

/**
 * Three levels of detail, and the surface picks how far to go.
 *
 * `title` names the finding in three or four words — what a collapsed row shows
 * and what someone scanning reads. `message` is the specific claim about this
 * design. `explain` is the paragraph that teaches, shown when the user asks
 * why. `Rule` has carried all three since Phase 0; the solver's findings gained
 * a `title` when the two lists were merged, rather than leaving one side of a
 * shared shape unable to fill it in.
 */
export interface Finding {
  ruleId: string;
  severity: Severity;
  subjects: FindingSubject[];
  title: string;
  message: string;
  explain: string;
}

/** Semantic, not textual — a YAML diff is useless for comparing topologies. */
export interface SceneDiff {
  nodesAdded: string[];
  nodesRemoved: string[];
  paramsChanged: { nodeId: string; key: string; from: unknown; to: unknown }[];
  replicasChanged: { nodeId: string; from: number; to: number }[];
  edgesAdded: string[];
  edgesRemoved: string[];
  edgesChanged: { edgeId: string; patch: EdgePatch }[];
  /** Both sides solved under one pinned workload. This is the payoff. */
  impact?: {
    workload: WorkloadSpec;
    before: SolveResult["system"];
    after: SolveResult["system"];
  };
}
