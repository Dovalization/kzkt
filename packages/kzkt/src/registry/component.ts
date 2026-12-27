import { NumericValue, SchemaFileBase, Unit } from "kzkt/primitives";
import { toMean } from "kzkt/simulation/solver/lognormal";
import { z } from "zod";

/**
 * Archetypes are the trick that keeps contributions data-only.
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

/** What a setting holds for: the whole node, or each of its replicas. */
export const SettingScope = z.enum(["node", "replica"]);
export type SettingScope = z.infer<typeof SettingScope>;

/**
 * Where the solver applies each field. Shards and key skew describe how the node's keys split
 * across all of its machines (`node.ts`, `sharding`); every other field is a figure of one replica,
 * which the solver multiplies by the replicas running.
 */
export const SOLVER_FIELD_SCOPE: Record<SolverField, SettingScope> = {
  replicaCapacityRps: "replica",
  serviceTimeP50Ms: "replica",
  serviceTimeP99Ms: "replica",
  concurrency: "replica",
  queueCapacity: "replica",
  errorRate: "replica",
  hitRate: "replica",
  shards: "node",
  keySkew: "node",
};

/**
 * What each solver field is actually defined on, in one place.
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
  /** The share of the traffic that all goes to one shard. The rest spreads evenly over all. */
  keySkew: { min: 0, max: 1 },
};

/**
 * Words the inspector and the palette print as they are. A backtick or a pair of asterisks reaches
 * the screen as itself, so a component is named by its title, not by its id in backticks.
 */
const ScreenText = z.string().refine((text) => !text.includes("`") && !text.includes("**"), {
  message:
    "is printed as written: a backtick or ** appears on screen. Name a component by its title",
});

const paramBase = {
  key: z.string(),
  label: z.string(),
  help: ScreenText.optional(),
  affects: z.array(SolverField).optional(),
  /**
   * What a setting that feeds no solver field holds for. A param with `affects` takes its scope
   * from those fields, so it may not state one.
   */
  scope: SettingScope.optional(),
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
     * A `share` is stored from 0 to 1 and the inspector shows it as a percent.
     * `connections`, `requests` and `jobs` name what a count counts, so the label does not.
     */
    unit: Unit.exclude(["count"]).optional(),
    min: z.number(),
    max: z.number(),
    step: z.number().optional(),
    default: z.number(),
  }),
  z.object({
    ...paramBase,
    kind: z.literal("enum"),
    options: z.array(
      z.object({ value: z.string(), label: z.string(), help: ScreenText.optional() }),
    ),
    default: z.string(),
  }),
  z.object({ ...paramBase, kind: z.literal("boolean"), default: z.boolean() }),
  z.object({
    ...paramBase,
    /** Free text. The solver and the rules never read it. No component in the corpus declares one. */
    kind: z.literal("text"),
    placeholder: z.string().optional(),
    multiline: z.boolean().optional(),
  }),
]);
export type Param = z.infer<typeof Param>;

/** What a param holds for: the scope of the fields it feeds, or the one it states. */
export const getParamScope = (spec: Param): SettingScope | undefined => {
  const [field] = spec.affects ?? [];
  return field === undefined ? spec.scope : SOLVER_FIELD_SCOPE[field];
};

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
   */
  readOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "readOn is a calendar day, as YYYY-MM-DD")
    .optional(),
  note: ScreenText.optional(),
});
export type Cited = z.infer<typeof Cited>;

/** All values are per replica. The solver multiplies by `replicas`. */
export const Baseline = z.object({
  /** Capacity. Omit for `client`. */
  replicaCapacityRps: NumericValue.optional(),
  /** Latency when comfortably below saturation. Queueing is derived, not stated. */
  serviceTimeMs: z.object({ p50: NumericValue, p99: NumericValue }).optional(),
  /**
   * What a WRITE costs instead, when it is not what a read costs.
   */
  writeServiceTimeMs: z.object({ p50: NumericValue, p99: NumericValue }).optional(),
  /**
   * Max in-flight requests. Bounded concurrency is where backpressure comes from.
   */
  concurrency: NumericValue.optional(),

  /**
   * How many requests this component genuinely serves AT ONCE — the width of
   * the resource that actually queues.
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
   * meant to be read as a price. `solve()` totals it into `system.costUnits`.
   * Omit for `client`: nothing is provisioned for a traffic source.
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
      /** The share of the traffic that all goes to one shard (0–1). The rest spreads evenly over all. */
      keySkew: NumericValue.optional(),
    })
    .optional(),
});
export type Baseline = z.infer<typeof Baseline>;

