import { documentEdgeAnchors } from "@/board/edge-anchors";
import { type snapPoint } from "@/board/grid";
import { moveTo } from "@/board/interaction/move-command";
import { stored } from "@/board/interaction/route-commands";
import { resolvePositions } from "@/board/layout";

import type { Point } from "@/board/projection";
import type { Design, Edge, EdgeRoute } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Moving nodes with the pointer.
 *
 * Extracted from `viewport-controls.ts` on the merits rather than for a line
 * count: **this is not viewport control.** Panning, zooming and picking are
 * about where the camera is; this is about where the design is, and it lived
 * beside them only because one pointer handler dispatches both.
 *
 * A plain function over its inputs, so the interesting part — which frames
 * produce a command and which do not — is testable without a canvas, a store or
 * a pointer.
 */

export interface DragTarget {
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
 * Returning nothing is therefore the common case mid-cell, and the caller
 * leaves its anchor where it is — which is what lets a slow drag accumulate
 * until it crosses a boundary, and then move the whole selection together.
 */
export function nodeDragCommands(
  target: DragTarget,
  landing: ReadonlyMap<string, Point>,
  step: Parameters<typeof snapPoint>[1],
  components: ReadonlyMap<string, ComponentDefinition>,
): Command[] {
  const moves = [...landing].flatMap(([nodeId, to]) => {
    const position = target.positions.get(nodeId);
    if (!position) return [];
    if (to.x === position.x && to.y === position.y) return [];

    return [moveTo(target.design, nodeId, to, step)];
  });

  if (moves.length === 0) return moves;

  const landed: Design = {
    ...target.design,
    layout: {
      ...target.design.layout,
      ...Object.fromEntries(
        moves.flatMap((move) => (move.op === "move" ? [[move.nodeId, move.to] as const] : [])),
      ),
    },
  };

  return [...moves, ...movedRoutes(target.design, target.positions, landing, landed, components)];
}

/**
 * What a move does to the routes of the cards that moved.
 *
 * ADR-039's sentence, for the one edit that triggers it: **the board chooses again for
 * its own ends on the card that moved, and nothing else changes.** A port the reader
 * chose stays — they chose it, the board did not. The far end keeps its side and its
 * port, because that card did not move. A bend stays where it was put, and when both
 * cards move together it moves with them, so a carried pair keeps its shape.
 *
 * The board's ends are the ones with a side and no slot. Releasing only those on the
 * moved card is `dd22b25`'s own-ends release, measured against three candidates: it
 * matches or beats a fully floating board on line length on five of six starters, and it
 * flips no side on a card nobody touched. `docs/evidence/testbeds/stale-sides.ts`.
 *
 * **The board writes its new choice down.** It deleted the side until Phase 52's browser
 * check, so the end floated, and the next move of the OTHER card chose it again, which
 * E2 rules out. Writing it costs 7% to 31% more line on five of six boards after twelve
 * edits and removes every such flip. `docs/evidence/testbeds/stale-sides.ts`, F2.
 *
 * What went, and why. The whole route used to be cleared when both cards moved, so a
 * carried pair came back straight; a bend went on every move, on the reading that a
 * coordinate describes where the cards were — draw.io keeps its waypoints through a move
 * and the reader straightens them, and that is the rule now; and a chosen port went
 * with the side, undoing the one thing the reader did on purpose. P5 in
 * `scope-edge-model.md`.
 */
const movedRoutes = (
  design: Design,
  positions: ReadonlyMap<string, Point>,
  landing: ReadonlyMap<string, Point>,
  landed: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): Command[] => {
  const chosenAgain = new Map(
    design.edges.flatMap((edge) => {
      const end = movedAlone(edge, landing);
      const held = end && design.routes?.[edge.id]?.[end];
      return end && held && held.slot === undefined ? [[edge.id, end] as const] : [];
    }),
  );
  const anchors =
    chosenAgain.size === 0
      ? undefined
      : documentEdgeAnchors(released(landed, chosenAgain), components);

  return design.edges.flatMap<Command>((edge) => {
    const route = design.routes?.[edge.id];
    if (!route) return [];

    const hasFromMoved = landing.has(edge.from.node);
    const hasToMoved = landing.has(edge.to.node);
    if (!hasFromMoved && !hasToMoved) return [];

    const next: EdgeRoute = { ...route };

    if (hasFromMoved && hasToMoved) {
      const was = positions.get(edge.from.node);
      const is = landing.get(edge.from.node);
      if (route.via && was && is) {
        const delta = { x: is.x - was.x, y: is.y - was.y };
        next.via = route.via.map((point) => ({ x: point.x + delta.x, y: point.y + delta.y }));
      }
    }

    const end = chosenAgain.get(edge.id);
    const attachment = anchors?.get(edge.id);
    if (end && attachment) {
      next[end] = { side: end === "from" ? attachment.fromSide : attachment.toSide };
    }

    return sameRoute(route, next) ? [] : [stored(edge.id, next)];
  });
};

/** The end of an edge whose card moved while the other card stayed, if exactly one did. */
const movedAlone = (edge: Edge, landing: ReadonlyMap<string, Point>): "from" | "to" | undefined => {
  const hasFromMoved = landing.has(edge.from.node);
  if (hasFromMoved === landing.has(edge.to.node)) return undefined;

  return hasFromMoved ? "from" : "to";
};

/** The landed design with those ends left to the router, so it can choose them again. */
const released = (landed: Design, ends: ReadonlyMap<string, "from" | "to">): Design => ({
  ...landed,
  routes: Object.fromEntries(
    Object.entries(landed.routes ?? {}).map(([edgeId, route]) => {
      const end = ends.get(edgeId);
      if (!end) return [edgeId, route];

      const rest = { ...route };
      delete rest[end];
      return [edgeId, rest];
    }),
  ),
});

const sameRoute = (one: EdgeRoute, other: EdgeRoute): boolean =>
  one.from?.side === other.from?.side &&
  one.from?.slot === other.from?.slot &&
  one.to?.side === other.to?.side &&
  one.to?.slot === other.to?.slot &&
  (one.via?.length ?? 0) === (other.via?.length ?? 0) &&
  (one.via ?? []).every((point, index) => {
    const other_ = other.via?.[index];
    return other_ !== undefined && point.x === other_.x && point.y === other_.y;
  });

/** Every node's position for a design, in the shape a drag needs. */
export const dragTarget = (design: Design): DragTarget => ({
  design,
  positions: resolvePositions(design),
});
