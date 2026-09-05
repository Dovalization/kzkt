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
}

/**
 * One batch, so half an insertion is not a state anybody can reach and one
 * Cmd+Z takes both back.
 *
 * The edge keeps the side it was pulled from. Without that pin the two halves
 * of one gesture disagree: an edge dropped on an existing node leaves the port
 * you aimed, and an edge that creates its target leaves whichever side the
 * router prefers.
 */
export function placeNodeCommands({ component, nodeId, edgeId, at, from }: Placement): Command[] {
  const inbound = component.ports.in?.[0]?.key;

  return [
    {
      op: "addNode",
      node: { id: nodeId, component: component.id, replicas: 1 },
      layout: { x: at.x, y: at.y },
    },
    ...(from
      ? [
          {
            op: "addEdge" as const,
            edge: {
              id: edgeId,
              from: { node: from.node, port: from.port },
              to: { node: nodeId, ...(inbound ? { port: inbound } : {}) },
              // The component just chosen is the one being connected TO, so it
              // is the one that decides.
              mode: component.inboundEdgeMode ?? ("sync" as const),
              fanout: 1,
            },
          },
          { op: "setEdgeRoute" as const, edgeId, route: { from: { side: from.side } } },
        ]
      : []),
  ];
}