/**
 * Capacity fields that state a number a contributor could have got wrong, and
 * therefore have to carry a confidence tier. Structural fields (`sharding`,
 * `shedAbove`) describe configuration rather than measured behaviour.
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
   */
  category: z.enum(["external", "networking", "compute", "storage", "messaging"]),
  /** The inspector offers a node of this component a rate limit (`NodeInstance.rateLimitRps`). */
  canStateRateLimit: z.boolean().optional(),
  /**
   * The team cannot change how many of this run: a client is a crowd, and a third-party API is
   * somebody else's fleet. The board offers no replica stepper and the inspector no scaler.
   */
  fixedReplicas: z.boolean().optional(),
  summary: ScreenText,

  /**
   * What this component does NOT do. Rendered in the inspector.
   *
   * Stolen shamelessly, because it's the cheapest known defence against
   * plausible-sounding nonsense: "It does not help writes" teaches more
   * per word than three paragraphs of what a cache is.
   */
  caveats: z.array(ScreenText).optional(),

  /**
   * The products this component stands for, by the names a team uses at work. The palette
   * matches them, so a search for "Postgres" finds the SQL Store (A41).
   */
  products: z.array(z.string()).optional(),

  /**
   * Short names and general words that find this component in the palette, beside its name and its
   * products: "pg" and "database" find the SQL store. The palette matches each as a whole word, and
   * of two components that list the same term, the one that lists it earlier comes first.
   */
  searchTerms: z.array(z.string()).optional(),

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

  const namedAlready = new Set(
    [component.title, ...(component.products ?? [])].map((name) => name.toLowerCase()),
  );
  (component.searchTerms ?? []).forEach((term, index) => {
    if (!namedAlready.has(term.toLowerCase())) return;
    ctx.addIssue({
      code: "custom",
      path: ["searchTerms", index],
      message: `search term "${term}" repeats the name or a product, which the palette already matches`,
    });
  });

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
   * Little's Law, as a coherence check between two fields that look independent and are not.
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

    // The inspector puts a setting in Fleet or in Performance by its scope, so every setting the
    // panel shows has exactly one, and a text param, which the panel shows as a note, has none.
    const [firstField] = affects;
    const isMixedScope =
      firstField !== undefined &&
      affects.some((field) => SOLVER_FIELD_SCOPE[field] !== SOLVER_FIELD_SCOPE[firstField]);
    if (isMixedScope) {
      ctx.addIssue({
        code: "custom",
        path: ["params", index, "affects"],
        message: `param "${spec.key}" affects fields of the whole node and of each replica — one setting holds for one of them`,
      });
    }
    const hasRedundantScope =
      spec.scope !== undefined && (affects.length > 0 || spec.kind === "text");
    if (hasRedundantScope) {
      ctx.addIssue({
        code: "custom",
        path: ["params", index, "scope"],
        message:
          spec.kind === "text"
            ? `param "${spec.key}" is a note, which holds for nothing — remove its scope`
            : `param "${spec.key}" takes its scope from the fields it affects — remove its scope`,
      });
    }
    const isMissingScope = spec.scope === undefined && affects.length === 0 && spec.kind !== "text";
    if (isMissingScope) {
      ctx.addIssue({
        code: "custom",
        path: ["params", index, "scope"],
        message: `param "${spec.key}" affects no solver field, so it states its scope: node or replica`,
      });
    }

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

    affects.forEach((field) => {
      const domain = SOLVER_FIELD_DOMAIN[field];
      const isShareField = domain.min === 0 && domain.max === 1;
      if (!isShareField || spec.unit === "share") return;

      ctx.addIssue({
        code: "custom",
        path: ["params", index, "unit"],
        message: `param "${spec.key}" affects "${field}", a share from 0 to 1, so it needs \`unit: share\` — the frame shows a share as a percent, and a person types it as one`,
      });
    });
  });
});
export type ComponentDefinition = z.infer<typeof ComponentDefinition>;

/** What the palette and the inspector call each category, in the order they list them. */
export const CATEGORY_LABELS = {
  external: "External",
  networking: "Networking",
  compute: "Compute",
  storage: "Storage",
  messaging: "Messaging",
} as const satisfies Record<ComponentDefinition["category"], string>;

/** The words that found a category before it had its present label. The palette search still reads them. */
export const CATEGORY_SEARCH_ALIASES = {
  external: "",
  networking: "traffic edge",
  compute: "",
  storage: "",
  messaging: "async",
} as const satisfies Record<ComponentDefinition["category"], string>;

/** The categories in the order the palette and the component field list them. */
export const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS) as ComponentDefinition["category"][];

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
