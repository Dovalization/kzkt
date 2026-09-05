import type { EdgeSide } from "@/board/picking";
import type { Point } from "@/board/projection";
import type { PlacementSource } from "@/board/store";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Putting a carried component down, and the edge that asked for it.
 *
 * A plain function over its inputs for the reason `drag-nodes` is one: what
 * matters is which commands an insertion produces, and that is answerable
 * without a canvas, a store or a pointer. The ids are arguments rather than
 * minted here so the caller stays the only impure part.
 */

export interface Placement {
  component: ComponentDefinition;
  nodeId: string;
  edgeId: string;
  /** Where the click was, in world coordinates and already on the grid. */
  at: Point;
  /** The port the edge was pulled from, when the placement came from one. */
  from: PlacementSource | undefined;
  /** Where the source node sits, which is what the pulled side is measured against. */
  sourceAt: Point | undefined;
}

/**
 * Whether the placement lies on the side the edge was pulled from.
 *
 * The pull is chosen BEFORE the drop point, so it is an instruction only while
 * the two agree. Pull right and drop to the LEFT and it is a change of mind:
 * pinning it there sends the route out past everything and back, which is what
 * this design's App Server did to its Object Store before the guard existed.
 *
 * Unlike a drop onto an EXISTING node, which pins unconditionally — there the
 * target was already on the board when the side was chosen, so the pull really
 * is an aim, and its result is visible the moment the pointer lands.
 */
const agreesWithPull = (side: EdgeSide, source: Point, at: Point): boolean => {
  switch (side) {
    case "left":
      return at.x < source.x;
    case "right":
      return at.x > source.x;
    // World +y is up — `projection.ts` maps it to `centerY - …`.
    case "top":
      return at.y > source.y;
    case "bottom":
      return at.y < source.y;
  }
};

/**
 * One batch, so half an insertion is not a state anybody can reach and one
 * Cmd+Z takes both back.
 *
 * The edge keeps the side it was pulled from, but only while the placement is
 * on that side — see `agreesWithPull`.
 */
export function placeNodeCommands({
  component,
  nodeId,
  edgeId,
  at,
  from,
  sourceAt,
}: Placement): Command[] {
  const inbound = component.ports.in?.[0]?.key;
  const aimed = from && sourceAt && !from.repoints && agreesWithPull(from.side, sourceAt, at);

  const added: Command = {
    op: "addNode",
    node: { id: nodeId, component: component.id, replicas: 1 },
    layout: { x: at.x, y: at.y },
  };

  /*
   * An end that was already attached to something is MOVED, not minted.
   *
   * The held end takes the new node and the anchored end is untouched, so the
   * edge's mode, fan-out, retries and timeout all survive — which is the whole
   * reason somebody drags an end rather than deleting the edge and drawing
   * another. Which port depends on which end is held: dragging the `to` end
   * arrives at the new component, dragging the `from` end leaves by it.
   */
  if (from?.repoints) {
    const { edgeId: held, end } = from.repoints;
    const port = end === "to" ? inbound : component.ports.out?.[0]?.key;

    return [
      added,
      {
        op: "patchEdge",
        edgeId: held,
        patch: { [end]: { node: nodeId, ...(port ? { port } : {}) } },
      },
    ];
  }

  return [
    added,
    ...(from
      ? [
          {
            op: "addEdge" as const,
            edge: {
              id: edgeId,
              from: { node: from.node, ...(from.port ? { port: from.port } : {}) },
              to: { node: nodeId, ...(inbound ? { port: inbound } : {}) },
              // The component just chosen is the one being connected TO, so it
              // is the one that decides.
              mode: component.inboundEdgeMode ?? ("sync" as const),
              fanout: 1,
            },
          },
          ...(aimed
            ? [{ op: "setEdgeRoute" as const, edgeId, route: { from: { side: from.side } } }]
            : []),
        ]
      : []),
  ];
}
