import { groupById } from "kzkt/design/lookup";

import { groupMemberNodeIds, resolvePositions } from "@/board/layout";
import { selectGroup, selectNodes, toggledNode } from "@/board/store";

import type { Point } from "@/board/projection";
import type { Gesture, Selection } from "@/board/store";
import type { Design } from "kzkt/design/design";

/**
 * What a pointer-down on a node or a group does to selection and the drag
 * that follows, worked out here so `onPointerDown` only has to apply the
 * answer. Separate from `viewport-controls` for the reason `hover-target.ts`
 * is: deciding the outcome has no side effects, only setting it does.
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
/**
 * What a carry has to remember at the grab, so a selection stays rigid.
 *
 * Rigid needs each card's START, not its last frame — a per-frame snapped delta
 * rounds each card to its own cell and converges them. `carry-nodes.ts` has the
 * formula and its price.
 *
 * The reference card is the one NEAREST the grab, so the card the pointer is on
 * follows the pointer exactly and everything else keeps its offset from it. For
 * a node click that is the clicked card; for a group the pointer is on the panel
 * and the nearest member is the closest thing to the same promise.
 */
const toCarry = (
  design: Design,
  nodeIds: readonly string[],
  world: Point,
): { origins: ReadonlyMap<string, Point>; grabbed: string } | undefined => {
  const placed = resolvePositions(design);
  const origins = new Map(
    nodeIds.flatMap((nodeId) => {
      const at = placed.get(nodeId);
      return at ? [[nodeId, at] as const] : [];
    }),
  );

  const grabbed = [...origins].reduce<{ id: string; away: number } | undefined>(
    (nearest, [nodeId, at]) => {
      const away = Math.hypot(at.x - world.x, at.y - world.y);
      return nearest && nearest.away <= away ? nearest : { id: nodeId, away };
    },
    undefined,
  );

  return grabbed ? { origins, grabbed: grabbed.id } : undefined;
};

const groupClickOutcome = (
  selection: Selection,
  groupId: string,
  design: Design,
  world: Point | null,
  coalesceKey: string,
): ClickOutcome => {
  const group = groupById(design, groupId);
  const members = group ? groupMemberNodeIds(design, group) : [];
  const isDraggable = group !== undefined && world !== null;

  const carried = isDraggable && world ? toCarry(design, members, world) : undefined;

  return {
    selection,
    gesture:
      carried && world
        ? {
            kind: "move",
            nodeIds: members,
            ...carried,
            grabbedWorld: world,
            moved: false,
            coalesceKey,
          }
        : undefined,
  };
};

/** What a node click drags, given what it has already decided to select. */
const nodeClickOutcome = (
  selection: Selection,
  nodeId: string,
  design: Design,
  world: Point | null,
  coalesceKey: string,
): ClickOutcome => {
  // A shift-click that just REMOVED the node has nothing left to drag.
  if (!selection.nodes.has(nodeId)) return { selection, gesture: undefined };

  const nodeIds = [...selection.nodes];
  const carried = world ? toCarry(design, nodeIds, world) : undefined;
  const gesture: Gesture | undefined =
    world && carried
      ? { kind: "move", nodeIds, ...carried, grabbedWorld: world, moved: false, coalesceKey }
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
): ClickOutcome {
  const next = selectionAfterClick(target, selection, shiftKey);

  return target.kind === "group"
    ? groupClickOutcome(next, target.groupId, design, world, coalesceKey)
    : nodeClickOutcome(next, target.nodeId, design, world, coalesceKey);
}
