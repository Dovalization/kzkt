import { buildEdgeAttachments } from "@/board/edge-attachments";
import { findBendingWaypoints, getSegmentHandles, withMovedSegment } from "@/board/edge-bends";
import { planRoute } from "@/board/interaction/route-commands";

import type { Point, Projector } from "@/board/projection";
import type { InteractionStore } from "@/board/store";
import type { DesignStore } from "@/design/store";
import type { EdgeRoute } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Sliding one straight segment of an edge, from the grab to the settle.
 *
 * Its own module because it is one self-contained gesture over three steps —
 * which segment was grabbed, what each frame writes, and what the release
 * tidies — and because `viewport-controls` is at its line budget. Nothing else
 * in that file touches `EdgeRoute.waypoints`.
 *
 * A factory over the stores rather than free functions taking them, because all
 * three need the same four and the caller holds them once.
 */
export const createSegmentDragging = ({
  design,
  interaction,
  components,
  buildCurrentProjector,
  getSnappedWorldPoint,
}: {
  design: DesignStore;
  interaction: InteractionStore;
  components: ReadonlyMap<string, ComponentDefinition>;
  buildCurrentProjector: () => Projector;
  /** The pointer on the grid, in world units — `viewport-controls` owns it. */
  getSnappedWorldPoint: (point: Point) => Point | undefined;
}) => {
  /** One of the segments an edge offers, as the handles stand right now. */
  const getSegmentHandle = (edgeId: string, segment: number) => {
    const attachment = buildEdgeAttachments(design.getState().design, components).get(edgeId);
    if (!attachment) return undefined;

    return getSegmentHandles(
      attachment,
      design.getState().design.routes?.[edgeId]?.waypoints ?? [],
      buildCurrentProjector(),
    )[segment];
  };

  /**
   * One frame of a segment being slid, which is its two corners written.
   *
   * Only the coordinate ACROSS the segment moves — the drag is constrained to the
   * one axis an orthogonal segment can travel on, so a horizontal stretch takes the
   * pointer's `y` and ignores its `x` entirely. Snapped to the same grid a node
   * lands on, so a route lines up with the cards it passes.
   */
  const dragSegment = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "edgeSegment" }>,
    point: Point,
  ) => {
    const at = getSnappedWorldPoint(point);
    if (!at) return;

    const across = gesture.isHorizontal ? at.y : at.x;
    const route = design.getState().design.routes?.[gesture.edgeId];
    const declared = route?.waypoints ?? [];
    const draggedWaypointIndices = gesture.waypointIndices;

    /*
     * The first frame asks the handles where this segment's corners go; every frame
     * after writes the two entries that answer produced. Asking again would be
     * asking about a route this same drag has already moved, which inserts a
     * third corner and a fourth.
     */
    const written = draggedWaypointIndices
      ? {
          waypoints: declared.map((corner, index) =>
            draggedWaypointIndices.includes(index)
              ? gesture.isHorizontal
                ? { x: corner.x, y: across }
                : { x: across, y: corner.y }
              : corner,
          ),
          waypointIndices: draggedWaypointIndices,
        }
      : (() => {
          const handle = getSegmentHandle(gesture.edgeId, gesture.segmentIndex);
          return handle ? withMovedSegment(declared, handle, across) : undefined;
        })();
    if (!written) return;

    const label = "moved edge";
    design.getState().dispatch(
      {
        op: "setEdgeRoute",
        edgeId: gesture.edgeId,
        route: { ...route, waypoints: written.waypoints },
      },
      label,
      { coalesceKey: gesture.coalesceKey },
    );

    interaction.getState().setGesture({ ...gesture, waypointIndices: written.waypointIndices });
  };

  /**
   * The segment is put down, so the corners it flattened come out.
   *
   * Under the drag's own `coalesceKey`, which makes this the last frame of that
   * one command rather than a second entry: undo takes the route back to where
   * the drag found it, in one step, and a history full of "moved edge" followed
   * by "moved edge" never appears.
   */
  const releaseSegment = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "edgeSegment" }>,
  ) => {
    const document = design.getState().design;
    const route = document.routes?.[gesture.edgeId];
    const declared = route?.waypoints;
    if (!declared?.length) return;

    const attachment = buildEdgeAttachments(document, components).get(gesture.edgeId);
    if (!attachment) return;

    const waypoints = findBendingWaypoints(attachment, declared);
    if (waypoints.length === declared.length) return;

    const settled: EdgeRoute = { ...route };
    if (waypoints.length === 0) delete settled.waypoints;
    else settled.waypoints = waypoints;

    design.getState().dispatch(planRoute(gesture.edgeId, settled), "moved edge", {
      coalesceKey: gesture.coalesceKey,
    });
  };

  return { dragSegment, releaseSegment };
};
