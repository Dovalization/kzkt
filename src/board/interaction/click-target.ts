import { groupMemberNodeIds } from "@/board/layout";
import { selectGroup, selectNodes, toggledNode } from "@/board/store";
import { groupById } from "@/design/lookup";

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
 * What a click puts in the selection, with no drag attached.
 *
 * Exported because a RIGHT-click wants exactly this half and nothing else: it
 * addresses a target so the context menu is about that target, and it starts
 * nothing. Threading `world: null` through `clickOutcome` would get the same
 * answer by making the gesture fall out, which is an accident rather than a
 * statement.
 *
 * Both outcomes below defer to it, so left and right click cannot come to
 * different conclusions about what "click a node already in a multi-selection"
 * means.
 */
export const selectionAfterClick = (
  target: ClickTarget,
  selection: Selection,
  shiftKey: boolean,
): Selection => {
  if (target.kind === "group") return selectGroup(target.groupId);

  /*
   * Grabbing a node already inside a multi-selection keeps the whole
   * selection — the same reading every other design tool gives this gesture.
   * Shift always toggles just the one node; a plain click only collapses the
   * selection down to it when it was not already part of one.
   */
  if (shiftKey) return toggledNode(selection, target.nodeId);
  return selection.nodes.has(target.nodeId) ? selection : selectNodes([target.nodeId]);
};

/**
 * A group's own region, away from any node — selects it, and dragging moves
 * every node under it (recursively, through any nested group) via the same
 * multi-node `move` gesture a marquee selection already drives.
 */
const groupClickOutcome = (
  selection: Selection,
  groupId: string,
  design: Design,
  world: Point | null,
  coalesceKey: string,
  heldByOthers: ReadonlySet<string>,
): ClickOutcome => {
  const group = groupById(design, groupId);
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
    selection,
    gesture:
      isDraggable && world
        ? { kind: "move", nodeIds: members, lastWorld: world, moved: false, coalesceKey }
        : undefined,
  };
};

/** What a node click drags, given what it has already decided to select. */
const nodeClickOutcome = (
  selection: Selection,
  nodeId: string,
  world: Point | null,
  coalesceKey: string,
  heldByOthers: ReadonlySet<string>,
): ClickOutcome => {
  // A shift-click that just REMOVED the node has nothing left to drag.
  if (!selection.nodes.has(nodeId)) return { selection, gesture: undefined };

  /*
   * A node somebody else is holding is selected by nobody and dragged by
   * nobody. The SELECTION returned is the ungated one on purpose — the store's
   * gate is what drops it, and dropping it there is what raises the sentence
   * naming who has it. What must not survive is the gesture: a drag over a node
   * that cannot move dispatches a refusal per frame.
   */
  if (heldByOthers.has(nodeId)) return { selection, gesture: undefined };

  const gesture: Gesture | undefined = world
    ? {
        kind: "move",
        // Whoever is left after the gate. Grabbing a multi-selection that a
        // marquee already filtered cannot pick a held node back up.
        nodeIds: [...selection.nodes].filter((each) => !heldByOthers.has(each)),
        lastWorld: world,
        moved: false,
        coalesceKey,
      }
    : undefined;

  return { selection, gesture };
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
  const next = selectionAfterClick(target, selection, shiftKey);

  return target.kind === "group"
    ? groupClickOutcome(next, target.groupId, design, world, coalesceKey, heldByOthers)
    : nodeClickOutcome(next, target.nodeId, world, coalesceKey, heldByOthers);
}
