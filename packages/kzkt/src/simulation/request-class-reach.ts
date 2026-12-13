import type { Edge } from "kzkt/design/design";
import type { RequestClass } from "kzkt/simulation/workload";

/**
 * The request classes that can reach each node. A class reaches the node it enters at, and
 * it reaches the target of each edge out of a node it reaches, where that edge carries it.
 *
 * This reads the topology and `carries` only. A fan-out of zero or a rate of zero still
 * reaches, because the class can arrive the moment the figure changes.
 */
export const buildRequestClassReach = (
  edges: readonly Pick<Edge, "from" | "to" | "carries">[],
  requestClasses: readonly Pick<RequestClass, "id" | "entryNodeId">[],
): ReadonlyMap<string, ReadonlySet<string>> => {
  const reach = new Map<string, Set<string>>();
  const visit = (nodeId: string, requestClassId: string): void => {
    const reaching = reach.get(nodeId) ?? new Set<string>();
    if (reaching.has(requestClassId)) return;
    reaching.add(requestClassId);
    reach.set(nodeId, reaching);
    edges
      .filter(
        (edge) =>
          edge.from.nodeId === nodeId &&
          (edge.carries === undefined || edge.carries.includes(requestClassId)),
      )
      .forEach((edge) => {
        visit(edge.to.nodeId, requestClassId);
      });
  };
  requestClasses.forEach((requestClass) => {
    visit(requestClass.entryNodeId, requestClass.id);
  });

  return reach;
};
