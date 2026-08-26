import { NumericValue } from "kzkt/primitives";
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

export const TrafficSegment = z.object({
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
  source: z.string(),

  /**
   * A share of `rps` (scales with the traffic slider) or an absolute rate
   * (independent of it). User read/write splits are shares; batch is absolute.
   */
  rate: z.union([z.object({ share: z.number() }), z.object({ rps: NumericValue })]),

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

  payloadBytes: NumericValue.optional(),
  /** Legend colour on the canvas. */
  color: z.string().optional(),
});
export type TrafficSegment = z.infer<typeof TrafficSegment>;
/** Resolved — `kind` is optional on the segment and absent means read. */
export type TrafficSegmentKind = NonNullable<TrafficSegment["kind"]>;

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
  segments: z.array(TrafficSegment),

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
         * to file it under and nothing to apply it to. `docs/MILESTONE-19.md`
         * left the schema alone and had the WRITER refuse one, under that
         * phase's rule that anything the format wants from a type is a finding
         * rather than an edit taken mid-phase; the gate was to decide whether
         * the type should say it instead. Decided 2026-08-25: it should, and
         * the refusal it made unreachable went with it.
         */
        segments: z.array(TrafficSegment.partial().required({ id: true })).optional(),
      }),
    )
    .optional(),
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
 * a decision disguised as a default. The point of `segments` being an open
 * array is that adding the second one costs nothing when someone actually
 * wants it.
 */
export interface SegmentEntryRate {
  segmentId: string;
  label: string;
  /** The node this segment enters at. */
  source: string;
  rps: number;
  /**
   * Whether the traffic slider moves this segment. A share does, an absolute
   * rate does not — which the breakdown has to show, or a reader watching one
   * number hold still while the others climb will read it as a bug.
   */
  scalesWithTraffic: boolean;
  /** Absent means read, the same default `segmentKindsFrom` applies. */
  kind: TrafficSegmentKind;
}

/**
 * What each segment contributes at its entry point, at a given slider position.
 *
 * The share-versus-absolute rule lives here rather than inside the solver
 * because the readout above the canvas states the same numbers the solver
 * injects. Two copies of this would drift the moment either grew a case, and
 * the symptom would be a breakdown that does not add up to the total beside it.
 */
export function segmentEntryRatesFrom(
  workload: WorkloadInput,
  trafficFactor = 1,
): readonly SegmentEntryRate[] {
  return workload.segments.map((trafficSegment: TrafficSegment) => {
    const { rate } = trafficSegment;
    const scalesWithTraffic = "share" in rate;

    return {
      segmentId: trafficSegment.id,
      label: trafficSegment.label,
      source: trafficSegment.source,
      rps: scalesWithTraffic ? workload.rps * rate.share * trafficFactor : rate.rps,
      scalesWithTraffic,
      kind: trafficSegment.kind ?? "read",
    };
  });
}

/**
 * Every declared segment's resolved kind — the one place absent-means-read is
 * decided, so the solver and the rule matcher cannot disagree about it.
 *
 * Ids and kinds rather than the segments themselves, because both consumers
 * key on `segmentId` and handing them whole `TrafficSegment` objects would put
 * `label` and `color` — language-layer fields — inside the engine
 * (invariant 10).
 */
export const segmentKindsFrom = (
  workload: WorkloadInput,
): ReadonlyMap<string, TrafficSegmentKind> =>
  new Map(workload.segments.map((each) => [each.id, each.kind ?? "read"]));

/**
 * The segments a cache cannot absorb. Empty for every workload authored before
 * `kind` existed, so the model behaves exactly as it did.
 */
export const writeSegmentIdsFrom = (workload: WorkloadInput): ReadonlySet<string> =>
  new Set(
    [...segmentKindsFrom(workload)]
      .filter(([, kind]) => kind === "write")
      .map(([segmentId]) => segmentId),
  );

/**
 * Where traffic enters the graph — every node some segment names as its source.
 *
 * The starting set for any walk that has to begin at the top rather than
 * anywhere: the critical path is a path FROM somewhere, and "every node with no
 * inbound edge" is a different question with a different answer on a graph that
 * has cycles.
 */
export const sourceNodeIdsFrom = (workload: WorkloadInput): ReadonlySet<string> =>
  new Set(workload.segments.map((each) => each.source));

export function createDefaultWorkload(sourceNodeId: string): WorkloadInput {
  return {
    rps: 2000,
    segments: [
      {
        id: "default",
        label: "User traffic",
        source: sourceNodeId,
        // A share, so the traffic slider scales it. An absolute rate would be
        // right for a nightly batch and wrong for the headline figure.
        rate: { share: 1 },
      },
    ],
  };
}

/** A workload's read/write split, when its segments reduce to exactly that. */
export interface SimpleWorkload {
  source: string;
  /** 0 is all reads, 1 is all writes. */
  writeShare: number;
}

const READ_SEGMENT_ID = "read";
const WRITE_SEGMENT_ID = "write";

const FLOAT_TOLERANCE = 1e-6;

/** Narrows a segment to its share, ruling out the absolute-rate arm of `rate`. */
const shareFrom = (trafficSegment: TrafficSegment): number | undefined =>
  "share" in trafficSegment.rate ? trafficSegment.rate.share : undefined;

/**
 * Detected from shape rather than carried as its own field on `WorkloadInput` —
 * `segments` stays the one source of truth, so a workload authored by hand as
 * two segments is exactly as "simple" as one the ratio control itself wrote.
 *
 * Matches one segment at full share (the un-split default `createDefaultWorkload`
 * still produces) or two — one read, one write, same entry point, sharing the
 * traffic slider and summing to the whole of it. Anything else — a third
 * segment, an absolute rate, two sources, two segments of the same kind — falls
 * through to the full editor, same as it always has.
 */
export const simpleWorkloadFrom = (workload: WorkloadInput): SimpleWorkload | undefined => {
  const { segments } = workload;
  if (segments.length < 1 || segments.length > 2) return undefined;

  const source = segments[0]?.source;
  if (source === undefined || segments.some((each) => each.source !== source)) return undefined;

  if (segments.length === 1) {
    const [only] = segments;
    if (!only) return undefined;
    const share = shareFrom(only);
    if (share === undefined || Math.abs(share - 1) > FLOAT_TOLERANCE) return undefined;
    return { source, writeShare: (only.kind ?? "read") === "write" ? 1 : 0 };
  }

  const [first, second] = segments;
  if (!first || !second) return undefined;
  const firstKind = first.kind ?? "read";
  const secondKind = second.kind ?? "read";
  if (firstKind === secondKind) return undefined;

  const firstShare = shareFrom(first);
  const secondShare = shareFrom(second);
  if (firstShare === undefined || secondShare === undefined) return undefined;
  if (Math.abs(firstShare + secondShare - 1) > FLOAT_TOLERANCE) return undefined;

  return { source, writeShare: firstKind === "write" ? firstShare : secondShare };
};

/**
 * The two segments a read/write ratio expands into.
 *
 * Fixed ids rather than minted ones, so moving the slider back and forth is
 * idempotent — `simpleWorkloadFrom` reads the same pair back out — instead of
 * accumulating a fresh id on every edit the way `mintSegmentId` does for the
 * full editor.
 */
export const readWriteSegmentsFrom = (source: string, writeShare: number): TrafficSegment[] => [
  { id: READ_SEGMENT_ID, label: "Reads", source, kind: "read", rate: { share: 1 - writeShare } },
  { id: WRITE_SEGMENT_ID, label: "Writes", source, kind: "write", rate: { share: writeShare } },
];
