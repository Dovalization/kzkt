import { getPlainStub } from "./edge-geometry";
import { getStackDepth } from "./node-geometry";

import type { EdgeAttachment } from "./edge-attachments";
import type { Design, Edge } from "kzkt/design/design";
import type { NodeState } from "kzkt/simulation/output";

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
  // An open footer already takes the end past the stack, or past part of it.
  const fromStackUnits = Math.max(0, stackUnits.from - fromShift);
  const toStackUnits = Math.max(0, stackUnits.to - toShift);
  const stacked = {
    ...attachment,
    ...(fromStackUnits > 0 ? { fromStackUnits } : {}),
    ...(toStackUnits > 0 ? { toStackUnits } : {}),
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
  /** The fleet each node ran — `buildSolvedReplicaCounts`. */
  solvedReplicaCounts: ReadonlyMap<string, number>,
): Map<string, EdgeAttachment> => {
  const replicaCounts = buildReplicaCounts(design, solvedReplicaCounts);

  return new Map(
    design.edges.flatMap((edge) => {
      const attachment = attachments.get(edge.id);
      if (!attachment) return [];

      const drawn = toDrawnAttachment(
        attachment,
        getFooterDrop(edge.from.nodeId),
        getFooterDrop(edge.to.nodeId),
        buildStackUnits(replicaCounts, edge),
      );
      return [[edge.id, drawn] as const];
    }),
  );
};

/** The replica count each node RAN, by node id: `NodeState.replicas`. */
export const buildSolvedReplicaCounts = (
  nodeStates: Readonly<Record<string, Pick<NodeState, "replicas">>>,
): Map<string, number> =>
  new Map(Object.entries(nodeStates).map(([nodeId, state]) => [nodeId, state.replicas]));

/**
 * The replica count the board draws for each node, by node id: the solved count, or the
 * declared one for a node the solve has not reached. The graph layer draws the stack the same way.
 */
export const buildReplicaCounts = (
  design: Pick<Design, "nodes">,
  solvedReplicaCounts: ReadonlyMap<string, number>,
): Map<string, number> =>
  new Map(design.nodes.map((node) => [node.id, solvedReplicaCounts.get(node.id) ?? node.replicas]));

/** The depth of the replica stack behind each end's card. */
export const buildStackUnits = (
  replicaCounts: ReadonlyMap<string, number>,
  edge: Pick<Edge, "from" | "to">,
): { from: number; to: number } => {
  const getDepth = (nodeId: string): number => getStackDepth(replicaCounts.get(nodeId) ?? 1);

  return { from: getDepth(edge.from.nodeId), to: getDepth(edge.to.nodeId) };
};
