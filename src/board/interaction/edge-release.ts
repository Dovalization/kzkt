import { getNode } from "kzkt/design/lookup";

import { getLandingSpot } from "@/board/grow-node";
import { planConnect } from "@/board/interaction/connect-edge";
import { type BoardShowing, getHitNodeId, pickAt } from "@/board/picking";
import { getRouteAfterRelease } from "@/board/release-route";

import { MOVE_THRESHOLD_PX } from "./click-target";

import type { Point, Projector } from "@/board/projection";
import type { InteractionStore } from "@/board/store";
import type { DesignStore } from "@/design/store";
import type { EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * An edge let go: a new one pulled from a port, or an end of one already drawn.
 *
 * Its own module for the reason `segment-drag` is one: each release is one
 * self-contained decision over the hit under the pointer, and `viewport-controls`
 * is at its line budget. A factory over the stores, like that one, because both
 * releases need the same helpers and the caller holds them once.
 */
export const createEdgeRelease = ({
  design,
  interaction,
  components,
  buildCurrentProjector,
  buildCurrentBoardShowing,
  getSnappedWorldPoint,
  onEdgeReleased,
}: {
  design: DesignStore;
  interaction: InteractionStore;
  components: ReadonlyMap<string, ComponentDefinition>;
  buildCurrentProjector: () => Projector;
  /** What the board is drawing — `viewport-controls` owns it. */
  buildCurrentBoardShowing: () => BoardShowing;
  /** The pointer on the grid, in world units — `viewport-controls` owns it. */
  getSnappedWorldPoint: (point: Point) => Point | undefined;
  onEdgeReleased: (at: Point | undefined) => void;
}) => {
  /*
   * The edge and whatever the release fixed land as ONE batch, so connecting is
   * one undo rather than two — and so an undo can never leave a route pointing
   * at an edge that no longer exists.
   *
   * `planConnect` holds the rule about which end a release fixes. Two ends
   * rather than four strings: `connect(fromPort, fromNodeId, …)` compiles and
   * draws an edge between the wrong things (CS015).
   */
  const connect = (
    from: { fromNodeId: string; fromPortName: string | undefined },
    to: {
      node: string;
      port: string | undefined;
      side: EdgeSide | undefined;
      slot: number | undefined;
    },
  ) => {
    const document = design.getState().design;
    const source = getNode(document, from.fromNodeId);
    const target = getNode(document, to.node);
    const connection = {
      edgeId: crypto.randomUUID(),
      from: { node: from.fromNodeId, port: from.fromPortName },
      to,
      source: source ? components.get(source.componentId) : undefined,
      target: target ? components.get(target.componentId) : undefined,
    };

    design.getState().dispatch(
      {
        op: "batch",
        label: "connected",
        commands: planConnect(connection, document, components),
      },
      "connected",
    );
  };

  const releaseNewEdge = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "newEdge" }>,
    point: Point,
  ) => {
    const document = design.getState().design;
    const target = pickAt(
      document,
      components,
      buildCurrentProjector(),
      point,
      buildCurrentBoardShowing(),
    );

    /*
     * Let go without ever moving: the dot was CLICKED, not dragged.
     *
     * The other half of what a port dot does — a drag says what an edge should
     * reach, a click says the same about a node that is not there yet, and the
     * side clicked is where it goes. The palette answers which component either
     * way; what a click adds is `landsAt`, the aiming step a drag makes you do
     * by hand. `grow-node.ts` has the reasoning and the collision rule.
     *
     * A blocked direction falls through to the ordinary release, so the palette
     * still opens and you place the answer yourself. That is deliberately the
     * same outcome as before rather than a refusal: a dot that sometimes does
     * nothing is worse than one that sometimes asks where.
     */
    const travelled = Math.hypot(
      point.x - gesture.startScreenPoint.x,
      point.y - gesture.startScreenPoint.y,
    );
    if (travelled <= MOVE_THRESHOLD_PX) {
      const lands = getLandingSpot(
        document,
        components,
        gesture.fromNodeId,
        gesture.fromSide,
        interaction.getState().snapStep,
      );
      if (lands) {
        interaction.getState().setGesture({ ...gesture, landsAt: lands });
        onEdgeReleased(undefined);
        return;
      }
    }

    // Onto a node connects; onto empty board asks for a new one. That second
    // path is the primary way nodes get added, so it must not read as a failed
    // connection.
    const targetNode = getHitNodeId(target);
    if (targetNode !== undefined && targetNode !== gesture.fromNodeId) {
      const landingPort = target?.kind === "port" ? target : undefined;
      interaction.getState().setGesture({ kind: "idle" });
      connect(gesture, {
        node: targetNode,
        port: landingPort?.portName,
        side: landingPort?.side,
        slot: landingPort?.slot,
      });
      return;
    }

    /*
     * Released over empty board: the edge is asking what it should reach.
     *
     * The gesture is NOT cleared, so the dangling line stays drawn while the
     * palette answers — and the palette reads the port straight off it rather
     * than being handed a copy that could disagree. Board pointer events stop
     * arriving anyway, because the dialog's own backdrop is over the canvas, so
     * the loose end stays where it was let go.
     */
    if (target) {
      interaction.getState().setGesture({ kind: "idle" });
      return;
    }

    onEdgeReleased(getSnappedWorldPoint(point));
  };

  /**
   * An end put down.
   *
   * Onto a node it re-points; onto empty board the palette answers what it
   * should reach, exactly as a fresh drag does — so the gesture is left standing
   * and the loose line stays drawn under the dialog. Anywhere else is an
   * abandonment, and abandoning is doing nothing, because nothing was written.
   */
  const releaseEdgeEnd = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "edgeEnd" }>,
    point: Point,
  ) => {
    const document = design.getState().design;
    const target = pickAt(
      document,
      components,
      buildCurrentProjector(),
      point,
      buildCurrentBoardShowing(),
    );
    const targetNode = getHitNodeId(target);

    /*
     * Onto empty board the palette answers what it should reach, exactly as a
     * fresh drag does — so the gesture is left standing and the loose line stays
     * drawn under the dialog.
     */
    if (!target) {
      onEdgeReleased(getSnappedWorldPoint(point));
      return;
    }

    interaction.getState().setGesture({ kind: "idle" });

    // Onto the node at the OTHER end, which would be a self-loop. Abandoning is
    // doing nothing, because nothing was written.
    if (targetNode === undefined || targetNode === gesture.pinnedEndNodeId) return;

    const edge = document.edges.find((each) => each.id === gesture.edgeId);
    if (!edge) return;

    /*
     * **Landing on an anchor IS the side, and landing anywhere else is not.**
     *
     * The card being aimed at draws a dot per slot while an end is in the air,
     * so the sides are on screen and dropping on one is a thing somebody did on
     * purpose. The nearest FACE was the first rule and it made an abandoned
     * drag write: pick an end up, think better of it, put it back — and the
     * card's nearest side got fixed from a gesture that meant "never mind".
     *
     * Read off the hit, not resolved again. A second walk over the four side
     * MIDPOINTS stood here, and the dots on a side already carrying an edge sit
     * a grid step either side of the midpoint, outside its reach — so a drop on
     * a drawn dot fixed nothing on 104 of the 109 such dots across the corpus.
     * scope-slot-control §3.1.
     */
    const side = target.kind === "port" ? target.side : undefined;
    /*
     * WHICH port, where the card was offering more than one.
     *
     * A card draws a dot per port while an edge is in the air, so dropping on one names a
     * place rather than a side — and a drop on a DIFFERENT port of the side an end
     * already holds used to write nothing at all, because the side had not changed. That
     * was the affordance promising a choice the release threw away.
     */
    const slot = target.kind === "port" ? target.slot : undefined;

    const hasMovedNode = edge[gesture.end].nodeId !== targetNode;
    /*
     * What the end carries now, from the one function the preview also asked. A dot is
     * the user's port; a face hands the end to the board, which chooses for the card it
     * landed on — so nothing chosen for the old card survives a re-point. Dropped back
     * on the port it came from, the answer is nothing, and nothing is written.
     */
    const route = getRouteAfterRelease(document, components, {
      edge: { ...edge, [gesture.end]: { node: targetNode } },
      end: gesture.end,
      onto: {
        ...(side === undefined ? {} : { side }),
        ...(slot === undefined ? {} : { slot }),
      },
    });
    if (!hasMovedNode && !route) return;

    /*
     * One batch, so a re-point and the side it landed on are one undo — and so
     * an undo can never leave a route fixing an end that moved back.
     */
    const label = hasMovedNode ? "reconnected edge" : "moved an edge end";
    design.getState().dispatch(
      {
        op: "batch",
        label,
        commands: [
          ...(hasMovedNode
            ? [
                {
                  op: "patchEdge" as const,
                  edgeId: gesture.edgeId,
                  patch: { [gesture.end]: { node: targetNode } },
                },
              ]
            : []),
          ...(route ? [{ op: "setEdgeRoute" as const, edgeId: gesture.edgeId, route }] : []),
        ],
      },
      label,
    );
  };

  return { releaseNewEdge, releaseEdgeEnd };
};
