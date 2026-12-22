import { getGroup } from "kzkt/design/lookup";

import { collectGroupMemberNodeIds, resolvePositions } from "@/board/layout";
import {
  buildEdgeSelection,
  buildGroupSelection,
  buildNodeSelection,
  withToggledEdge,
  withToggledGroup,
  withToggledNode,
} from "@/board/store";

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
 * exactly as a plain `node` hit would (`getHitNodeId` is what the caller
 * already uses to resolve any of them to one id), and the fields the two
 * remaining `Hit` kinds carry beyond an id — `index`, `port`, `side` — are
 * not this function's to know about.
 */
export type ClickTarget = { kind: "node"; nodeId: string } | { kind: "group"; groupId: string };

/** Below this a drag is a click. Without it every click runs a zero-area marquee. */
export const MOVE_THRESHOLD_PX = 4;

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
 * nothing. Threading `world: null` through `buildClickOutcome` would get the same
 * answer by making the gesture fall out, which is an accident rather than a
 * statement.
 */
export const buildSelectionAfterClick = (
  target: ClickTarget,
  selection: Selection,
  shouldToggle: boolean,
): Selection => {
  if (target.kind === "group") {
    return shouldToggle
      ? withToggledGroup(selection, target.groupId)
      : buildGroupSelection(target.groupId);
  }

  /*
   * Grabbing a node already inside a multi-selection keeps the whole
   * selection — the same reading every other design tool gives this gesture.
   * Shift always toggles just the one node; a plain click only collapses the
   * selection down to it when it was not already part of one.
   */
  if (shouldToggle) return withToggledNode(selection, target.nodeId);
  return selection.nodes.has(target.nodeId) ? selection : buildNodeSelection([target.nodeId]);
};

/** What a click on an edge selects. Shift adds the edge or takes it out, as it does a node. */
export const buildSelectionAfterEdgeClick = (
  edgeId: string,
  selection: Selection,
  shouldToggle: boolean,
): Selection => (shouldToggle ? withToggledEdge(selection, edgeId) : buildEdgeSelection(edgeId));

/**
 * A group's own region, away from any node — selects it, and dragging moves
 * every node under it (recursively, through any nested group) via the same
 * multi-node `move` gesture a marquee selection already drives.
 */
/**
 * What a move has to remember at the grab, so a selection stays rigid.
 *
 * The reference card is the one NEAREST the grab, so the card the pointer is on
 * follows the pointer exactly and everything else keeps its offset from it. For
 * a node click that is the clicked card; for a group the pointer is on the panel
 * and the nearest member is the closest thing to the same promise.
 */
const toMoveGrab = (
  design: Design,
  nodeIds: readonly string[],
  world: Point,
): { origins: ReadonlyMap<string, Point>; grabbed: string } | undefined => {
  const placed = resolvePositions(design);
  const origins = new Map(
    nodeIds.flatMap((nodeId) => {
      const position = placed.get(nodeId);
      return position ? [[nodeId, position] as const] : [];
    }),
  );

  const grabbed = [...origins].reduce<{ id: string; away: number } | undefined>(
    (nearest, [nodeId, position]) => {
      const away = Math.hypot(position.x - world.x, position.y - world.y);
      return nearest && nearest.away <= away ? nearest : { id: nodeId, away };
    },
    undefined,
  );

  return grabbed ? { origins, grabbed: grabbed.id } : undefined;
};

const buildGroupOutcome = (
  selection: Selection,
  groupId: string,
  design: Design,
  world: Point | null,
): ClickOutcome => {
  // A shift-click that just REMOVED the group has nothing left to drag.
  if (!selection.groups.has(groupId)) return { selection, gesture: undefined };

  const group = getGroup(design, groupId);
  const members = group ? collectGroupMemberNodeIds(design, group) : [];
  const isDraggable = group !== undefined && world !== null;

  const moveGrab = isDraggable && world ? toMoveGrab(design, members, world) : undefined;

  return {
    selection,
    gesture:
      moveGrab && world
        ? {
            kind: "move",
            nodeIds: members,
            ...moveGrab,
            grabbedPoint: world,
            travel: { x: 0, y: 0 },
          }
        : undefined,
  };
};

/** What a node click drags, given what it has already decided to select. */
const buildNodeOutcome = (
  selection: Selection,
  nodeId: string,
  design: Design,
  world: Point | null,
): ClickOutcome => {
  // A shift-click that just REMOVED the node has nothing left to drag.
  if (!selection.nodes.has(nodeId)) return { selection, gesture: undefined };

  const nodeIds = [...selection.nodes];
  const moveGrab = world ? toMoveGrab(design, nodeIds, world) : undefined;
  const gesture: Gesture | undefined =
    world && moveGrab
      ? { kind: "move", nodeIds, ...moveGrab, grabbedPoint: world, travel: { x: 0, y: 0 } }
      : undefined;

  return { selection, gesture };
};

export function buildClickOutcome(
  target: ClickTarget,
  design: Design,
  selection: Selection,
  shouldToggle: boolean,
  world: Point | null,
): ClickOutcome {
  const next = buildSelectionAfterClick(target, selection, shouldToggle);

  return target.kind === "group"
    ? buildGroupOutcome(next, target.groupId, design, world)
    : buildNodeOutcome(next, target.nodeId, design, world);
}
