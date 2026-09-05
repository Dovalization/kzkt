import { arrangeByFlow } from "@/board/arrange";
import { movesTo } from "@/board/interaction/move-command";

import type { SnapStep } from "@/board/grid";
import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * Everything an arrange-by-flow dispatches, as one batch's worth of commands.
 *
 * One function rather than two call sites, because it is now two KINDS of
 * command and they have to agree: the layout moves nodes and, for the edges it
 * had to subdivide, says where they run. Half of that applied without the other
 * half is a design whose waypoints point at where its nodes used to be.
 *
 * Every route the arrange does not write is CLEARED. A pinned side is a
 * decision about a layout, and this replaces the layout: an edge pulled from a
 * node's left because its target was on the left keeps leaving on the left
 * after the target moves right, and then runs backwards under its own card.
 */
export const arrangeCommands = (
  design: Design,
  positions: ReadonlyMap<string, Point>,
  nodeIds: readonly string[],
  step: SnapStep,
): Command[] => {
  const { moved, routes } = arrangeByFlow(design, positions, nodeIds);
  if (moved.size === 0) return [];

  const within = new Set(nodeIds);
  const arranged = design.edges.filter(
    (edge) => within.has(edge.from.node) && within.has(edge.to.node),
  );

  return [
    ...movesTo(design, positions, moved, step),
    ...arranged.flatMap<Command>((edge) => {
      const route = routes.get(edge.id);
      if (route) return [{ op: "setEdgeRoute", edgeId: edge.id, route }];

      // Only where there is something to clear: `unsetEdgeRoute` on an edge the
      // generator already owns is a command that changes nothing, and a history
      // entry per edge on every arrange is noise in the timeline.
      return design.routes?.[edge.id] ? [{ op: "unsetEdgeRoute", edgeId: edge.id }] : [];
    }),
  ];
};
