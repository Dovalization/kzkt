import type { WorkloadSpec } from "./schema";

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
