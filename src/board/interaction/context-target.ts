import {
  buildPlacedNodes,
  collectHighlightedNodeIds,
  getBoundsUnion,
  getSelectionBounds,
} from "@/board/layout";
import { containsPoint, getCardBounds } from "@/board/node-geometry";
import { getHitNodeId } from "@/board/picking";
import { buildEdgeSelection, EMPTY_SELECTION } from "@/board/store";

import { buildSelectionAfterClick } from "./click-target";

import type { ClickTarget } from "./click-target";
import type { Hit } from "@/board/picking";
import type { Point } from "@/board/projection";
import type { Selection } from "@/board/store";
import type { Design } from "kzkt/design/design";

/**
 * What a right-click addresses, which is the whole of what a right-click does.
 *
 * ── Why a right-click selects at all ─────────────────────────
 *
 * The context menu varies by what you clicked, and it holds no hit test of its
 * own — it reads the selection, like every other panel. So the right-click has
 * to MAKE the selection, here, where the board's one hit test already ran.
 *
 * Two things fall out of that rather than being arranged. The lock stays honest,
 * because `setSelection` is the gate and right-clicking a node somebody else
 * holds refuses and names them exactly as a left-click does. And clearing on
 * bare board is a RELEASE, since the selection is the lock — right-clicking the
 * board while holding a node gives it back, which is the same thing clicking
 * there has always done.
 */

/**
 * Whether a world point falls inside the bracket drawn round a multi-selection.
 *
 * The same `getSelectionBounds` the board paints, tested in the same world space it
 * is painted in — one function, so the region you can see and the region you can
 * hit cannot come apart. Nothing to be inside of below two nodes, which is the
 * threshold `getSelectionBounds` itself enforces.
 */
export const isInsideSelectionBounds = (
  design: Pick<Design, "nodes" | "layout">,
  nodeIds: ReadonlySet<string>,
  world: Point | null,
): boolean => {
  if (!world) return false;
  const bracket = getSelectionBounds(design, nodeIds);

  return bracket !== null && containsPoint(bracket, world);
};

/**
 * The new selection, or nothing to leave it exactly as it is.
 *
 * Absent only for a hit that addresses neither a node nor a group nor an edge,
 * which no `Hit` kind currently is — every one of them resolves to something.
 * Kept as a case rather than asserted, because the alternative to "leave it
 * alone" for a future kind would be silently clearing the selection, and that
 * releases a lock.
 */
export const getRightClickSelection = (
  hit: Hit | undefined,
  selection: Selection,
  /**
   * Whether the pointer is inside the bracket drawn round a multi-selection.
   *
   * The GAP between two selected nodes is inside the selection and on top of
   * nothing, so without this a right-click aimed at "these three" would land on
   * bare board and clear them — the box would be a picture of a target rather
   * than a target. Left-click is deliberately not given this: a right-click asks
   * about what you are holding, a left-click changes what you are holding, and
   * clicking into a gap to drop a selection is a gesture people already have.
   */
  isInsideSelectionBounds: boolean,
): Selection | undefined => {
  if (!hit) {
    // Bare board. The menu that opens is about the board, and the selection —
    // the lock — is given back.
    return isInsideSelectionBounds ? selection : EMPTY_SELECTION;
  }

  // The disc belongs to its edge, the same reading a left-click gives it.
  if (hit.kind === "edge" || hit.kind === "edgeBadge") return buildEdgeSelection(hit.edgeId);

  /*
   * Everything left resolves to the node or group it is drawn on — a badge, a
   * port and a stepper plate all address their node, which is what `getHitNodeId`
   * already reads them as.
   *
   * Stepping the replica count stays a LEFT-click action, deliberately: a
   * right-click on a plate selects the node under it rather than quietly
   * changing a number on the way to opening a menu.
   */
  const nodeId = getHitNodeId(hit);
  const target: ClickTarget | undefined =
    hit.kind === "group"
      ? { kind: "group", groupId: hit.groupId }
      : nodeId !== undefined
        ? { kind: "node", nodeId }
        : undefined;
  if (!target) return undefined;

  // Never additive. Shift-right-click is not a way to build a selection, and
  // `buildSelectionAfterClick` is shared with the left-click path so that "clicked a
  // node already in a multi-selection" cannot mean two different things.
  return buildSelectionAfterClick(target, selection, false);
};

/** Shift+F10 and the menu key, which ask for a context menu wherever a keyboard has them. */
export const isContextMenuKey = ({
  key,
  shiftKey,
}: Pick<KeyboardEvent, "key" | "shiftKey">): boolean =>
  key === "ContextMenu" || (shiftKey && key === "F10");

/** A field, a panel over the board and a link each have their own use for the key. */
const KEEPS_ITS_MENU_KEY =
  "input, textarea, select, [contenteditable=true], a[href], [role=dialog], [role=alertdialog], [role=menu], [role=listbox]";

export const isBoardMenuTarget = (target: EventTarget | null): boolean =>
  !(target instanceof Element && target.closest(KEEPS_ITS_MENU_KEY) !== null);

/**
 * The middle of what is selected, in the world, which is where a menu that a keyboard opens stands.
 * An edge counts through the cards at its ends.
 */
export const findSelectionCentre = (design: Design, selection: Selection): Point | undefined => {
  const edgeEnds = design.edges
    .filter((edge) => selection.edges.has(edge.id))
    .flatMap((edge) => [edge.from.nodeId, edge.to.nodeId]);
  const nodeIds = new Set([
    ...collectHighlightedNodeIds(design, selection.nodes, selection.groups),
    ...edgeEnds,
  ]);
  const bounds = getBoundsUnion(
    buildPlacedNodes(design)
      .filter(({ node }) => nodeIds.has(node.id))
      .map(({ position }) => getCardBounds(position)),
  );
  if (!bounds) return undefined;

  return { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
};
