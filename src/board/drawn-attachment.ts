import { getPlainStub } from "./edge-geometry";

import type { EdgeAttachment } from "./edge-attachments";
import type { Design } from "kzkt/design/design";

/**
 * An attachment as drawn: an end on the bottom side moves down to where its card's footer
 * has grown to, and its stub shortens by as much. The turn the stub leads to stays where it
 * was, so a footer that opens never moves a route.
 */
export const toDrawnAttachment = (
  attachment: EdgeAttachment,
  fromDrop: number,
  toDrop: number,
): EdgeAttachment => {
  const fromShift = attachment.fromSide === "bottom" ? fromDrop : 0;
  const toShift = attachment.toSide === "bottom" ? toDrop : 0;
  if (fromShift === 0 && toShift === 0) return attachment;

  return {
    ...attachment,
    from: { x: attachment.from.x, y: attachment.from.y - fromShift },
    to: { x: attachment.to.x, y: attachment.to.y - toShift },
    fromStub: (attachment.fromStub ?? getPlainStub(attachment.fromSide)) - fromShift,
    toStub: (attachment.toStub ?? getPlainStub(attachment.toSide)) - toShift,
  };
};

/** Every edge's attachment as drawn, given how far each node's footer reaches. */
export const toDrawnAttachments = (
  design: Pick<Design, "edges">,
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
      );
      return [[edge.id, drawn] as const];
    }),
  );
