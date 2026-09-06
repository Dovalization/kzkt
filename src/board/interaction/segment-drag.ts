import { documentEdgeAnchors } from "@/board/edge-anchors";
import { segmentHandles, settledVia, viaWithSegmentAt } from "@/board/edge-bends";

import type { Point, Projector } from "@/board/projection";
import type { InteractionStore } from "@/board/store";
import type { EdgeRoute } from "kzkt/design/design";
import type { DesignStore } from "kzkt/design/store";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Sliding one straight segment of an edge, from the grab to the settle.
 *
 * Its own module because it is one self-contained gesture over three steps —
 * which segment was grabbed, what each frame writes, and what the release
 * tidies — and because `viewport-controls` is at its line budget. Nothing else
 * in that file touches `EdgeRoute.via`.
 *
 * A factory over the stores rather than free functions taking them, because all
 * three need the same four and the caller holds them once.
 */
export const segmentDragging = ({
  design,
  interaction,
  components,
  projector,
  snappedGround,
}: {
  design: DesignStore;
  interaction: InteractionStore;
  components: ReadonlyMap<string, ComponentDefinition>;
  projector: () => Projector;
  /** The pointer on the grid, in world units — `viewport-controls` owns it. */
  snappedGround: (point: Point) => Point | undefined;
}) => {
  /** One of the segments an edge offers, as the handles stand right now. */
  const segmentHandleAt = (edgeId: string, segment: number) => {
    const attachment = documentEdgeAnchors(design.getState().design, components).get(edgeId);
    if (!attachment) return undefined;

    return segmentHandles(
      attachment,
      design.getState().design.routes?.[edgeId]?.via ?? [],
      projector(),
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
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "bend" }>,
    point: Point,
  ) => {
    const at = snappedGround(point);
    if (!at) return;

    const across = gesture.isHorizontal ? at.y : at.x;
    const route = design.getState().design.routes?.[gesture.edgeId];
    const declared = route?.via ?? [];
    const held = gesture.ends;

    /*
     * The first frame asks the handles where this segment's corners go; every frame
     * after writes the two entries that answer produced. Asking again would be
     * asking about a route this same drag has already moved, which inserts a
     * third corner and a fourth.
     */
    const written = held
      ? {
          via: declared.map((corner, index) =>
            held.includes(index)
              ? gesture.isHorizontal
                ? { x: corner.x, y: across }
                : { x: across, y: corner.y }
              : corner,
          ),
          ends: held,
        }
      : (() => {
          const handle = segmentHandleAt(gesture.edgeId, gesture.segment);
          return handle ? viaWithSegmentAt(declared, handle, across) : undefined;
        })();
    if (!written) return;

    const label = "moved edge";
    design
      .getState()
      .dispatch(
        { op: "setEdgeRoute", edgeId: gesture.edgeId, route: { ...route, via: written.via } },
        label,
        { coalesceKey: gesture.coalesceKey },
      );

    interaction.getState().setGesture({ ...gesture, ends: written.ends });
  };

  /**
   * The segment is put down, so the corners it flattened come out.
   *
   * Under the drag's own `coalesceKey`, which makes this the last frame of that
   * one command rather than a second entry: undo takes the route back to where
   * the drag found it, in one step, and a history full of "moved edge" followed
   * by "moved edge" never appears.
   */
  const settleSegment = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "bend" }>,
  ) => {
    const document = design.getState().design;
    const route = document.routes?.[gesture.edgeId];
    const declared = route?.via;
    if (!declared?.length) return;

    const attachment = documentEdgeAnchors(document, components).get(gesture.edgeId);
    if (!attachment) return;

    const via = settledVia(attachment, declared);
    if (via.length === declared.length) return;

    const settled: EdgeRoute = { ...route };
    if (via.length === 0) delete settled.via;
    else settled.via = via;

    design
      .getState()
      .dispatch(
        settled.from === undefined && settled.to === undefined && settled.via === undefined
          ? { op: "unsetEdgeRoute", edgeId: gesture.edgeId }
          : { op: "setEdgeRoute", edgeId: gesture.edgeId, route: settled },
        "moved edge",
        { coalesceKey: gesture.coalesceKey },
      );
  };

  return { dragSegment, settleSegment };
};
