import { selectionBounds } from "@/board/layout";
import { containsPoint } from "@/board/node-geometry";
import { hitNodeId } from "@/board/picking";
import { EMPTY_SELECTION, selectEdge } from "@/board/store";

import { selectionAfterClick } from "./click-target";

import type { ClickTarget } from "./click-target";
import type { Hit } from "@/board/picking";
import type { Point } from "@/board/projection";
import type { Selection } from "@/board/store";
import type { Design } from "@/design/design";

/**
 * What a right-click addresses, which is the whole of what a right-click does.
 *
 * Its own module for the reason `click-target` and `hover-target` are: this is
 * decision logic, deciding has no side effects, and `viewport-controls` was at
 * its line budget again. The seam is the same one — that file applies answers,
 * these files work them out.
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
 *
 * Unlike `clickOutcome` this produces no gesture. A right-click starts nothing:
 * no drag, no marquee, no connection.
 */

/**
 * Whether a world point falls inside the bracket drawn round a multi-selection.
 *
 * The same `selectionBounds` the board paints, tested in the same world space it
 * is painted in — one function, so the region you can see and the region you can
 * hit cannot come apart. Nothing to be inside of below two nodes, which is the
 * threshold `selectionBounds` itself enforces.
 */
export const insideSelectionBracket = (
  design: Pick<Design, "nodes" | "layout">,
  nodeIds: ReadonlySet<string>,
  world: Point | null,
): boolean => {
  if (!world) return false;
  const bracket = selectionBounds(design, nodeIds);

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
export const selectionAfterRightClick = (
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
  insideSelectionBounds: boolean,
): Selection | undefined => {
  if (!hit) {
    // Bare board. The menu that opens is about the board, and the selection —
    // the lock — is given back.
    return insideSelectionBounds ? selection : EMPTY_SELECTION;
  }

  // The disc belongs to its edge, the same reading a left-click gives it.
  if (hit.kind === "edge" || hit.kind === "edgeBadge") return selectEdge(hit.edgeId);

  /*
   * Everything left resolves to the node or group it is drawn on — a badge, a
   * port and a stepper plate all address their node, which is what `hitNodeId`
   * already reads them as.
   *
   * Stepping the replica count stays a LEFT-click action, deliberately: a
   * right-click on a plate selects the node under it rather than quietly
   * changing a number on the way to opening a menu.
   */
  const nodeId = hitNodeId(hit);
  const target: ClickTarget | undefined =
    hit.kind === "group"
      ? { kind: "group", groupId: hit.groupId }
      : nodeId !== undefined
        ? { kind: "node", nodeId }
        : undefined;
  if (!target) return undefined;

  // Never additive. Shift-right-click is not a way to build a selection, and
  // `selectionAfterClick` is shared with the left-click path so that "clicked a
  // node already in a multi-selection" cannot mean two different things.
  return selectionAfterClick(target, selection, false);
};
