import { NumericValue, Provenance } from "kzkt/primitives";
import { z } from "zod";

/**
 * The load a design is asked to carry, and the questions asked about it.
 *
 * The shape and its operations in one module. They were two files, which put
 * `WorkloadInput` next to `Scenario` purely because both were parsed from YAML.
 * That is a filing system, not a boundary: a scenario DECLARES a workload, and
 * the workload is what `solve()` consumes. Invariant 4 already says the
 * workload is not part of the design; it is not part of the scenario either.
 */

export const RequestClass = z.object({
  id: z.string(),
  label: z.string(),

  /**
   * Where this segment ENTERS the graph — any node, not just the front door.
   *
   * This is the part that's easy to miss: batch and analytics traffic almost
   * never arrives via the client. It comes from a scheduler, a worker, a
   * replication process. If load could only enter at a single entry point,
   * you couldn't express the most common third segment even after adding it.
   */
  entryNodeId: z.string(),

  /**
   * A share of `rps` (scales with the traffic slider) or an absolute rate
   * (independent of it). User read/write splits are shares; batch is absolute.
   */
  traffic: z.union([z.object({ share: z.number() }), z.object({ rps: NumericValue })]),

  /**
   * What this segment does to the data, for the archetypes whose behaviour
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

  /**
   * How big one request of this segment is.
   *
   * **The language layer's, like `label` and `color`, and not a gap in the
   * model.** Nothing below `toRequestClassEntryRates` reads it, and there is nothing
   * for it to drive: no component states a bandwidth, and `Edge.networkMs` is
   * asserted rather than derived from a size. Wiring it would need a capacity
   * field in bytes that nobody has proposed.
   *
   * Named rather than left looking inert, because a declared-and-unread field
   * is the shape `RetryPolicy.budget` had — and that one WAS a gap, wired at
   * the solver audit. This one is not the same shape: it is a fact about the
   * traffic for a user and for the language layer to use, which is why
   * `solveKey` already strips it alongside the other two.
   * scope-simulation-audit P8.
   */
  payloadBytes: NumericValue.optional(),
  /** Legend colour on the canvas. */
  color: z.string().optional(),
});
export type RequestClass = z.infer<typeof RequestClass>;
/** Resolved — `kind` is optional on the segment and absent means read. */
export type RequestClassKind = NonNullable<RequestClass["kind"]>;

export const WorkloadInput = z.object({
  /**
   * Headline user-facing traffic figure. The traffic slider multiplies this,
   * so share-based segments scale with it and absolute ones don't — which is
   * the correct behaviour: turning up user traffic doesn't speed up your
   * nightly batch job.
   */
  rps: NumericValue,

  /**
   * Traffic segments. An open set, not an enum — a scenario declares whatever
   * it needs. Two (read/write) covers most cases; the point is that a third
   * doesn't require a schema change.
   */
  requestClasses: z.array(RequestClass),

  /** Named presets the user can flip between. */
  profiles: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        rps: NumericValue,
        /**
         * Every key optional EXCEPT `id`, because an override has to name what
         * it overrides.
         *
         * `.partial()` alone made `id` optional too, and an override naming no
         * segment is meaningless in memory as well as on disk — there is no key
         * to file it under and nothing to apply it to. Phase 19
         * left the schema alone and had the WRITER refuse one, under that
         * phase's rule that anything the format wants from a type is a finding
         * rather than an edit taken mid-phase; the gate was to decide whether
         * the type should say it instead. Decided 2026-08-25: it should, and
         * the refusal it made unreachable went with it.
         */
        requestClasses: z.array(RequestClass.partial().required({ id: true })).optional(),
      }),
    )
    .optional(),

  /** What `rps` rests on, when an import wrote it. The solver never reads it. */
  provenance: Provenance.optional(),
});
export type WorkloadInput = z.infer<typeof WorkloadInput>;

/**
 * The workload a new design starts with.
 *
 * Deliberately not part of the design. Diffing two topologies under one
 * workload, and one topology under two workloads, are both first-class
 * operations, and embedding it would make each of them surgery — so it is a
 * separate pinned input to `solve()`.
 *
 * One segment rather than a read/write split, because a split nobody chose is
 * a decision disguised as a default. The point of `requestClasses` being an open
 * array is that adding the second one costs nothing when someone actually
 * wants it.
 */
export interface RequestClassEntryRate {
  requestClassId: string;
  label: string;
  /** The node this segment enters at. */
  source: string;
  rps: number;
  /**
   * Whether the traffic slider moves this segment. A share does, an absolute
   * rate does not — which the breakdown has to show, or a user watching one
   * number hold still while the others climb will read it as a bug.
   */
  scalesWithTraffic: boolean;
  /** Absent means read, the same default `toRequestClassKinds` applies. */
  kind: RequestClassKind;
}

