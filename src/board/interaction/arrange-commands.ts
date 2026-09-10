import { arrangeByFlow } from "@/board/arrange";
import { movesTo } from "@/board/interaction/move-command";
import { releaseEdgeEnd } from "@/board/interaction/route-commands";

import type { SnapStep } from "@/board/grid";
import type { Point } from "@/board/projection";
import type { Design, EdgeRoute } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * Everything an arrange-by-flow dispatches, as one batch's worth of commands.
 *
 * One function rather than two call sites, because it is now two KINDS of
 * command and they have to agree: the layout moves nodes and, for the edges it
 * had to subdivide, says where they run. Half of that applied without the other
 * half is a design whose waypoints point at where its nodes used to be.
 *
 * Every route the arrange does not write is CLEARED. A fixed side is a
 * decision about a layout, and this replaces the layout: an edge pulled from a
 * node's left because its target was on the left keeps leaving on the left
 * after the target moves right, and then runs backwards under its own card.
 *
 * **An edge crossing the selection's boundary loses ONE end, not both.** The end
 * inside the selection sits on a card that was just re-laid, so its fixed side and the
 * bend go for the reason above. The end outside sits on a card the arrange did
 * not touch, and a fixed side there is still the decision it was — clearing it would
 * undo a fixed side for a card that never moved. Interior edges lose the whole route;
 * boundary edges lose half. The asymmetry is the point, not an oversight.
 *
 * **An arranged board arranged again dispatches nothing.** The layout lands on
 * the ladder and the translation is snapped once, so the second pass computes
 * the positions the first applied; `movesTo` already skips a node that is where
 * it is asked to go, and a corridor the edge already runs is skipped here for the
 * same reason. Before the layout snapped itself this case could not arise — the
 * moves never matched — and the arrange button was a history entry every time.
 */

/** Whether an edge already runs exactly this way. */
const sameRoute = (current: EdgeRoute | undefined, next: EdgeRoute): boolean =>
  current !== undefined &&
  current.from?.side === next.from?.side &&
  current.from?.slot === next.from?.slot &&
  current.to?.side === next.to?.side &&
  current.to?.slot === next.to?.slot &&
  (current.via?.length ?? 0) === (next.via?.length ?? 0) &&
  (current.via ?? []).every((point, index) => {
    const other = next.via?.[index];
    return other !== undefined && point.x === other.x && point.y === other.y;
  });

export const arrangeCommands = (
  design: Design,
  positions: ReadonlyMap<string, Point>,
  nodeIds: readonly string[],
  step: SnapStep,
): Command[] => {
  const { moved, routes } = arrangeByFlow(design, positions, nodeIds, step);
  if (moved.size === 0) return [];

  const within = new Set(nodeIds);
  const inside = (nodeId: string): boolean => within.has(nodeId);

  const interior = design.edges.filter((edge) => inside(edge.from.node) && inside(edge.to.node));
  const crossing = design.edges.filter((edge) => inside(edge.from.node) !== inside(edge.to.node));

  return [
    ...movesTo(design, positions, moved, step),
    ...interior.flatMap<Command>((edge) => {
      const route = routes.get(edge.id);
      if (route) {
        return sameRoute(design.routes?.[edge.id], route)
          ? []
          : [{ op: "setEdgeRoute", edgeId: edge.id, route }];
      }

      // Only where there is something to clear: `unsetEdgeRoute` on an edge the
      // generator already owns is a command that changes nothing, and a history
      // entry per edge on every arrange is noise in the timeline.
      return design.routes?.[edge.id] ? [{ op: "unsetEdgeRoute", edgeId: edge.id }] : [];
    }),
    ...crossing.flatMap<Command>((edge) => {
      const released = releaseEdgeEnd(design, edge.id, inside(edge.from.node) ? "from" : "to");
      return released ? [released] : [];
    }),
  ];
};
