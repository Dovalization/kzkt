import { buildFlowArrangement } from "@/board/arrange";
import { buildEdgeAttachments } from "@/board/edge-attachments";
import { planMoves } from "@/board/interaction/move-command";
import { isSameRoute } from "@/board/release-route";

import type { SnapStep } from "@/board/grid";
import type { Point } from "@/board/projection";
import type { Design, EdgeRoute } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Everything an arrange-by-flow dispatches, as one batch's worth of commands.
 *
 * One function rather than two call sites, because it is two KINDS of command and they
 * have to agree: the layout moves nodes and, for the edges it had to subdivide, says
 * where they run. Half of that applied without the other half is a design whose
 * waypoints point at where its nodes used to be.
 *
 * **Every end on a card the arrange laid out gets the board's side for the new layout,
 * written down.** A fixed port or a bend on such an edge was a decision about the layout this
 * replaces, so it goes. The arrange used to remove the entry instead, and an edge with
 * no entry floats: the next move of either card chose its sides again, which E2 rules
 * out. F8 in the Phase 52 record.
 *
 * **An edge crossing the selection's boundary changes ONE end.** The end outside sits on
 * a card the arrange did not touch, so it keeps its side and its port. The bend goes,
 * because it names where the moved card was.
 *
 * **The block moves to the nearest clear place.** It lands on its old centre when nothing
 * sits there, and otherwise on the nearest place where no card outside the selection is
 * crowded (N4). If no place within reach is clear, the arrange is refused. F5.
 *
 * **An arranged board arranged again dispatches nothing.** The layout lands on the
 * ladder, so the second pass computes the positions and the sides the first applied,
 * and `planMoves` and `isSameRoute` skip what is already there.
 */
export const planArrange = (
  design: Design,
  positions: ReadonlyMap<string, Point>,
  nodeIds: readonly string[],
  step: SnapStep,
  components: ReadonlyMap<string, ComponentDefinition>,
): { commands: Command[]; refused: boolean } => {
  const {
    moved,
    routes: corridors,
    refused,
  } = buildFlowArrangement(design, positions, nodeIds, step);
  if (moved.size === 0) return { commands: [], refused };

  const within = new Set(nodeIds);
  const isArranged = (nodeId: string): boolean => within.has(nodeId);
  const moves = planMoves(design, positions, moved, step);

  // What each edge keeps before the board chooses: an interior edge its corridor, a
  // crossing edge its outside end.
  const kept = new Map(
    design.edges.flatMap((edge) => {
      const isFromInside = isArranged(edge.from.node);
      const isToInside = isArranged(edge.to.node);
      if (!isFromInside && !isToInside) return [];
      if (isFromInside && isToInside) return [[edge.id, { ...corridors.get(edge.id) }] as const];

      const route = design.routes?.[edge.id];
      const outside: EdgeRoute = isFromInside
        ? route?.to
          ? { to: route.to }
          : {}
        : route?.from
          ? { from: route.from }
          : {};
      return [[edge.id, outside] as const];
    }),
  );
  const arranged: Design = {
    ...design,
    layout: {
      ...design.layout,
      ...Object.fromEntries(
        moves.flatMap((move) => (move.op === "move" ? [[move.nodeId, move.to] as const] : [])),
      ),
    },
    routes: { ...design.routes, ...Object.fromEntries(kept) },
  };
  const attachments = buildEdgeAttachments(arranged, components);

  const routeCommands = design.edges.flatMap<Command>((edge) => {
    const route = kept.get(edge.id);
    const attachment = attachments.get(edge.id);
    if (!route || !attachment) return [];

    const next: EdgeRoute = {
      ...route,
      ...(isArranged(edge.from.node) ? { from: { side: attachment.fromSide } } : {}),
      ...(isArranged(edge.to.node) ? { to: { side: attachment.toSide } } : {}),
    };
    const current = design.routes?.[edge.id];
    return current && isSameRoute(current, next)
      ? []
      : [{ op: "setEdgeRoute", edgeId: edge.id, route: next }];
  });

  return { commands: [...moves, ...routeCommands], refused: false };
};
