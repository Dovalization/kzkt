import { PALETTE } from "./theme";

import type { RenderableNode } from "./graph-layer";
import type { Point } from "@/board/projection";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Container } from "pixi.js";

/**
 * The card in hand, as something to draw.
 */

/**
 * The id a held component draws under, and is judged under by the board's refusal check.
 *
 * Reserved: the board mints uuids and the starters use words, so no design the
 * app makes has this id. A file can hold any string, so a node named exactly this
 * would be drawn as the held card. A stable id is what lets the stage pool keep
 * one container across the whole gesture instead of building a new one per frame.
 */
export const HELD_CARD_ID = "__placing";

/** A held component as one more thing to draw, or nothing to draw. */
export const toHeldCard = (
  heldCard: { component: string; at: Point; isRefused: boolean } | undefined,
  components: ReadonlyMap<string, ComponentDefinition>,
): RenderableNode | undefined => {
  if (!heldCard) return undefined;

  const component = components.get(heldCard.component);
  if (!component) return undefined;

  return {
    id: HELD_CARD_ID,
    position: heldCard.at,
    label: undefined,
    component,
    replicas: 1,
    nominalRps: component.baseline.replicaCapacityRps ?? 0,
    autoscales: false,
    state: undefined,
  };
};

/**
 * How faint a card in hand is.
 *
 * Enough that the grid and anything under it still read through — the point of
 * positioning by hand is to see what you are about to cover — and not so faint
 * that its own figures stop being legible.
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
 * **Every stage every frame, rather than only the held ones.** The stage pool
 * keeps a container across gestures, so a card put down has to be told it is no
 * longer in hand by somebody — and a sweep that always states both values cannot
 * leave one behind the way a pair of set-it-and-clear-it calls can.
 */
export const markHeld = (container: Container, held: Held | undefined): void => {
  container.alpha = held ? HELD_ALPHA : 1;
  container.tint = held?.isRefused === true ? PALETTE.error : 0xffffff;
};

/** A card in hand this frame, and whether the board would take it. */
export interface Held {
  isRefused: boolean;
}