/**
 * What each segment contributes at its entry point, at a given slider position.
 *
 * The share-versus-absolute rule lives here rather than inside the solver
 * because the reading above the canvas states the same numbers the solver
 * injects. Two copies of this would drift the moment either grew a case, and
 * the symptom would be a breakdown that does not add up to the total beside it.
 */
export function toRequestClassEntryRates(
  workload: WorkloadInput,
  trafficFactor = 1,
): readonly RequestClassEntryRate[] {
  return workload.requestClasses.map((requestClass: RequestClass) => {
    const { traffic: rate } = requestClass;
    const scalesWithTraffic = "share" in rate;

    return {
      requestClassId: requestClass.id,
      label: requestClass.label,
      source: requestClass.entryNodeId,
      rps: scalesWithTraffic ? workload.rps * rate.share * trafficFactor : rate.rps,
      scalesWithTraffic,
      kind: requestClass.kind ?? "read",
    };
  });
}

/**
 * Every declared segment's resolved kind — the one place absent-means-read is
 * decided, so the solver and the rule matcher cannot disagree about it.
 *
 * Ids and kinds rather than the segments themselves, because both consumers
 * key on `requestClassId` and handing them whole `RequestClass` objects would put
 * `label` and `color` — language-layer fields — inside the engine
 * (invariant 10).
 */
export const toRequestClassKinds = (
  workload: WorkloadInput,
): ReadonlyMap<string, RequestClassKind> =>
  new Map(workload.requestClasses.map((each) => [each.id, each.kind ?? "read"]));

/**
 * The same map, minus the segments that carry nothing.
 *
 * A segment declared at a rate of zero is a traffic class somebody has parked —
 * a real thing to author, and how you turn one on later — but it is not traffic.
 * A RULE asking what an edge carries is asking about traffic, so
 * `cache.on-write-path` fired on a cache that nothing writes through and
 * promised the user that "every one of those writes still reaches the
 * datastore behind it" when there were none. An advisory surface nagging about
 * a configuration with no consequence is the failure ADR-033 rules out
 * by name.
 *
 * The DECLARED rate, never the resolved one, and that is the whole reason this
 * takes a workload rather than a solve. A share of zero is zero at every
 * traffic factor, so the declaration answers it — where reading resolved rates
 * would silence every kind-based rule at a factor of zero, which is a slider
 * position rather than a fact about the design.
 *
 * The solver keeps `toRequestClassKinds` above, unfiltered. A zero-rate write
 * contributes zero to `writeRate` either way, so charging it changes no number,
 * and dropping it there would quietly rewrite what a design says about itself.
 */
export const toActiveRequestClassKinds = (
  workload: WorkloadInput,
): ReadonlyMap<string, RequestClassKind> =>
  new Map(
    workload.requestClasses
      .filter((each) => ("share" in each.traffic ? each.traffic.share : each.traffic.rps) > 0)
      .map((each) => [each.id, each.kind ?? "read"]),
  );

/**
 * The segments a cache cannot absorb. Empty for every workload authored before
 * `kind` existed, so the model behaves exactly as it did.
 */
export const toWriteRequestClassIds = (workload: WorkloadInput): ReadonlySet<string> =>
  new Set(
    [...toRequestClassKinds(workload)]
      .filter(([, kind]) => kind === "write")
      .map(([requestClassId]) => requestClassId),
  );

/**
 * Where traffic enters the graph — every node some segment names as its source.
 *
 * The starting set for any walk that has to begin at the top rather than
 * anywhere: the critical path is a path FROM somewhere, and "every node with no
 * inbound edge" is a different question with a different answer on a graph that
 * has cycles.
 */
export const toSourceNodeIds = (workload: WorkloadInput): ReadonlySet<string> =>
  new Set(workload.requestClasses.map((each) => each.entryNodeId));

export function buildDefaultWorkload(sourceNodeId: string): WorkloadInput {
  return {
    rps: 2000,
    requestClasses: [
      {
        id: "default",
        label: "User traffic",
        entryNodeId: sourceNodeId,
        // A share, so the traffic slider scales it. An absolute rate would be
        // right for a nightly batch and wrong for the headline figure.
        traffic: { share: 1 },
      },
    ],
  };
}

