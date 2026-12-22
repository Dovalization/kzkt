"use client";

import { useInteraction } from "./interaction-provider";

import type { Selection } from "@/board/store";

/** What the inspector shows for a selection. Several nodes get the Arrange panel. */
export type SelectionSubject =
  | { kind: "node"; id: string }
  | { kind: "edge"; id: string }
  | { kind: "group"; id: string }
  | { kind: "nodes" };

/** Why a control that opens the inspector does nothing now. */
export const NO_SUBJECT_HINT = "Select something to show its inspector";

/**
 * The selection's subject: one node, one edge, one group, or several nodes and nothing else. Any
 * other selection, such as two edges or a node with an edge, has none.
 */
export const toSelectionSubject = (selection: Selection): SelectionSubject | undefined => {
  const nodeCount = selection.nodes.size;
  const edgeCount = selection.edges.size;
  const groupCount = selection.groups.size;
  const [nodeId] = [...selection.nodes];
  const [edgeId] = [...selection.edges];
  const [groupId] = [...selection.groups];

  const isOnlyNodes = edgeCount === 0 && groupCount === 0;
  const isOneEdge = nodeCount === 0 && groupCount === 0 && edgeCount === 1;
  const isOneGroup = nodeCount === 0 && edgeCount === 0 && groupCount === 1;

  if (isOnlyNodes && nodeCount > 1) return { kind: "nodes" };
  if (isOnlyNodes && nodeId !== undefined) return { kind: "node", id: nodeId };
  if (isOneEdge && edgeId !== undefined) return { kind: "edge", id: edgeId };
  if (isOneGroup && groupId !== undefined) return { kind: "group", id: groupId };
  return undefined;
};

/**
 * Whether the inspector has something to show: a selection with a subject, or the palette's
 * highlighted entry.
 *
 * A card in hand is NOT a subject. The panel is 360 px over the right of the board, so a carry
 * that opened it would cover the place the card is aimed at (A77). The placed node becomes the
 * selection, and that opens it.
 */
export const useHasInspectorSubject = (): boolean =>
  useInteraction(
    (state) =>
      toSelectionSubject(state.selection) !== undefined || state.previewedComponent !== undefined,
  );
