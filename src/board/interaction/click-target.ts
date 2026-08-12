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
  heldByOthers: ReadonlySet<string>,
): ClickOutcome => {
  const group = (design.groups ?? []).find((candidate) => candidate.id === groupId);
  const members = group ? groupMemberNodeIds(design, group) : [];

  /*
   * One held member and the whole group stays put.
   *
   * The alternative is dragging the members nobody holds and leaving the rest
   * behind, which takes a group's shape apart to honour a lock — worse than
   * not moving. Selecting the group still works: it is the NODES that are
   * held, and renaming or retagging touches none of them.
   */
  const isDraggable =
    group !== undefined && world !== null && !members.some((each) => heldByOthers.has(each));

  return {
    selection: selectGroup(groupId),
    gesture:
      isDraggable && world
        ? { kind: "move", nodeIds: members, lastWorld: world, moved: false, coalesceKey }
        : undefined,
  };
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
  heldByOthers: ReadonlySet<string>,
): ClickOutcome => {
  const nextSelection = shiftKey
    ? toggledNode(selection, nodeId)
    : selection.nodes.has(nodeId)
      ? selection
      : selectNodes([nodeId]);

  // A shift-click that just REMOVED the node has nothing left to drag.
  if (!nextSelection.nodes.has(nodeId)) return { selection: nextSelection, gesture: undefined };

  /*
   * A node somebody else is holding is selected by nobody and dragged by
   * nobody. The SELECTION returned is the ungated one on purpose — the store's
   * gate is what drops it, and dropping it there is what raises the sentence
   * naming who has it. What must not survive is the gesture: a drag over a node
   * that cannot move dispatches a refusal per frame.
   */
  if (heldByOthers.has(nodeId)) return { selection: nextSelection, gesture: undefined };

  const gesture: Gesture | undefined = world
    ? {
        kind: "move",
        // Whoever is left after the gate. Grabbing a multi-selection that a
        // marquee already filtered cannot pick a held node back up.
        nodeIds: [...nextSelection.nodes].filter((each) => !heldByOthers.has(each)),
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
  /**
   * Nodes the room says somebody else has. Empty on a board with no room, which
   * is what leaves single-player untouched by any of this.
   */
  heldByOthers: ReadonlySet<string>,
): ClickOutcome {
  return target.kind === "group"
    ? groupClickOutcome(target.groupId, design, world, coalesceKey, heldByOthers)
    : nodeClickOutcome(target.nodeId, selection, shiftKey, world, coalesceKey, heldByOthers);
}
