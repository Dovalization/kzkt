import { PALETTE } from "./theme";

import type { RenderableNode } from "./graph-layer";
import type { Point, Projector } from "@/board/projection";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Container } from "pixi.js";

/**
 * The card in hand, as something to draw.
 *
 * Split out of `board-view.ts` on the file's own budget, and the seam is a real
 * one: a ghost is a card the DOCUMENT does not have, so everything about it —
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
export const GHOST_ID = "__placing";

/** A held component as one more thing to draw, or nothing to draw. */
export const toGhost = (
  placing: { component: string; at: Point; isRefused: boolean } | undefined,
  components: ReadonlyMap<string, ComponentDefinition>,
  projector: Projector,
): RenderableNode | undefined => {
  if (!placing) return undefined;

  const component = components.get(placing.component);
  if (!component) return undefined;

  const depth = projector.depthAt(placing.at);
  // Behind the camera, the same filter `renderableNodes` applies to a real one.
  if (depth <= 0) return undefined;

  return {
    id: GHOST_ID,
    position: placing.at,
    label: undefined,
    component,
    replicas: 1,
    autoscales: false,
    depth,
    state: undefined,
  };
};

/**
 * How faint a carried component is.
 *
 * Enough that the grid and anything under it still read through — the point of
 * positioning by hand is to see what you are about to cover — and not so faint
 * that its own figures stop being legible.
 *
 * **Raised from 0.5 on 2026-09-08**, when the ghost gained a red tint for a
 * refused spot: a tint MULTIPLIES, so at half alpha over a dark board the red
 * reached the label and the rows and left the card itself reading much as it
 * always had. The mark has to be legible to somebody looking for it, which is a
 * bar this board has already failed twice — see `PLACEMENT.md` E13.
 */
const GHOST_ALPHA = 0.7;

/**
 * A carried card, dimmed — and red where it cannot go.
 *
 * **Applied to the container rather than through the render path**, because
 * every function that draws part of a card would otherwise need a "this one is a
 * ghost" argument to say the same thing. One container per node, and both alpha
 * and tint composite the whole of it, card and glyphs together.
 *
 * **Red BEFORE the click rather than after it.** N4 asks for exactly that — "over
 * free space the ghost reads as placeable; over an occupied spot it reads as not,
 * before I let go rather than after" — and without it the only way to learn a
 * spot is refused is to click and read a toast, which is the finding-out-after
 * the rule exists to remove.
 */
export const markGhost = (container: Container, isRefused: boolean): void => {
  container.alpha = GHOST_ALPHA;
  container.tint = isRefused ? PALETTE.error : 0xffffff;
};
