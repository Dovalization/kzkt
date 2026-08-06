import { z } from "zod";

import { NumericValue } from "@/shared/lib/primitives";

/**
 * The load a design is asked to carry, and the questions asked about it.
 *
 * The shape and its operations in one module. They were two files — the schema
 * under `engine/schema/` and the helpers beside the solver — which put
 * `WorkloadSpec` next to `Scenario` purely because both were parsed from YAML.
 * That is a filing system, not a boundary: a scenario DECLARES a workload, and
 * the workload is what `solve()` consumes. Invariant 4 already says the
 * workload is not part of the design; it is not part of the scenario either.
 */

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

/**
 * The workload a new design starts with.
 *
 * Deliberately not part of the design. Diffing two topologies under one
 * workload, and one topology under two workloads, are both first-class
 * operations, and embedding it would make each of them surgery — so it is a
 * separate pinned input to `solve()`.
 *
 * One class rather than a read/write split, because a split nobody chose is a
 * decision disguised as a default. The point of `classes` being an open array
 * is that adding the second one costs nothing when someone actually wants it.
 */
export interface ClassEntryRate {
  classId: string;
  label: string;
  /** The node this class enters at. */
  source: string;
  rps: number;
  /**
   * Whether the traffic slider moves this class. A share does, an absolute rate
   * does not — which the breakdown has to show, or a reader watching one number
   * hold still while the others climb will read it as a bug.
   */
  scalesWithTraffic: boolean;
  /** Absent means read, the same default `classKindsFrom` applies. */
  kind: TrafficClassKind;
}

/**
 * What each class contributes at its entry point, at a given slider position.
 *
 * The share-versus-absolute rule lives here rather than inside the solver
 * because the readout above the canvas states the same numbers the solver
 * injects. Two copies of this would drift the moment either grew a case, and
 * the symptom would be a breakdown that does not add up to the total beside it.
 */
export function classEntryRatesFrom(
  workload: WorkloadSpec,
  trafficFactor = 1,
): readonly ClassEntryRate[] {
  return workload.classes.map((trafficClass: TrafficClass) => {
    const { rate } = trafficClass;
    const scalesWithTraffic = "share" in rate;

    return {
      classId: trafficClass.id,
      label: trafficClass.label,
      source: trafficClass.source,
      rps: scalesWithTraffic ? workload.rps * rate.share * trafficFactor : rate.rps,
      scalesWithTraffic,
      kind: trafficClass.kind ?? "read",
    };
  });
}

/**
 * Every declared class's resolved kind — the one place absent-means-read is
 * decided, so the solver and the rule matcher cannot disagree about it.
 *
 * Ids and kinds rather than the classes themselves, because both consumers key
 * on `classId` and handing them whole `TrafficClass` objects would put `label`
 * and `color` — language-layer fields — inside the engine (invariant 10).
 */
export const classKindsFrom = (workload: WorkloadSpec): ReadonlyMap<string, TrafficClassKind> =>
  new Map(workload.classes.map((each) => [each.id, each.kind ?? "read"]));

/**
 * The classes a cache cannot absorb. Empty for every workload authored before
 * `kind` existed, so the model behaves exactly as it did.
 */
export const writeClassIdsFrom = (workload: WorkloadSpec): ReadonlySet<string> =>
  new Set(
    [...classKindsFrom(workload)]
      .filter(([, kind]) => kind === "write")
      .map(([classId]) => classId),
  );

/**
 * Where traffic enters the graph — every node some class names as its source.
 *
 * The starting set for any walk that has to begin at the top rather than
 * anywhere: the critical path is a path FROM somewhere, and "every node with no
 * inbound edge" is a different question with a different answer on a graph that
 * has cycles.
 */
export const sourceNodeIdsFrom = (workload: WorkloadSpec): ReadonlySet<string> =>
  new Set(workload.classes.map((each) => each.source));

export function createDefaultWorkload(sourceNodeId: string): WorkloadSpec {
  return {
    rps: 2000,
    classes: [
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

/** A workload's read/write split, when its classes reduce to exactly that. */
export interface SimpleWorkload {
  source: string;
  /** 0 is all reads, 1 is all writes. */
  writeShare: number;
}

export const READ_CLASS_ID = "read";
export const WRITE_CLASS_ID = "write";

const FLOAT_TOLERANCE = 1e-6;

/** Narrows a class to its share, ruling out the absolute-rate arm of `rate`. */
const shareFrom = (trafficClass: TrafficClass): number | undefined =>
  "share" in trafficClass.rate ? trafficClass.rate.share : undefined;

/**
 * Detected from shape rather than carried as its own field on `WorkloadSpec` —
 * `classes` stays the one source of truth, so a workload authored by hand as
 * two classes is exactly as "simple" as one the ratio control itself wrote.
 *
 * Matches one class at full share (the un-split default `createDefaultWorkload`
 * still produces) or two — one read, one write, same entry point, sharing the
 * traffic slider and summing to the whole of it. Anything else — a third class,
 * an absolute rate, two sources, two classes of the same kind — falls through
 * to the full editor, same as it always has.
 */
export const simpleWorkloadFrom = (workload: WorkloadSpec): SimpleWorkload | undefined => {
  const { classes } = workload;
  if (classes.length < 1 || classes.length > 2) return undefined;

  const source = classes[0]?.source;
  if (source === undefined || classes.some((each) => each.source !== source)) return undefined;

  if (classes.length === 1) {
    const [only] = classes;
    if (!only) return undefined;
    const share = shareFrom(only);
    if (share === undefined || Math.abs(share - 1) > FLOAT_TOLERANCE) return undefined;
    return { source, writeShare: (only.kind ?? "read") === "write" ? 1 : 0 };
  }

  const [first, second] = classes;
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
 * The two classes a read/write ratio expands into.
 *
 * Fixed ids rather than minted ones, so moving the slider back and forth is
 * idempotent — `simpleWorkloadFrom` reads the same pair back out — instead of
 * accumulating a fresh id on every edit the way `mintClassId` does for the
 * full editor.
 */
export const classesForRatio = (source: string, writeShare: number): TrafficClass[] => [
  { id: READ_CLASS_ID, label: "Reads", source, kind: "read", rate: { share: 1 - writeShare } },
  { id: WRITE_CLASS_ID, label: "Writes", source, kind: "write", rate: { share: writeShare } },
];
