import { findCrowdings } from "@/board/clearance";
import { resolvePositions } from "@/board/layout";

import { MOVE_THRESHOLD_PX } from "./click-target";
import { buildLandingPositions } from "./move-landing";
import { buildMoveDesign, planNodeMove } from "./move-nodes";

import type { Point, Projector } from "@/board/projection";
import type { InteractionStore, MoveGesture as MoveGesture } from "@/board/store";
import type { DesignStore } from "@/design/store";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Moving cards the document already has, from the grab to the settle.
 *
 * Its own module for the reason `segment-drag.ts` is one: a self-contained
 * gesture over two steps — what each frame changes, and what a release decides —
 * and `viewport-controls` is at its line budget. It is the impure half;
 * `move-landing.ts` beside it is the pure landing, and answers the same question
 * for the renderer without a store to ask.
 *
 * A factory over the stores rather than free functions taking them, because both
 * need the same set and the caller holds them once.
 */
export const createMoveControls = ({
  design,
  interaction,
  buildCurrentProjector,
  onRefused,
  components,
}: {
  design: DesignStore;
  interaction: InteractionStore;
  buildCurrentProjector: () => Projector;
  /** Said where the board can say things — a toast, not a console line. */
  onRefused: (reason: string) => void;
  components: ReadonlyMap<string, ComponentDefinition>;
}) => {
  /**
   * A move follows the ground under the cursor, and writes nothing.
   *
   * The travel is measured from the GRAB, and the anchor never walks forward: by
   * a world delta rather than snapping each card's centre to the cursor, so a
   * card grabbed by its corner keeps that grip. `move-landing.ts` has the
   * formula, its price and the zero-delta trap; `releaseMove` is where it lands.
   *
   * Within `MOVE_THRESHOLD_PX` of the grab on screen, the travel is zero: a card on
   * a rounding midpoint of the snap step otherwise moves a whole step on a click.
   */
  const moveNodes = (gesture: MoveGesture, point: Point) => {
    const projector = buildCurrentProjector();
    const world = projector.unproject(point);
    if (!world) return;

    const grabbedOnScreen = projector.project(gesture.grabbedPoint);
    const pressDistance = Math.hypot(point.x - grabbedOnScreen.x, point.y - grabbedOnScreen.y);
    const travel =
      pressDistance > MOVE_THRESHOLD_PX
        ? { x: world.x - gesture.grabbedPoint.x, y: world.y - gesture.grabbedPoint.y }
        : { x: 0, y: 0 };
    if (travel.x === gesture.travel.x && travel.y === gesture.travel.y) return;

    interaction.getState().setGesture({ ...gesture, travel });
  };

  /**
   * Putting a moved selection down, or refusing to.
   *
   * **N4 asked of the gesture rather than of the document.** Nothing has moved
   * yet — the board has been drawing the arrangement this drop WOULD leave — so
   * a refusal is the cheapest thing there is: say why, and leave the cards in
   * hand. The move then outlives the pointer that started it, exactly as a
   * component placed from the palette does, and the next click tries again.
   *
   * A move that never left its own cell lands nothing and simply ends, which is
   * what a plain click on a card is.
   */
  const releaseMove = (gesture: MoveGesture) => {
    const document = design.getState().design;
    const step = interaction.getState().snapStep;
    const landing = buildLandingPositions(gesture, gesture.travel, step);

    if (landing.size > 0 && findCrowdings(resolvePositions(document), landing).length > 0) {
      const stillHeld =
        landing.size > 1 ? "The nodes are still in your hand." : "The node is still in your hand.";
      onRefused(
        `No room there — that would land on another node. ${stillHeld} Click a clear spot, or press Esc.`,
      );
      return;
    }

    interaction.getState().setGesture({ kind: "idle" });

    const moves = planNodeMove(buildMoveDesign(document), landing, step, components);
    if (moves.length === 0) return;

    const label = moves.length > 1 ? "moved nodes" : "moved node";
    design.getState().dispatch({ op: "batch", label, commands: moves }, label);
  };

  return { moveNodes: moveNodes, releaseMove: releaseMove };
};
