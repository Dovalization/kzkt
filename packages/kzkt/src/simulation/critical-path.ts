import type { Design, Edge } from "kzkt/design/design";
import type { EdgeState } from "kzkt/simulation/output";

/** The headline flag merges every request class, so a path for one class reads that class's flag. */
const isOnPathAtP99 = (
  state: EdgeState | undefined,
  requestClassId: string | undefined,
): boolean =>
  requestClassId === undefined
    ? state?.setsCallerWait?.p99 === true
    : state?.byRequestClass?.[requestClassId]?.setsCallerWait?.p99 === true;

export const findCriticalPathEdgeIds = (
  design: Design,
  edges: Readonly<Record<string, EdgeState>>,
  sourceNodeIds: ReadonlySet<string>,
  requestClassId?: string,
): ReadonlySet<string> => {
  const onPath = new Set<string>();
  const visited = new Set<string>();
  // A cyclic design can send the walk round for ever — the flagged set is a
  // subgraph of the design, so it inherits its cycles. The guard is on NODES
  // rather than edges because arriving at a node twice can only repeat the same
  // choice: `setsCallerWait` does not depend on how the walk got there.
  const outgoing = design.edges.reduce<Map<string, Edge[]>>((byNode, edge) => {
    const outgoingEdges = byNode.get(edge.from.nodeId);
    if (outgoingEdges) outgoingEdges.push(edge);
    else byNode.set(edge.from.nodeId, [edge]);

    return byNode;
  }, new Map());

  const frontier = [...sourceNodeIds];

  while (frontier.length > 0) {
    const nodeId = frontier.pop();
    if (nodeId === undefined || visited.has(nodeId)) continue;
    visited.add(nodeId);

    (outgoing.get(nodeId) ?? [])
      .filter((edge) => isOnPathAtP99(edges[edge.id], requestClassId))
      .forEach((edge) => {
        onPath.add(edge.id);
        frontier.push(edge.to.nodeId);
      });
  }

  return onPath;
};
