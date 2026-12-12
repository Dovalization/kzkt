import { buildDesignIndex } from "../solver/design-index";
import { getEdgeReach } from "../solver/edge";
import { toActiveRequestClassKinds, toWriteRequestClassIds } from "../workload";

import type { Design, Edge } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { WorkloadInput } from "kzkt/simulation/workload";

/** Every edge, grouped by the node it leaves. */
export const buildOutgoingEdgesByNode = (design: Design): ReadonlyMap<string, readonly Edge[]> =>
  design.edges.reduce<Map<string, Edge[]>>(
    (bySource, edge) =>
      bySource.set(edge.from.nodeId, [...(bySource.get(edge.from.nodeId) ?? []), edge]),
    new Map(),
  );

export interface RequestClassReach {
  /** The types that reach each edge. An edge that no type reaches is absent. */
  byEdge: ReadonlyMap<string, ReadonlySet<string>>;
  /** The types that arrive at each node, the types it is the source of included. */
  byNode: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * Which request types reach each edge and each node: some of their requests get there, at any
 * traffic.
 *
 * A walk from the source of each type, over the edges whose `getEdgeReach` is above zero. That is the
 * solver's own fraction — `carries`, `share` and the misses of a cache — so a rule and the solve
 * cannot disagree about which path a type takes. No rate enters it, so a rule says the same thing
 * at 0× as at 16×: a position of the slider is not a fact about the design.
 *
 * A type parked at a rate of zero reaches nothing, as `toActiveRequestClassKinds` decides.
 */
export const buildRequestClassReach = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  workload: WorkloadInput,
): RequestClassReach => {
  const designIndex = buildDesignIndex(design, components, toWriteRequestClassIds(workload));
  const activeRequestClassKinds = toActiveRequestClassKinds(workload);
  const outgoingEdges = buildOutgoingEdgesByNode(design);
  const byEdge = new Map<string, Set<string>>();
  const byNode = new Map<string, Set<string>>();
  const recordArrival = (
    arrivals: Map<string, Set<string>>,
    id: string,
    requestClassId: string,
  ): void => {
    arrivals.set(id, (arrivals.get(id) ?? new Set()).add(requestClassId));
  };

  workload.requestClasses
    .filter(
      (requestClass) =>
        activeRequestClassKinds.has(requestClass.id) &&
        designIndex.nodes.has(requestClass.entryNodeId),
    )
    .forEach((requestClass) => {
      const isWriteRequestClass = designIndex.writeRequestClassIds.has(requestClass.id);
      const visited = new Set([requestClass.entryNodeId]);
      recordArrival(byNode, requestClass.entryNodeId, requestClass.id);

      const visit = (nodeId: string): void => {
        const source = designIndex.nodes.get(nodeId);

        (outgoingEdges.get(nodeId) ?? []).forEach((edge) => {
          const reach = getEdgeReach(
            edge,
            requestClass.id,
            source?.component,
            source?.resolved,
            isWriteRequestClass,
          );
          if (reach <= 0) return;

          recordArrival(byEdge, edge.id, requestClass.id);
          if (visited.has(edge.to.nodeId)) return;

          visited.add(edge.to.nodeId);
          recordArrival(byNode, edge.to.nodeId, requestClass.id);
          visit(edge.to.nodeId);
        });
      };

      visit(requestClass.entryNodeId);
    });

  return { byEdge, byNode };
};
