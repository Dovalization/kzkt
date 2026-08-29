import type { Design, LayoutHint } from "./design";

/**
 * A layered left-to-right placement for a design that arrived without one.
 *
 * **Why the importers need this at all.** `layout` is a sidecar (invariant 5),
 * so a design with none is valid and simulable — and `board/layout.ts` covers
 * the gap with `fallbackPosition`, which puts every node in one row at
 * `index × 240`. That function calls itself "a safety net rather than a layout
 * engine", acceptable "for a case that should stay rare, and visible enough to
 * notice if it stops being rare."
 *
 * It stopped being rare. Both importers emit no `layout`, so every imported
 * design was a single row — twelve services strung across 3000 world units,
 * which cannot be framed above the `shape` tier and reads as a list rather than
 * a system. The safety net stays exactly as it is; what changes is that an
 * importer no longer relies on it.
 *
 * **Depth from the sources, not from the document order.** A node's column is
 * the longest path to it from a node nothing calls, which is what makes a
 * request flow left to right and puts the datastores at the right-hand edge
 * where a reader expects them.
 */

/** One column per hop, one row per sibling — the same steps the starters use. */
const COLUMN_SPACING = 288;
const ROW_SPACING = 168;

/**
 * How far each node sits from a source, by longest path.
 *
 * Longest rather than shortest, because a service reached both directly and
 * through a chain belongs after the chain — placing it at its shortest depth
 * draws its own inbound edge backwards. Cycles are real in a trace (a retry
 * loop, a service calling itself through a queue), so the walk carries the set
 * it has already visited on this path and stops rather than recursing forever.
 */
const depthByNode = (design: Design): Map<string, number> => {
  const incoming = new Map<string, string[]>();
  design.edges.forEach((edge) => {
    incoming.set(edge.to.node, [...(incoming.get(edge.to.node) ?? []), edge.from.node]);
  });

  const toDepth = (nodeId: string, seen: ReadonlySet<string>): number => {
    const callers = (incoming.get(nodeId) ?? []).filter((caller) => !seen.has(caller));
    if (callers.length === 0) return 0;

    const next = new Set([...seen, nodeId]);
    return 1 + Math.max(...callers.map((caller) => toDepth(caller, next)));
  };

  return new Map(design.nodes.map((node) => [node.id, toDepth(node.id, new Set([node.id]))]));
};

/**
 * A position for every node, centred per column.
 *
 * Returned whole rather than merged into whatever the design already has: this
 * is for a design with NO layout, and a caller holding hints of its own should
 * keep them instead of asking for these.
 */
export const layeredLayout = (design: Design): Record<string, LayoutHint> => {
  const depths = depthByNode(design);

  const columns = design.nodes.reduce<Map<number, string[]>>((byDepth, node) => {
    const depth = depths.get(node.id) ?? 0;
    return byDepth.set(depth, [...(byDepth.get(depth) ?? []), node.id]);
  }, new Map());

  return Object.fromEntries(
    [...columns.entries()].flatMap(([depth, nodeIds]) =>
      nodeIds.map((nodeId, row) => [
        nodeId,
        {
          x: depth * COLUMN_SPACING,
          // Centred on the column's own middle, so a wide fan sits either side
          // of the node that caused it rather than hanging below it.
          y: (row - (nodeIds.length - 1) / 2) * ROW_SPACING,
        },
      ]),
    ),
  );
};
