import type { NodeState } from "kzkt/simulation/output";

/** The edge each of these nodes waits on, where the solve says it waits on one. */
export const collectWaitedOnEdgeIds = (
  nodeIds: Iterable<string>,
  nodeStates: Readonly<Record<string, NodeState>>,
): ReadonlySet<string> =>
  new Set(
    [...nodeIds].flatMap((nodeId) => {
      const edgeId = nodeStates[nodeId]?.waitedOnEdgeId;
      return edgeId === undefined ? [] : [edgeId];
    }),
  );
