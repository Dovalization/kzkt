import type { Design, Edge } from "kzkt/design/design";
import type { EdgeState } from "kzkt/simulation/output";

export const findCriticalPathEdgeIds = (
  design: Design,
  edges: Readonly<Record<string, EdgeState>>,
  sourceNodeIds: ReadonlySet<string>,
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
      .filter((edge) => edges[edge.id]?.setsCallerWait?.p99 === true)
      .forEach((edge) => {
        onPath.add(edge.id);
        frontier.push(edge.to.nodeId);
      });
  }

  return onPath;
};
