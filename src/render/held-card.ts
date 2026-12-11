import { PALETTE } from "./theme";

import type { RenderableNode } from "./graph-layer";
import type { Point, Projector } from "@/board/projection";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Container } from "pixi.js";

/**
 * The card in hand, as something to draw.
 *
 * Split out of `board-view.ts` on the file's own budget, and the seam is a real
 * one: a held card is a card the DOCUMENT does not have, so everything about it —
 * the reserved id, how faint it is, and whether it may land — is decided outside
 * the renderable it borrows.
 */

/**
 * The id a carried component draws under.
 *
 * Reserved rather than generated: nothing in a `Design` can collide with it,
 * every id there is a uuid, and a stable id is what lets the stage pool keep one
 * container across the whole gesture instead of building a new one per frame.
 */
export const HELD_CARD_ID = "__placing";

/** A held component as one more thing to draw, or nothing to draw. */
export const toHeldCard = (
  heldCard: { component: string; at: Point; isRefused: boolean } | undefined,
  components: ReadonlyMap<string, ComponentDefinition>,
  projector: Projector,
): RenderableNode | undefined => {
  if (!heldCard) return undefined;

  const component = components.get(heldCard.component);
  if (!component) return undefined;

  const depth = projector.depthAt(heldCard.at);
  // Behind the camera, the same filter `buildRenderableNodes` applies to a real one.
  if (depth <= 0) return undefined;

  return {
    id: HELD_CARD_ID,
    position: heldCard.at,
    label: undefined,
    component,
    replicas: 1,
    nominalRps: component.baseline.rpsPerReplica ?? 0,
    autoscales: false,
    depth,
    state: undefined,
  };
};

/**
 * How faint a card in hand is.
 *
 * Enough that the grid and anything under it still read through — the point of
 * positioning by hand is to see what you are about to cover — and not so faint
 * that its own figures stop being legible.
 *
 * **Raised from 0.5 on 2026-09-08**, when the held card gained a red tint for a
 * refused spot: a tint MULTIPLIES, so at half alpha over a dark board the red
 * reached the label and the rows and left the card itself reading much as it
 * always had. The mark has to be legible to somebody looking for it, which is a
 * bar this board has already failed twice — see `PLACEMENT.md` E13.
 */
const HELD_ALPHA = 0.7;

/**
 * A card in hand, dimmed — and red where it cannot go.
 *
 * **Applied to the container rather than through the render path**, because
 * every function that draws part of a card would otherwise need a "this one is
 * in hand" argument to say the same thing. One container per node, and both
 * alpha and tint composite the whole of it, card and glyphs together.
 *
 * **Red BEFORE the click rather than after it.** N4 asks for exactly that — "over
 * free space the held card reads as placeable; over an occupied spot it reads as not,
 * before I let go rather than after" — and without it the only way to learn a
 * spot is refused is to click and read a toast, which is the finding-out-after
 * the rule exists to remove.
 *
 * **Every stage every frame, rather than only the held ones.** The stage pool
 * keeps a container across gestures, so a card put down has to be told it is no
 * longer in hand by somebody — and a sweep that always states both values cannot
 * leave one behind the way a pair of set-it-and-clear-it calls can.
 *
 * The palette's held card and a carried card get the SAME treatment, deliberately:
 * a drag refused halfway across a board and a component refused out of the
 * palette are one gesture arrived at from two directions, and Phase 49 is the
 * phase that makes them one.
 */
export const markHeld = (container: Container, held: Held | undefined): void => {
  container.alpha = held ? HELD_ALPHA : 1;
  container.tint = held?.isRefused === true ? PALETTE.error : 0xffffff;
};

/** A card in hand this frame, and whether the board would take it. */
export interface Held {
  isRefused: boolean;
}
