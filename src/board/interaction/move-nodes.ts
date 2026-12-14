import { buildEdgeAttachments } from "@/board/edge-attachments";
import { snapPoint } from "@/board/grid";
import { planMove } from "@/board/interaction/move-command";
import { planRoute } from "@/board/interaction/route-commands";
import { resolvePositions } from "@/board/layout";
import { isSameRoute } from "@/board/release-route";

import type { Point } from "@/board/projection";
import type { Design, Edge, EdgeRoute } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Moving nodes with the pointer.
 */

export interface MoveDesign {
  design: Design;
  /** Every node's position, since `design.layout` is sparse and dragging is not. */
  positions: ReadonlyMap<string, Point>;
}

/**
 * The commands one frame of a drag produces, which is often none.
 *
 * **Emitting only when the SNAPPED target moved is what makes snapping work.**
 * The delta is cumulative from the gesture's last world point, so snapping and
 * emitting unconditionally means a node never moves at all: each frame's few
 * units round back to the cell it already occupies while the gesture's anchor
 * walks off under the cursor.
 *
 * **Every move of cards the document already has comes through here**: a drag, a
 * nudge, an align or a distribute, and the room a splice makes. Align and distribute
 * went straight to `planMoves` until Phase 52's browser check, so a card they moved kept
 * the sides the board chose for where it had been.
 *
 * Returning nothing is therefore the common case mid-cell, and the caller
 * leaves its anchor where it is — which is what lets a slow drag accumulate
 * until it crosses a boundary, and then move the whole selection together.
 */
export function planNodeMove(
  target: MoveDesign,
  landing: ReadonlyMap<string, Point>,
  step: Parameters<typeof snapPoint>[1],
  components: ReadonlyMap<string, ComponentDefinition>,
): Command[] {
  const moving = new Map(
    [...landing].flatMap(([nodeId, to]) => {
      const position = target.positions.get(nodeId);
      if (!position) return [];

      const snapped = snapPoint(to, step);
      return snapped.x === position.x && snapped.y === position.y
        ? []
        : [[nodeId, snapped] as const];
    }),
  );
  if (moving.size === 0) return [];

  const moves = [...moving].map(([nodeId, to]) => planMove(target.design, nodeId, to, step));
  const landed: Design = {
    ...target.design,
    layout: {
      ...target.design.layout,
      ...Object.fromEntries(
        moves.flatMap((move) => (move.op === "move" ? [[move.nodeId, move.to] as const] : [])),
      ),
    },
  };

  return [
    ...moves,
    ...planMovedRoutes(target.design, target.positions, moving, landed, components),
  ];
}

/**
 * What a move does to the routes of the cards that moved.
 *
 * ADR-039's sentence, for the one edit that triggers it: **the board chooses again for
 * its own ends on the card that moved, and nothing else changes.** A port the user
 * chose stays — they chose it, the board did not. The far end keeps its side and its
 * port, because that card did not move. A bend stays where it was put, and when both
 * cards move together it moves with them, so a moved pair keeps its shape.
 *
 * **Together means by the same amount.** A moved selection moves every card by one
 * offset, so the pair keeps its sides and its bend moves with it. An align, a distribute
 * or the room a splice makes moves two cards by different amounts: the board chooses its
 * ends on both cards again, and the bend stays where it was put, as it does when one
 * card moves.
 */
const planMovedRoutes = (
  design: Design,
  positions: ReadonlyMap<string, Point>,
  moving: ReadonlyMap<string, Point>,
  landed: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): Command[] => {
  const getDisplacement = (nodeId: string): Point | undefined => {
    const was = positions.get(nodeId);
    const is = moving.get(nodeId);
    return was && is ? { x: is.x - was.x, y: is.y - was.y } : undefined;
  };
  const getSharedDisplacement = (edge: Edge): Point | undefined => {
    const fromDisplacement = getDisplacement(edge.from.nodeId);
    const toDisplacement = getDisplacement(edge.to.nodeId);
    return fromDisplacement &&
      toDisplacement &&
      fromDisplacement.x === toDisplacement.x &&
      fromDisplacement.y === toDisplacement.y
      ? fromDisplacement
      : undefined;
  };

  const chosenAgain = new Map(
    design.edges.flatMap((edge) => {
      const isAsOne = getSharedDisplacement(edge) !== undefined;
      const route = design.routes?.[edge.id];
      const ends = (["from", "to"] as const).filter((end) => {
        if (!moving.has(edge[end].nodeId)) return false;
        const declaredEnd = route?.[end];
        return isAsOne
          ? declaredEnd === undefined
          : declaredEnd === undefined || declaredEnd.slot === undefined;
      });
      return ends.length === 0 ? [] : [[edge.id, ends] as const];
    }),
  );
  const attachments =
    chosenAgain.size === 0
      ? undefined
      : buildEdgeAttachments(withReleasedEnds(landed, chosenAgain), components);

  return design.edges.flatMap<Command>((edge) => {
    if (!moving.has(edge.from.nodeId) && !moving.has(edge.to.nodeId)) return [];

    const route: EdgeRoute = design.routes?.[edge.id] ?? {};

    const next: EdgeRoute = { ...route };
    const shared = getSharedDisplacement(edge);
    if (route.waypoints && shared) {
      next.waypoints = route.waypoints.map((point) => ({
        x: point.x + shared.x,
        y: point.y + shared.y,
      }));
    }

    const attachment = attachments?.get(edge.id);
    (chosenAgain.get(edge.id) ?? []).forEach((end) => {
      if (attachment)
        next[end] = { side: end === "from" ? attachment.fromSide : attachment.toSide };
    });

    return isSameRoute(route, next) ? [] : [planRoute(edge.id, next)];
  });
};

/** The landed design with those ends left to the router, so it can choose them again. */
const withReleasedEnds = (
  landed: Design,
  ends: ReadonlyMap<string, readonly ("from" | "to")[]>,
): Design => ({
  ...landed,
  routes: Object.fromEntries(
    Object.entries(landed.routes ?? {}).map(([edgeId, route]) => {
      const rest = { ...route };
      (ends.get(edgeId) ?? []).forEach((end) => {
        delete rest[end];
      });
      return [edgeId, rest];
    }),
  ),
});

/** Every node's position for a design, in the shape a drag needs. */
export const buildMoveDesign = (design: Design): MoveDesign => ({
  design,
  positions: resolvePositions(design),
});
