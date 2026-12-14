import { NumericValue, SchemaFileBase, Unit } from "kzkt/primitives";
import { toMean } from "kzkt/simulation/solver/lognormal";
import { z } from "zod";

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
  "proxy", // LB / gateway / WAF — forwards, cheap, can shed
  "service", // app server / worker / auth — does work, has concurrency
  "datastore", // SQL / NoSQL / object store — capacity, optional sharding
  "cache", // hit rate, TTL, absorbs reads only — Memcached, Varnish, a CDN
  "queue", // bounded buffer, decouples, produces backpressure
  "stream", // pub/sub — fans one message out to N consumers
]);
export type Archetype = z.infer<typeof Archetype>;

export const Port = z.object({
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
export type Port = z.infer<typeof Port>;

// ── Params ────────────────────────────────────────────────────

/**
 * `affects` declares which solver inputs a param feeds. Params that
 * affect nothing are annotation only — still useful (the LLM reads them,
 * the user reasons with them) but they never silently change the numbers.
 * Being explicit here is what keeps the sim honest.
 */
export const SolverField = z.enum([
  "replicaCapacityRps",
  "serviceTimeP50Ms",
  "serviceTimeP99Ms",
  "concurrency",
  "queueCapacity",
  "errorRate",
  "hitRate",
  "shards",
  "keySkew",
]);
export type SolverField = z.infer<typeof SolverField>;

/**
 * What each solver field is actually defined on, in one place.
 *
 * The unit a field is measured in used to live only in prose, and drifted:
 * `keySkew` is a FRACTION of traffic beyond an even split, and `event-stream`
 * authored it as a 1–20 ratio ("how much busier the hottest partition is").
 * Both numbers agreed with each other and both were wrong, so no check
 * comparing a param to its capacity counterpart would have caught it — the
 * component shipped serving 8% of its declared throughput.
 *
 * Two readers, and they are the two that used to disagree: `ComponentDefinition`'s
 * `superRefine` rejects a param whose range leaves the domain, and
 * `withSolverDefaults` clamps to it so the arithmetic downstream can just be
 * arithmetic. Sharing a source is the point — the clamp knew `keySkew` was a
 * fraction and the registry did not, and nothing compared them.
 *
 * The inspector is a third beneficiary but NOT a reader: `param-field.tsx`
 * clamps to the param's own `[min, max]`, which is the tighter bound, and the
 * check above is what guarantees that range sits inside the domain. So the UI
 * inherits the property through the check rather than by consulting this.
 *
 * `shedAbove` and `costUnits` are absent because no `SolverField` maps to
 * them — they are registry facts with no param, so there is no user-supplied
 * value for a domain to defend against.
 */
export const SOLVER_FIELD_DOMAIN: Record<SolverField, { min: number; max: number }> = {
  replicaCapacityRps: { min: 0, max: Infinity },
  serviceTimeP50Ms: { min: 0, max: Infinity },
  serviceTimeP99Ms: { min: 0, max: Infinity },
  concurrency: { min: 0, max: Infinity },
  queueCapacity: { min: 0, max: Infinity },
  /** A rate, not a percentage. */
  errorRate: { min: 0, max: 1 },
  hitRate: { min: 0, max: 1 },
  /** One shard is unsharded; zero shards is not a thing. */
  shards: { min: 1, max: Infinity },
  /** Share of traffic on the hottest shard BEYOND an even split. Not a ratio. */
  keySkew: { min: 0, max: 1 },
};

const paramBase = {
  key: z.string(),
  label: z.string(),
  help: z.string().optional(),
  affects: z.array(SolverField).optional(),
};

export const Param = z.discriminatedUnion("kind", [
  z.object({
    ...paramBase,
    kind: z.literal("number"),
    /**
     * A suffix the inspector prints inside the field. `count` is excluded
     * rather than merely unmapped: "12 count" beside a label already reading
     * "Partitions" is worse than no suffix, so a unit that would render
     * nothing should not be declarable. It stays in the shared `Unit` enum
     * because `Derivation.terms` uses it, where a bare number does want naming.
     */
    unit: Unit.exclude(["count", "share"]).optional(),
    min: z.number(),
    max: z.number(),
    step: z.number().optional(),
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
export type Param = z.infer<typeof Param>;

// ── Capacity ──────────────────────────────────────────────────

/**
 * How much a number should be trusted.
 *
 * The point of this is less user-facing trust than **contribution review**: a PR
 * containing `replicaCapacityRps: 40000` is unreviewable on its own. A tier makes it
 * arguable. Without one you either accept everything and the registry becomes
 * unreliable, or accept nothing and the openness is theatre.
 *
 * A tier is also more honest than a citation alone — someone who has run Redis for
 * five years can tag `rule-of-thumb` truthfully without hunting for a link, and
 * that's worth more than a stale benchmark URL presented authoritatively.
 */
export const ConfidenceTier = z.enum([
  "benchmarked", // measured, reproducible, ideally linked
  "vendor-claim", // the vendor says so
  "rule-of-thumb", // practitioner experience
  "estimate", // someone's best guess, honestly labelled
]);
export type ConfidenceTier = z.infer<typeof ConfidenceTier>;

export const Cited = z.object({
  tier: ConfidenceTier,
  url: z.string().optional(),
  /**
   * The day the `url` was read, as `YYYY-MM-DD`.
   *
   * Required whenever there IS a url, and the check below enforces it. A
   * citation to a page is a claim about what that page said, and a page is not
   * a fixed thing: a price is revised, an instance class is retired, a default
   * is changed. Without the date the user cannot tell a figure confirmed this
   * week from one confirmed before the product existed, and a stale citation
   * presented authoritatively is worse than the honest `rule-of-thumb` this
   * type's own docblock says it would be replacing.
   *
   * Absent for the tiers that cite nothing, which is most of them — a
   * practitioner tagging `rule-of-thumb` has no page to date, and demanding one
   * is exactly the friction that comment warns against.
   */
  readOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "readOn is a calendar day, as YYYY-MM-DD")
    .optional(),
  note: z.string().optional(),
});
export type Cited = z.infer<typeof Cited>;

/** All values are per replica. The solver multiplies by `replicas`. */
export const Baseline = z.object({
  /** Capacity. Omit for `client`. */
  replicaCapacityRps: NumericValue.optional(),
  /** Latency when comfortably below saturation. Queueing is derived, not stated. */
  serviceTimeMs: z.object({ p50: NumericValue, p99: NumericValue }).optional(),
  /**
   * What a WRITE costs instead, when it is not what a read costs — true of
   * most stores and inexpressible until now.
   *
   * **A kind, never a request class id.** `RequestClass.kind` is closed at
   * `read | write` and absent means read, so `serviceTimeMs` above IS the read
   * figure and this is the only other thing a component can say. Keying on an
   * id was never an option: an id is an open set a design invents, and a
   * component in the registry cannot know whether this design calls its writes
   * `orders` or `events` — the reason `cache.on-write-path` keys on kind too.
   *
   * Sparse, and it has to be: absent means a write costs a read, which is what
   * every component said before this existed and still says until it declares
   * otherwise. Nothing in the corpus moves by the field existing.
   *
   * **What this does NOT reach**, and it is the larger half: two request classes of
   * the same KIND cannot differ. An analytics query and a user request are both
   * reads, so "the reporting job costs a hundred times a page view" — one of
   * the most common ways a production database dies — still cannot be said.
   * That wants a per-DESIGN override keyed on request class id, which is a different
   * feature with a different home.
   */
  writeServiceTimeMs: z.object({ p50: NumericValue, p99: NumericValue }).optional(),
  /**
   * Max in-flight requests. Bounded concurrency is where backpressure comes from.
   *
   * **Not a second statement of `replicaCapacityRps`, and it will not agree with
   * one.** Little's Law turns this into a rate — `concurrency ÷ serviceTimeMs`
   * — and across this registry that rate runs 3× to 8000× above the declared
   * throughput. That is the expected signature rather than a contradiction: a
   * component runs out of CPU long before it runs out of slots, so the resource
   * ceiling binds and the slot ceiling sits well above it, doing nothing until
   * the node is STUCK — holding requests that are waiting on something
   * downstream. `toStatus` is where that pays off, reporting `queueing` on a
   * node with throughput headroom and no free slots.
   *
   * `rateFromConcurrency` is the one place the rate is used, and it is a
   * fallback: it fires only for a component that declares no `replicaCapacityRps`,
   * which is `realtime-server` alone, where the ceiling genuinely is how many
   * connections are held and for how long.
   */
  concurrency: NumericValue.optional(),

  /**
   * How many requests this component genuinely serves AT ONCE — the width of
   * the resource that actually queues.
   *
   * **Absent is the normal case and means "all of it".** `replicaCapacityRps ×` the
   * mean service time is how many requests a replica holds when it saturates,
   * by Little's Law, so absent this field that count IS the parallelism and the
   * whole of `serviceTimeMs` is treated as time spent on the contended resource.
   * That is right for anything whose declared latency is its own work.
   *
   * It is wrong where a component's latency is mostly NOT its own work, and
   * Redis is the case that forced this. `cache` declares 50,000 rps at a
   * 1ms p50, implying 50 in flight — and all 50 really are in flight, but Redis
   * executes commands on ONE thread. At 50,000 rps a command takes 20µs, so 20µs
   * of that millisecond queues behind a single server and the other 980µs is a
   * network round trip that queues behind nothing.
   *
   * Declaring `parallelServers: 1` says exactly that, and the split follows
   * without a second field: the serialising share is
   * `parallelServers ÷ (replicaCapacityRps × p50)`, and congestion applies to that
   * share alone. Neither reading is right on its own — treating the whole
   * millisecond as single-server overstates Redis tenfold, and treating it as
   * 50-way parallel says it never queues at all.
   *
   * A count of threads, event loops, or connections — not a slot ceiling.
   * `concurrency` is how many requests may be ADMITTED and sits far above this.
   */
  parallelServers: NumericValue.optional(),

  /** Bounded queue in front of the component. Overflow → rejection, not infinite wait. */
  queueCapacity: NumericValue.optional(),
  /** Utilisation at which it begins shedding rather than queueing (0–1). */
  shedAbove: NumericValue.optional(),
  /** Failure rate under no load at all. Nothing is perfect. */
  baseErrorRate: NumericValue.optional(),

  /**
   * Dimensionless weight, per replica, comparable across components but not
   * meant to be read as a price. `solve()` totals it into `system.costUnits`;
   * one user-set rate converts that to a currency at the grading boundary
   * (`scenario/objective.ts`), which is the one place a dollar figure is allowed to
   * appear. Omit for `client` — nothing is provisioned for a traffic source.
   *
   * Phase 5 has the reasoning: pricing each component carries
   * the same uncertainty as one rate on a total, but spreads the audit across
   * seven numbers instead of one.
   */
  costUnits: NumericValue.optional(),

  /**
   * Confidence per capacity field, keyed by field name (`"replicaCapacityRps"`, …).
   * Scoped to capacity only — confidence is meaningless for an eviction policy.
   *
   * Coverage cannot be expressed in the shape, so it is enforced as a check on
   * `ComponentDefinition` below. The key is left open here so that check can report a
   * misspelled field itself, with a message better than "unrecognised key".
   */
  confidence: z.record(z.string(), Cited).optional(),

  /** cache archetype only */
  hitRate: NumericValue.optional(),
  /** datastore archetype only */
  sharding: z
    .object({
      shards: NumericValue,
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
export type Baseline = z.infer<typeof Baseline>;

/**
 * Capacity fields that state a number a contributor could have got wrong, and
 * therefore have to carry a confidence tier. Structural fields (`sharding`,
 * `shedAbove`) describe configuration rather than measured behaviour.
 *
 * **`queueCapacity` was added 2026-09-01, and it should have been here from the
 * start.** It is the number that governs what the board shows at SATURATION —
 * `walkNode` caps latency at `serviceP99 + queueCapacity × 1000 / replicaCapacityRps`,
 * and that plateau takes over from the congestion curve the moment a node
 * sheds — its `shedAbove`, 0.9 to 0.99 across the corpus — on every component a
 * scenario stresses. So past the point the whole product is about, `queueCapacity`
 * is the model, and eleven of fourteen components declared one with no
 * justification at all. (It took over at about 0.7 to 0.85 while congestion was
 * `1/(1−ρ)`; where it takes over now is itself under review —
 * scope-simulation-audit §2.)
 */
const CITED_BASELINE_FIELDS = [
  "replicaCapacityRps",
  "serviceTimeMs",
  "writeServiceTimeMs",
  "queueCapacity",
  "parallelServers",
  "hitRate",
  "costUnits",
] as const;

/**
 * Where each solver field's value sits on a `Baseline`, for reading.
 *
 * Checking a param's range against its field's domain guards one side of the
 * bridge. This guards the other: the capacity value that param overrides is
 * authored in the same units and can be wrong the same way. `keySkew` was wrong
 * on BOTH sides — a 1–20 param range and `sharding.keySkew: 1` — and only the
 * param half would have been caught.
 *
 * Left unchecked, an out-of-domain capacity value does not fail; it is silently
 * corrected by `withSolverDefaults`. A cache authored `hitRate: 5` by someone
 * thinking in percent clamps to `1` and absorbs every read, with the store
 * behind it seeing nothing and no error anywhere.
 *
 * Five of the nine do not map by name — `errorRate` lives at `baseErrorRate`,
 * the two sharding fields are nested, and the two service-time fields are two
 * quantiles of one pair — which is why the paths are spelled out rather than
 * derived. The write-side twin is `applyField` in `simulation/solver/node.ts`;
 * both are exhaustive over `SolverField`, so a tenth field fails to compile in
 * both places.
 */
const baselineReadersByField: Record<
  SolverField,
  (baseline: Baseline) => { path: string[]; value: number | undefined }[]
> = {
  replicaCapacityRps: (baseline) => [
    { path: ["replicaCapacityRps"], value: baseline.replicaCapacityRps },
  ],
  /*
   * Both paths, because a stated p50 moves both: with no p99 override the tail
   * is scaled to keep the registry's own ratio, so an out-of-domain p99 reaches
   * the solver through a design that never mentioned it.
   */
  serviceTimeP50Ms: (baseline) => [
    { path: ["serviceTimeMs", "p50"], value: baseline.serviceTimeMs?.p50 },
    { path: ["serviceTimeMs", "p99"], value: baseline.serviceTimeMs?.p99 },
  ],
  serviceTimeP99Ms: (baseline) => [
    { path: ["serviceTimeMs", "p99"], value: baseline.serviceTimeMs?.p99 },
  ],
  concurrency: (baseline) => [{ path: ["concurrency"], value: baseline.concurrency }],
  queueCapacity: (baseline) => [{ path: ["queueCapacity"], value: baseline.queueCapacity }],
  errorRate: (baseline) => [{ path: ["baseErrorRate"], value: baseline.baseErrorRate }],
  hitRate: (baseline) => [{ path: ["hitRate"], value: baseline.hitRate }],
  shards: (baseline) => [{ path: ["sharding", "shards"], value: baseline.sharding?.shards }],
  keySkew: (baseline) => [{ path: ["sharding", "keySkew"], value: baseline.sharding?.keySkew }],
};

/**
 * Which `confidence` entry describes a solver field's registry value.
 *
 * `confidence` is keyed by the capacity field a figure is authored on, and a
 * solver field is not always that name: the two service-time quantiles are two
 * halves of ONE cited pair, and `errorRate` lives at `baseErrorRate` — the same
 * five mismatches `baselineReadersByField` spells out above, for the same
 * reason.
 *
 * `undefined` is an answer rather than a gap. The sharding fields are
 * structural, deliberately outside `CITED_BASELINE_FIELDS`, and carry no tier
 * at all — so a user asking how good a shard count is gets nothing, which is
 * correct: it is the user's topology, not our estimate of a machine.
 *
 * Exhaustive over `SolverField`, so a tenth field fails to compile here as it
 * does in the two maps above.
 */
export const CONFIDENCE_KEY: Record<SolverField, string | undefined> = {
  replicaCapacityRps: "replicaCapacityRps",
  serviceTimeP50Ms: "serviceTimeMs",
  serviceTimeP99Ms: "serviceTimeMs",
  concurrency: "concurrency",
  queueCapacity: "queueCapacity",
  errorRate: "baseErrorRate",
  hitRate: "hitRate",
  shards: undefined,
  keySkew: undefined,
};

export const componentDefBase = SchemaFileBase.extend({
  schema: z.literal("kzkt/component@1"),
  /** Stable id used by designs: "nosql-store", "cache". */
  id: z.string(),
  title: z.string(),
  archetype: Archetype,
  /**
   * What KIND of thing this is, which is what the board colours a crest by.
   *
   * **An enum rather than a free string as of 2026-09-08**, and it cost no registry
   * edit: all nineteen components already declared exactly these four. The board draws
   * one hue per category, so a typo used to become a component with no colour and no
   * complaint — which is the failure this schema exists to turn into a load error a
   * contributor sees.
   *
   * The archetype cannot answer this, which is why the field is not derived:
   * `cache` is `storage` and `cdn` is `traffic-edge`. Four rather than
   * fifteen because category is what predicts BEHAVIOUR, and that is what a glance
   * should get. UI Section 2.
   *
   * This docstring said "Messaging" until the enum was written, and no component has
   * ever declared it — three declare `async`. A comment listing values nothing uses is
   * how a fifth category gets added by someone copying the docstring.
   */
  category: z.enum(["traffic-edge", "compute", "storage", "async"]),
  /** The inspector offers a node of this component a rate limit (`NodeInstance.rateLimitRps`). */
  canStateRateLimit: z.boolean().optional(),
  /**
   * The team cannot change how many of this run: a client is a crowd, and a third-party API is
   * somebody else's fleet. The board offers no replica stepper and the inspector no scaler.
   */
  fixedReplicas: z.boolean().optional(),
  summary: z.string(),

  /**
   * What this component does NOT do. Rendered in the inspector.
   *
   * Stolen shamelessly, because it's the cheapest known defence against
   * plausible-sounding nonsense: "It does NOT help writes" teaches more
   * per word than three paragraphs of what a cache is.
   */
  caveats: z.array(z.string()).optional(),

  /**
   * The products this component stands for, by the names a team uses at work. The palette
   * matches them, so a search for "Postgres" finds the SQL Store (A41).
   */
  products: z.array(z.string()).optional(),

  icon: z.string().optional(),

  /**
   * REQUIRED. Ports are load-bearing UI, not just validation: drag-from-port
   * is the primary way nodes get added, and `accepts` is what filters the
   * insertion menu. A component without ports degrades that menu to the full
   * catalogue.
   */
  ports: z.object({ in: z.array(Port).optional(), out: z.array(Port).optional() }),
  /**
   * What an edge ARRIVING here starts as, when a person draws one rather than
   * setting it. Absent means `sync`, which is what every edge has always been.
   *
   * The target decides rather than the source, because the mode is a fact about
   * the callee: publishing to a queue is fire-and-forget whoever publishes, and
   * a held connection is held whoever opened it. It also matches the gesture —
   * you drag out of a node, pick the thing to connect to, and what you picked
   * is what sets it.
   *
   * A default rather than a constraint. `mode` stays editable on every edge and
   * a rule, not the schema, is what argues with a questionable one (invariant
   * 7). This only decides which way the first guess falls.
   */
  inboundEdgeMode: z.enum(["sync", "async"]).optional(),
  params: z.array(Param),
  baseline: Baseline,
});

/**
 * The registry as a design carries it: only the components that design uses,
 * and only the fields the solver reads off them.
 *
 * Lives here rather than with the share bundle that first needed it. It is a
 * projection of `ComponentDefinition`, and the solve cache key already keys on one —
 * a type the engine reads should not come from an export format that is still
 * unbuilt.
 */
export const RegistrySnapshot = z.record(
  z.string(),
  componentDefBase.pick({ id: true, title: true, archetype: true, baseline: true, params: true }),
);
export type RegistrySnapshot = z.infer<typeof RegistrySnapshot>;

/**
 * The registry validator, as a schema check rather than a separate CI script.
 *
 * Two directions, because only one of them was ever checked and the other is
 * the one that fails silently: a `confidence` entry for a field the component
 * doesn't set is a typo that looks like diligence.
 */
export const ComponentDefinition = componentDefBase.superRefine((component, ctx) => {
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

  const cited = component.baseline.confidence ?? {};

  CITED_BASELINE_FIELDS.filter(
    (field) => component.baseline[field] !== undefined && cited[field] === undefined,
  ).forEach((field) =>
    ctx.addIssue({
      code: "custom",
      path: ["baseline", "confidence", field],
      message: `baseline.${field} states a number but cites no confidence tier`,
    }),
  );

  const statedBaselineFields = new Set(
    Object.entries(component.baseline)
      .filter(([key, value]) => key !== "confidence" && value !== undefined)
      .map(([key]) => key),
  );

  Object.keys(cited)
    .filter((field) => !statedBaselineFields.has(field))
    .forEach((field) =>
      ctx.addIssue({
        code: "custom",
        path: ["baseline", "confidence", field],
        message: `cites a confidence tier for baseline.${field}, which this component does not set`,
      }),
    );

  // A page is not a fixed thing, so a link without a read date is a claim
  // nobody can audit — see `Cited.readOn`.
  Object.entries(cited)
    .filter(([, entry]) => entry.url !== undefined && entry.readOn === undefined)
    .forEach(([field]) =>
      ctx.addIssue({
        code: "custom",
        path: ["baseline", "confidence", field, "readOn"],
        message: `cites a url for baseline.${field} without the day it was read`,
      }),
    );

  /*
   * A tail below its own median is not a distribution — `toSigma` returns a
   * negative sigma for it, and the walk fits a curve that narrows as it goes
   * out. `resolveServiceTime` clamps a design that states such a pair, because
   * a design is always simulable (invariant 6); a COMPONENT is a file somebody
   * is editing, so it fails here where they can see it.
   */
  const serviceTime = component.baseline.serviceTimeMs;
  if (serviceTime && serviceTime.p99 < serviceTime.p50) {
    ctx.addIssue({
      code: "custom",
      path: ["baseline", "serviceTimeMs", "p99"],
      message: `p99 is ${String(serviceTime.p99)}ms and p50 is ${String(serviceTime.p50)}ms — a tail cannot sit below its own median`,
    });
  }

  const writeServiceTime = component.baseline.writeServiceTimeMs;
  if (writeServiceTime && writeServiceTime.p99 < writeServiceTime.p50) {
    ctx.addIssue({
      code: "custom",
      path: ["baseline", "writeServiceTimeMs", "p99"],
      message: `write p99 is ${String(writeServiceTime.p99)}ms and write p50 is ${String(writeServiceTime.p50)}ms — a tail cannot sit below its own median`,
    });
  }

  /*
   * Little's Law, as a coherence check between two fields that look
   * independent and are not.
   *
   * To sustain `replicaCapacityRps` at its mean service time, a replica has to hold
   * `rps × mean` requests at once. Declare fewer slots than that and the stated
   * throughput is unreachable by the component's own arithmetic — and the
   * symptom is not an error but a NODE THAT LOOKS WRONG: `inFlightRatio`
   * crosses one while utilisation is still moderate, so the board reports
   * `queueing` at half load and the user believes it.
   *
   * Found by proposing exactly that. `search-index` was going to drop from
   * 128 to 25 on the grounds that Elasticsearch sizes its search pool at about
   * 25 — which would have put the floor at 40 above a ceiling of 25, and made
   * the fixture report `queueing` at 46% utilisation. Every shipped component
   * clears this with 2.1× to 129× to spare; what it defends against is the next
   * plausible-sounding number.
   */
  const rate = component.baseline.replicaCapacityRps;
  const median = component.baseline.serviceTimeMs?.p50;
  const tail = component.baseline.serviceTimeMs?.p99;
  const slots = component.baseline.concurrency;
  const meanMs =
    median !== undefined && tail !== undefined && median > 0 ? toMean(median, tail) : undefined;
  if (rate !== undefined && meanMs !== undefined && slots !== undefined) {
    const needed = (rate * meanMs) / 1000;
    if (slots < needed) {
      ctx.addIssue({
        code: "custom",
        path: ["baseline", "concurrency"],
        message: `${String(slots)} slots cannot sustain ${String(rate)} rps at a mean of ${meanMs.toFixed(1)}ms — Little's Law needs ${needed.toFixed(1)}. Either the throughput is too high for this concurrency, or the concurrency is too low for that throughput.`,
      });
    }
  }

  /*
   * The same law for a write. A write holds a slot for its own mean time, and
   * the solver charges it as `write p50 ÷ read p50` reads, so a replica that
   * takes nothing but writes saturates at `replicaCapacityRps` over that ratio and
   * holds `rate ÷ ratio × write mean` requests at once. Fewer slots than that
   * and the stated write capacity is unreachable by the component's own
   * arithmetic, which reads as `queueing` at a moderate write load.
   */
  const writeMeanMs =
    writeServiceTime && writeServiceTime.p50 > 0
      ? toMean(writeServiceTime.p50, writeServiceTime.p99)
      : undefined;
  const hasWriteCapacityToCheck =
    rate !== undefined &&
    median !== undefined &&
    median > 0 &&
    writeServiceTime !== undefined &&
    writeMeanMs !== undefined &&
    slots !== undefined;
  if (hasWriteCapacityToCheck) {
    const writeRate = rate / (writeServiceTime.p50 / median);
    const neededForWrites = (writeRate * writeMeanMs) / 1000;
    if (slots < neededForWrites) {
      ctx.addIssue({
        code: "custom",
        path: ["baseline", "concurrency"],
        message: `${String(slots)} slots cannot sustain ${writeRate.toFixed(0)} writes per second at a write mean of ${writeMeanMs.toFixed(1)}ms — Little's Law needs ${neededForWrites.toFixed(1)}. Either the write time is too long for this concurrency, or the concurrency is too low.`,
      });
    }
  }

  /*
   * The other side of the same law, and the one `parallelServers` can break.
   *
   * `rps × mean` is how many requests a replica holds at saturation, so it is
   * also the MOST servers that can be busy at once. Declaring more than that
   * asserts servers that are idle at the component's own stated capacity, which
   * is not a configuration anyone has — it is an arithmetic mistake, and a
   * silent one: the serialising share would exceed 1 and congestion would be
   * applied to more service time than exists.
   *
   * Equal is the ordinary case rather than the boundary, because equal is what
   * absent means. This fires only on a component that declares the field and
   * gets it wrong upward.
   */
  const servers = component.baseline.parallelServers;
  if (rate !== undefined && meanMs !== undefined && servers !== undefined) {
    const inFlightAtCapacity = (rate * meanMs) / 1000;
    if (servers > inFlightAtCapacity) {
      ctx.addIssue({
        code: "custom",
        path: ["baseline", "parallelServers"],
        message: `${String(servers)} parallel servers cannot all be busy at ${String(rate)} rps and a mean of ${meanMs.toFixed(1)}ms — Little's Law holds ${inFlightAtCapacity.toFixed(1)} in flight at capacity, so this many servers cannot be saturated by this component's own throughput.`,
      });
    }
  }

  SolverField.options.forEach((field) => {
    const { min, max } = SOLVER_FIELD_DOMAIN[field];

    baselineReadersByField[field](component.baseline).forEach(({ path, value }) => {
      if (value === undefined || (value >= min && value <= max)) return;

      ctx.addIssue({
        code: "custom",
        path: ["baseline", ...path],
        message: `baseline.${path.join(".")} is ${String(value)}, outside the [${String(min)}, ${String(max)}] "${field}" is defined on — the solver clamps to its own domain, so this number is not the one that would be used`,
      });
    });
  });

  component.params.forEach((spec, index) => {
    const affects = spec.affects ?? [];

    // `affects` sits on `paramBase`, so the schema accepts it on all four
    // kinds while `buildDeclaredOverrides` honours it on exactly one. Declaring it
    // anywhere else is inert, and inert is the failure nobody notices.
    if (affects.length > 0 && spec.kind !== "number") {
      ctx.addIssue({
        code: "custom",
        path: ["params", index, "affects"],
        message: `param "${spec.key}" is a ${spec.kind} param declaring affects — only a number param reaches the solver`,
      });
      return;
    }

    if (spec.kind !== "number") return;

    affects.forEach((field) => {
      const shipped = baselineReadersByField[field](component.baseline)[0]?.value;
      if (shipped === undefined || shipped === spec.default) return;

      ctx.addIssue({
        code: "custom",
        path: ["params", index, "default"],
        message: `param "${spec.key}" defaults to ${String(spec.default)} but the capacity it affects is ${String(shipped)} — an empty field shows the default, so it must be the figure the solver uses`,
      });
    });

    affects.forEach((field) => {
      const domain = SOLVER_FIELD_DOMAIN[field];
      if (spec.min >= domain.min && spec.max <= domain.max) return;

      ctx.addIssue({
        code: "custom",
        path: ["params", index],
        message: `param "${spec.key}" ranges [${String(spec.min)}, ${String(spec.max)}] but affects "${field}", which is defined on [${String(domain.min)}, ${String(domain.max)}] — the solver clamps to its own domain, so values outside it are silently discarded`,
      });
    });
  });
});
export type ComponentDefinition = z.infer<typeof ComponentDefinition>;

/** What the palette and the inspector call each category. */
export const CATEGORY_LABELS = {
  "traffic-edge": "Traffic and edge",
  compute: "Compute",
  storage: "Storage",
  async: "Async",
} as const satisfies Record<ComponentDefinition["category"], string>;

/**
 * The param key that feeds a solver field on this component, or `undefined`. `affects` is the
 * only thing saying which key feeds which solver field.
 */
export const findParamKeyFor = (
  component: ComponentDefinition | undefined,
  field: SolverField,
): string | undefined =>
  component?.params.find((spec) => spec.kind === "number" && (spec.affects ?? []).includes(field))
    ?.key;
