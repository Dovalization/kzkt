import { FINEST_STEP } from "@/board/grid";
import { buildPlacedNodes } from "@/board/layout";

import { planMove } from "./move-command";

import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * Restacking a selection: which nodes paint in front of which.
 *
 * ── Why there is no `setLayer` command ───────────────────────
 *
 * `move` already carries a whole `LayoutHint`, and `layer` lives on one — so
 * restacking is the command that already exists, applied to a hint with a
 * different `layer`. Its inverse comes for free and is exact: `move` back to the
 * previous hint, or `unsetLayout` for a node that never had one. That is the
 * same reasoning `planDuplicate` uses for reaching for `addNode` rather than
 * minting a `duplicate`.
 *
 * The consequence worth knowing is that a restack is a LAYOUT edit, all the way
 * down. `canonicalDesignForm` excludes `layout`, so bringing a node forward
 * reports nothing in the diff and costs no solve-cache miss — the same as
 * dragging it, and for the same reason: neither changes what was designed.
 *
 * Pure, and its own module rather than more of `keyboard-controls`: no key does
 * this, and `planRemoveSelection` and friends only live over there because that was
 * the only caller until the context menu arrived.
 */

/** Higher paints in front. Absent is zero, which is what an untouched board is. */
const getLayer = (design: Design, nodeId: string): number => design.layout?.[nodeId]?.layer ?? 0;

type StackEnd = "front" | "back";

interface Restack {
  commands: Command[];
  label: string;
}

const formatNodeCount = (count: number): string =>
  count === 1 ? "a node" : `${String(count)} nodes`;

/**
 * The moves that put `selection` at one end of the stack, or nothing if it is
 * already there.
 *
 * `end` decides which end of the stack. Both directions keep the selection's own relative
 * order — three nodes brought forward arrive in front in the order they were
 * already in, rather than collapsing onto one layer where document order would
 * silently re-sort them.
 *
 * Returns nothing when the selection is ALREADY at that end, which is what stops
 * a second Bring to Front from writing a history entry that changes no pixel.
 * Asked of the PAINT ORDER rather than of the layer numbers, because the layers
 * do not answer it: everything on a fresh board shares layer zero and document
 * order decides which of them is in front, so `layer` alone would call the
 * front-most node "not yet in front" and hand back a move that changes nothing.
 */
const planRestack = (
  design: Design,
  selection: { nodes: ReadonlySet<string> },
  end: StackEnd,
): Restack | undefined => {
  const placed = buildPlacedNodes(design);
  const moving = placed.filter(({ node }) => selection.nodes.has(node.id));

  // Nothing to be in front OF — a selection of everything is already at both ends.
  if (moving.length === 0 || moving.length === placed.length) return undefined;

  const endOfStack =
    end === "front" ? placed.slice(-moving.length) : placed.slice(0, moving.length);
  if (endOfStack.every(({ node }) => selection.nodes.has(node.id))) return undefined;

  const stayingLayers = placed
    .filter(({ node }) => !selection.nodes.has(node.id))
    .map(({ node }) => getLayer(design, node.id));

  const base =
    end === "front" ? Math.max(...stayingLayers) + 1 : Math.min(...stayingLayers) - moving.length;

  return {
    commands: moving.map(({ node, position }, index): Command =>
      // `FINEST_STEP` because this is not a move: the position is the one the
      // node already has, and re-snapping a snapped point is identity. Passing
      // the user's step here would DRAG a node that is off-grid — an imported
      // design, say — sideways as a side effect of changing its layer.
      planMove(design, node.id, position, FINEST_STEP, base + index),
    ),
    label: `${end === "front" ? "brought" : "sent"} ${formatNodeCount(moving.length)} to the ${
      end
    }`,
  };
};

/** In front of everything else, keeping the selection's own order. */
export const planBringToFront = (
  design: Design,
  selection: { nodes: ReadonlySet<string> },
): Restack | undefined => planRestack(design, selection, "front");

/** Behind everything else, keeping the selection's own order. */
export const planSendToBack = (
  design: Design,
  selection: { nodes: ReadonlySet<string> },
): Restack | undefined => planRestack(design, selection, "back");
