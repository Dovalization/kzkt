import { getPlainStub } from "./edge-geometry";
import { getStackDepth } from "./node-geometry";

import type { EdgeAttachment } from "./edge-attachments";
import type { Design, Edge } from "kzkt/design/design";

/**
 * An attachment as drawn: an end on the bottom side moves down to where its card's footer
 * has grown to, and its stub shortens by as much. The turn the stub leads to stays where it
 * was, so a footer that opens never moves a route. The depth of each card's replica stack
 * goes with it, for the apex.
 */
export const toDrawnAttachment = (
  attachment: EdgeAttachment,
  fromDrop: number,
  toDrop: number,
  stackUnits: { from: number; to: number } = { from: 0, to: 0 },
): EdgeAttachment => {
  const fromShift = attachment.fromSide === "bottom" ? fromDrop : 0;
  const toShift = attachment.toSide === "bottom" ? toDrop : 0;
  const stacked = {
    ...attachment,
    ...(stackUnits.from > 0 ? { fromStackUnits: stackUnits.from } : {}),
    ...(stackUnits.to > 0 ? { toStackUnits: stackUnits.to } : {}),
  };
  if (fromShift === 0 && toShift === 0) return stacked;

  return {
    ...stacked,
    from: { x: attachment.from.x, y: attachment.from.y - fromShift },
    to: { x: attachment.to.x, y: attachment.to.y - toShift },
    fromStub: (attachment.fromStub ?? getPlainStub(attachment.fromSide)) - fromShift,
    toStub: (attachment.toStub ?? getPlainStub(attachment.toSide)) - toShift,
  };
};

/** Every edge's attachment as drawn, given how far each node's footer reaches. */
export const toDrawnAttachments = (
  design: Pick<Design, "edges" | "nodes">,
  attachments: ReadonlyMap<string, EdgeAttachment>,
  getFooterDrop: (nodeId: string) => number,
): Map<string, EdgeAttachment> =>
  new Map(
    design.edges.flatMap((edge) => {
      const attachment = attachments.get(edge.id);
      if (!attachment) return [];

      const drawn = toDrawnAttachment(
        attachment,
        getFooterDrop(edge.from.nodeId),
        getFooterDrop(edge.to.nodeId),
        buildStackUnits(design, edge),
      );
      return [[edge.id, drawn] as const];
    }),
  );

/** The depth of the replica stack behind each end's card. */
export const buildStackUnits = (
  design: Pick<Design, "nodes">,
  edge: Pick<Edge, "from" | "to">,
): { from: number; to: number } => {
  const getDepth = (nodeId: string): number =>
    getStackDepth(design.nodes.find((node) => node.id === nodeId)?.replicas ?? 1);

  return { from: getDepth(edge.from.nodeId), to: getDepth(edge.to.nodeId) };
};