/** The workload with no entry for the source of its rate: the rate is then the user's. ADR-040 */
export const withoutRpsSource = (workload: WorkloadInput): WorkloadInput => {
  if (workload.provenance?.rps === undefined) return workload;

  const { provenance, ...unmarked } = workload;
  const kept = Object.entries(provenance).filter(([field]) => field !== "rps");

  return kept.length > 0 ? { ...unmarked, provenance: Object.fromEntries(kept) } : unmarked;
};

/** The workload at a different rate, which the user then chose. */
export const withRps = (workload: WorkloadInput, rps: number): WorkloadInput =>
  rps === workload.rps ? workload : { ...withoutRpsSource(workload), rps };

/**
 * The workload with one more class, which takes 1/(n+1) of the traffic that the n classes with a
 * share carry. Each of them keeps its ratio to the others, so the headline rate does not move
 * (A70). A class with a fixed rate does not change. With no class on a share, the new one takes
 * all of the headline rate.
 */
export const withRequestClassAdded = (
  workload: WorkloadInput,
  added: Omit<RequestClass, "traffic">,
): WorkloadInput => {
  const shares = workload.requestClasses.flatMap((segment) =>
    "share" in segment.traffic ? [segment.traffic.share] : [],
  );
  const shareTotal = shares.length === 0 ? 1 : shares.reduce((total, share) => total + share, 0);
  const keptFraction = shares.length / (shares.length + 1);
  const scaled = workload.requestClasses.map((segment) =>
    "share" in segment.traffic
      ? { ...segment, traffic: { share: segment.traffic.share * keptFraction } }
      : segment,
  );
  return {
    ...workload,
    requestClasses: [...scaled, { ...added, traffic: { share: shareTotal / (shares.length + 1) } }],
  };
};

/** A workload's read/write split, when its segments reduce to exactly that. */
export interface SimpleWorkload {
  source: string;
  /** 0 is all reads, 1 is all writes. */
  writeShare: number;
}

const FLOAT_TOLERANCE = 1e-6;

/**
 * Detected from shape rather than carried as its own field on `WorkloadInput` —
 * `requestClasses` stays the one source of truth, so a workload authored by hand as
 * two segments is exactly as "simple" as one the ratio control itself wrote.
 *
 * Matches one segment at full share (the un-split default `buildDefaultWorkload`
 * still produces) or two — one read, one write, same entry point, sharing the
 * traffic slider and summing to the whole of it. Anything else — a third
 * segment, an absolute rate, two sources, two segments of the same kind — falls
 * through to the full editor, same as it always has.
 */
export const toSimpleWorkload = (workload: WorkloadInput): SimpleWorkload | undefined => {
  const { requestClasses: segments } = workload;
  if (segments.length < 1 || segments.length > 2) return undefined;

  const source = segments[0]?.entryNodeId;
  if (source === undefined || segments.some((segment) => segment.entryNodeId !== source)) {
    return undefined;
  }

  // An absolute-rate segment yields nothing, so the count coming out is short —
  // which is how a batch job gets rejected rather than read as a missing half.
  const requestClassShares = segments.flatMap((segment) =>
    "share" in segment.traffic
      ? [{ kind: segment.kind ?? "read", share: segment.traffic.share }]
      : [],
  );
  if (requestClassShares.length !== segments.length) return undefined;

  // At most one of each kind, which rejects two reads or two writes without the
  // one- and two-segment cases needing separate arms. One segment is then the
  // degenerate pair whose other half is absent, and a missing write is a
  // `writeShare` of zero, which is what the one-read case always meant.
  const writes = requestClassShares.filter((each) => each.kind === "write");
  const reads = requestClassShares.filter((each) => each.kind === "read");
  if (writes.length > 1 || reads.length > 1) return undefined;

  const declaredShare = requestClassShares.reduce((sum, each) => sum + each.share, 0);
  if (Math.abs(declaredShare - 1) > FLOAT_TOLERANCE) return undefined;

  return { source, writeShare: writes[0]?.share ?? 0 };
};

/**
 * The two segments a read/write ratio expands into.
 *
 * Fixed ids rather than minted ones, so moving the slider back and forth is
 * idempotent — `toSimpleWorkload` reads the same pair back out — instead of
 * accumulating a fresh id on every edit the way `buildRequestClassId` does for the
 * full editor.
 */
export const readWriteRequestClassesFrom = (source: string, writeShare: number): RequestClass[] => [
  {
    id: "read",
    label: "Reads",
    entryNodeId: source,
    kind: "read",
    traffic: { share: 1 - writeShare },
  },
  {
    id: "write",
    label: "Writes",
    entryNodeId: source,
    kind: "write",
    traffic: { share: writeShare },
  },
];
