import type { TrafficClass, WorkloadSpec } from "./schema";

/**
 * The workload a new design starts with.
 *
 * Deliberately not part of the scene. Diffing two topologies under one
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
}

/**
 * What each class contributes at its entry point, at a given slider position.
 *
 * The share-versus-absolute rule lives here rather than inside the solver
 * because the readout above the canvas states the same numbers the solver
 * injects. Two copies of this would drift the moment either grew a case, and
 * the symptom would be a breakdown that does not add up to the total beside it.
 */
export function classEntryRates(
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
    };
  });
}

/**
 * The classes a cache cannot absorb.
 *
 * A set of ids rather than the classes themselves, because the solver keys
 * everything on `classId` and handing it whole `TrafficClass` objects would put
 * `label` and `color` — language-layer fields — inside the engine's hot path.
 *
 * Absent `kind` means read, so this is empty for every workload authored before
 * the field existed, and the model behaves exactly as it did.
 */
export const writeClassIdsOf = (workload: WorkloadSpec): ReadonlySet<string> =>
  new Set(workload.classes.filter((each) => each.kind === "write").map((each) => each.id));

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
