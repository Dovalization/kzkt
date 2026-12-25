import { type EdgeAttachment, resolveEdgeAttachments } from "@/board/edge-attachments";

import type { EdgeEndNode } from "@/board/edge-geometry";
import type { Design } from "kzkt/design/design";

export type AttachmentsFor = (design: Design) => Map<string, EdgeAttachment>;

/**
 * Where each edge meets its cards, resolved once for a design and a set of card places rather
 * than on every frame: the edges, their badges and their labels each asked for it, and the flow
 * animation draws sixty frames a second over a board that has not moved.
 */
export const createEdgeAttachmentCache = () => {
  const last = {
    design: undefined as Design | undefined,
    places: "",
    attachments: new Map<string, EdgeAttachment>(),
  };
  return (byId: ReadonlyMap<string, EdgeEndNode>): AttachmentsFor =>
    (design) => {
      const places = [...byId]
        .map(
          ([id, node]) => `${id}:${node.position.x},${node.position.y}:${node.component?.id ?? ""}`,
        )
        .join("|");
      if (design === last.design && places === last.places) return last.attachments;
      last.design = design;
      last.places = places;
      last.attachments = resolveEdgeAttachments(design, (nodeId) => byId.get(nodeId));
      return last.attachments;
    };
};
