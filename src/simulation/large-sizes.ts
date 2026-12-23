import { toWriteRequestClassIds } from "kzkt/simulation/workload";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

export interface LargeSize {
  nodeId: string;
  /** The new number of replicas over the number of today. */
  times: number;
  /** What makes the node need so many: the writes that each copy of a store takes, or the traffic. */
  cause: "writes" | "traffic";
}

/** Past this, a size is a sign to change the design rather than to buy it. */
const LARGE_TIMES = 10;

const isWrittenStore = (
  nodeId: string,
  componentId: string,
  solution: SolveResult,
  workload: WorkloadInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): boolean => {
  if (components.get(componentId)?.archetype !== "datastore") return false;

  const writeIds = toWriteRequestClassIds(workload);
  const rates = Object.entries(solution.nodes[nodeId]?.byRequestClass ?? {});
  return rates.some(([classId, { offeredRps }]) => writeIds.has(classId) && offeredRps > 0);
};

/** The nodes that a change makes more than ten times as large as they are today. */
export const findLargeSizes = (
  before: Pick<Design, "nodes">,
  after: Pick<Design, "nodes">,
  solution: SolveResult,
  workload: WorkloadInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): readonly LargeSize[] => {
  const replicasBefore = new Map(before.nodes.map((node) => [node.id, node.replicas]));

  return after.nodes.flatMap(({ id, componentId, replicas }) => {
    const times = replicas / Math.max(1, replicasBefore.get(id) ?? replicas);
    if (times <= LARGE_TIMES) return [];

    const isWritten = isWrittenStore(id, componentId, solution, workload, components);
    return [{ nodeId: id, times, cause: isWritten ? "writes" : "traffic" }];
  });
};
