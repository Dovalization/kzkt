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
