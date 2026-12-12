import type { Design, Edge } from "kzkt/design/design";
import type { EdgeState } from "kzkt/simulation/output";

/**
 * The chain of calls the system's p99 is actually waiting on.
 *
 * ── Why this is not just "every flagged edge" ────────────────
 *
 * `EdgeState.setsCallerWait` is a fact about ONE caller: of everything this node
 * calls synchronously, here is the one it waits on. Every node with a sync child
 * has such an edge, whether or not that node is itself on the path from a
 * source — so the flagged set is a spanning FOREST, and drawing all of it would
 * light up a tree while calling it a path. On a chain the two coincide, which is
 * exactly why the difference is easy to miss and worth a module.
 *
 * A path is what the flags become once you start where traffic starts and
 * follow. That is the reading the tool actually promises — "which hop is eating
 * my p99" — and it is a claim about the whole design rather than about one
 * caller.
 *
 * ── The p99 track, and only that ─────────────────────────────
 *
 * `setsCallerWait` carries both tracks and this reads `p99`, because the
 * headline the board and the header show is a p99. A p50 path is a different
 * chain — `buildEdgeWaitsAt` keeps a child only when its reach clears `1 − q`, so behind a
 * cache the store is in one and absent from the other — and two highlighted
 * chains at once is a picture with no reading.
 *
 * ── Branching, and why the result is a set ───────────────────
 *
 * A tie marks every edge that achieves the worst wait, because the model has no
 * grounds to pick between two identical numbers. So the walk can fan out, and
 * what comes back is a set of edges rather than an ordered list. That is also
 * why it is not a "longest path" search: nothing here is optimising, it is
 * following a decision the solver already made at each node.
 */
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
  /*
   * Edges grouped by where they leave from, ONCE.
   *
   * The walk below used to `design.edges.filter(…)` on every step, so each node
   * it visited scanned every edge in the design — O(V x E), quadratic on a graph
   * where both grow together. It never showed because the constant is small and
   * the visited set is a subgraph of the design: 0.06ms on 251 nodes against a
   * 14ms solve. At a thousand nodes it was 0.6ms and climbing faster than the
   * design was.
   *
   * Grouping is O(E) once and every step after it is O(out-degree), which is
   * what the loop reads as if it were already doing.
   */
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
