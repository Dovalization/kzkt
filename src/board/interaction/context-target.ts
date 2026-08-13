import { hitNodeId } from "@/board/picking";
import { EMPTY_SELECTION, selectEdge } from "@/board/store";

import { selectionAfterClick } from "./click-target";

import type { ClickTarget } from "./click-target";
import type { Hit } from "@/board/picking";
import type { Selection } from "@/board/store";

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
): Selection | undefined => {
  // Bare board. The menu that opens is about the board, and the selection —
  // the lock — is given back.
  if (!hit) return EMPTY_SELECTION;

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
