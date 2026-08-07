import { groupMemberNodeIds } from "@/board/layout";
import { selectGroup, selectNodes, toggledNode } from "@/board/store";

import type { Point } from "@/board/projection";
import type { Gesture, Selection } from "@/board/store";
import type { Design } from "@/design/design";

/**
 * What a pointer-down on a node or a group does to selection and the drag
 * that follows, worked out here so `onPointerDown` only has to apply the
 * answer. Split out of `viewport-controls` at the 400-line budget — the same
 * reason `hover-target.ts` was — and this seam is a real one too: deciding
 * the outcome has no side effects, only setting it does.
 *
 * A resolved id pair rather than the raw `Hit`: a `badge` or an inward
 * `port` hit reaches this same logic today, addressing the node under it
 * exactly as a plain `node` hit would (`hitNodeId` is what the caller
 * already uses to resolve any of them to one id), and the fields the two
 * remaining `Hit` kinds carry beyond an id — `index`, `port`, `side` — are
 * not this function's to know about.
 */
export type ClickTarget = { kind: "node"; nodeId: string } | { kind: "group"; groupId: string };

export interface ClickOutcome {
  selection: Selection;
  /**
   * Absent when there is nothing to drag: a shift-click that just removed
   * the target from the selection, or a pointer with no ground point to
   * anchor a drag from.
   */
  gesture: Gesture | undefined;
}

/**
 * A group's own region, away from any node — selects it, and dragging moves
 * every node under it (recursively, through any nested group) via the same
 * multi-node `move` gesture a marquee selection already drives.
 */
const groupClickOutcome = (
  groupId: string,
  design: Design,
  world: Point | null,
  coalesceKey: string,
): ClickOutcome => {
  const group = (design.groups ?? []).find((candidate) => candidate.id === groupId);
  const gesture: Gesture | undefined =
    group && world
      ? {
          kind: "move",
          nodeIds: groupMemberNodeIds(design, group),
          lastWorld: world,
          moved: false,
          coalesceKey,
        }
      : undefined;

  return { selection: selectGroup(groupId), gesture };
};

/**
 * Grabbing a node already inside a multi-selection drags the whole
 * selection — the same reading every other design tool gives this gesture.
 * Shift always toggles just the one node; a plain click only collapses the
 * selection down to it when it was not already part of one.
 */
const nodeClickOutcome = (
  nodeId: string,
  selection: Selection,
  shiftKey: boolean,
  world: Point | null,
  coalesceKey: string,
): ClickOutcome => {
  const nextSelection = shiftKey
    ? toggledNode(selection, nodeId)
    : selection.nodes.has(nodeId)
      ? selection
      : selectNodes([nodeId]);

  // A shift-click that just REMOVED the node has nothing left to drag.
  if (!nextSelection.nodes.has(nodeId)) return { selection: nextSelection, gesture: undefined };

  const gesture: Gesture | undefined = world
    ? {
        kind: "move",
        nodeIds: [...nextSelection.nodes],
        lastWorld: world,
        moved: false,
        coalesceKey,
      }
    : undefined;

  return { selection: nextSelection, gesture };
};

export function clickOutcome(
  target: ClickTarget,
  design: Design,
  selection: Selection,
  shiftKey: boolean,
  world: Point | null,
  coalesceKey: string,
): ClickOutcome {
  return target.kind === "group"
    ? groupClickOutcome(target.groupId, design, world, coalesceKey)
    : nodeClickOutcome(target.nodeId, selection, shiftKey, world, coalesceKey);
}
