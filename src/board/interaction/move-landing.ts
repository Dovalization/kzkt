import { snapPoint } from "@/board/grid";
import { buildPlacedNodes } from "@/board/layout";

import type { SnapStep } from "@/board/grid";
import type { Point } from "@/board/projection";
import type { Design, LayoutHint } from "kzkt/design/design";

/**
 * A card in hand, and where it would land.
 *
 * **Beside `move-nodes.ts` rather than inside `viewport-controls.ts`**, on that
 * file's own precedent: what matters is where a moved selection goes, and
 * that is answerable without a canvas, a store or a pointer.
 */

export interface MoveGrab {
  /** Where each moved card was when the gesture began, not last frame. */
  origins: ReadonlyMap<string, Point>;
  /** The card under the pointer at the grab. Its travel is what the rest follow. */
  grabbed: string;
}

/**
 * Where every moved card lands, for a travel measured from the GRAB.
 *
 * **Cumulative from the grab, not from last frame — and that is NOT what makes a
 * selection rigid, which is worth stating because it was the reason given.**
 * `scope-node-placement.md` §2 measured a selection changing shape by half a step
 * and named the per-frame delta as the cause. Measured again against this
 * function, both rules give the same answer at every snap step: the old one
 * normalised on its first emitted frame and was exact afterwards, because once
 * every card shares a phase a common delta moves them all identically. The
 * deformation the audit measured is that first frame, and the decision below
 * accepts it rather than removing it.
 *
 * **What measuring from the grab actually buys is a landing you can ask about
 * before committing to it.** A per-frame delta only exists in the instant it is
 * applied; a travel from the grab is a pure function of where the pointer is now,
 * so the same call answers "where would these cards land" for the ghost, for
 * N4's clearance test, and for a refusal that keeps the card in hand. Phase 49
 * needs all three, and none of them can dispatch to find out.
 *
 * **The formula is `snapPoint(origin) + snappedDelta`** _(decided 2026-09-08)_,
 * where the delta is the GRABBED card's snapped travel. The grid is uniform, so
 * a snapped delta preserves every relative offset exactly; `snapPoint(origin)`
 * puts each card on the ladder once; and `planMove` re-snaps idempotently rather
 * than converging anything.
 *
 * The alternative was writing off-ladder coordinates for the followers, which
 * would have needed an escape hatch through the one funnel that guarantees a
 * quantised coordinate. This needs none: every destination here is already on
 * the ladder by construction.
 *
 * **The cost, stated: a one-time deformation of a mixed-phase selection**, up to
 * half a step per card, paid on the first move and inside that move's own undo.
 * It is the same first-principle violation N4a complains about, spent once and
 * visibly, against a version spent silently on every drag for ever.
 *
 * **Nothing at a zero delta, and that is the trap this rule leaves.** At zero the
 * formula still reads `snapPoint(origin)`, so a nudge under half a step would
 * normalise a selection without moving it — and the caller skips only cards
 * already where they are, so it would dispatch. A move normalises on its first
 * frame with a real delta, never on the grab.
 */
export const buildLandingPositions = (
  grab: MoveGrab,
  travel: Point,
  step: SnapStep,
): Map<string, Point> => {
  const grabbedOrigin = grab.origins.get(grab.grabbed);
  if (!grabbedOrigin) return new Map();

  const from = snapPoint(grabbedOrigin, step);
  const to = snapPoint({ x: grabbedOrigin.x + travel.x, y: grabbedOrigin.y + travel.y }, step);
  const delta = { x: to.x - from.x, y: to.y - from.y };
  if (delta.x === 0 && delta.y === 0) return new Map();

  return new Map(
    [...grab.origins].map(([nodeId, origin]) => {
      const settled = snapPoint(origin, step);
      return [nodeId, { x: settled.x + delta.x, y: settled.y + delta.y }];
    }),
  );
};

/**
 * Where a nudged selection lands: on the ladder, then exactly one step over.
 *
 * A nudge is not a move and must not borrow one. `buildLandingPositions` derives its delta
 * from how far the grabbed card has travelled, which depends on where in its
 * cell that card started — right for a pointer, wrong for a key, where the
 * answer has to be one step every time whatever the phase.
 *
 * It shares the half that matters: `snapPoint(origin)` first, so an off-ladder
 * selection normalises once and then keeps its shape for ever after, rather than
 * converging a little on every press.
 */
export const buildNudgedPositions = (
  positions: ReadonlyMap<string, Point>,
  nodeIds: readonly string[],
  by: Point,
): Map<string, Point> =>
  new Map(
    nodeIds.flatMap((nodeId) => {
      const origin = positions.get(nodeId);
      return origin ? [[nodeId, { x: origin.x + by.x, y: origin.y + by.y }] as const] : [];
    }),
  );

/**
 * The document as a move would leave it, for the renderer to draw.
 *
 * **A whole `Design` rather than an overlay**, because a moved card's
 * provisional change IS a position, and eight readers take positions from the
 * design they are handed — edges, group panels, edge labels, highlights. Push
 * the positions and every one of them follows for nothing. An overlay carrying
 * only the moved ids would leave each edge attached to where its card used to
 * be while the card itself floated away.
 *
 * **The moved cards paint in front, which is free rather than a second
 * mechanism.** `LayoutHint.layer` already decides paint order and `buildPlacedNodes`
 * already sorts by it for the painter and the picker at once, so lifting the
 * move above the highest layer in the design is a sidecar edit like the
 * position beside it. They keep their own relative order rather than collapsing
 * onto one layer, which is the same care `planBringToFront` takes.
 *
 * Nothing here reaches a command: the commit is built against the REAL design,
 * so the lift lasts exactly as long as the gesture does.
 */
export const withMovedNodes = (
  design: Design,
  landing: ReadonlyMap<string, Point>,
  step: SnapStep,
): Design => {
  // In paint order, so a move of several cards keeps the order it already had
  // rather than being re-sorted by whatever the map iterates in.
  const placed = buildPlacedNodes(design);
  const movedNodes = placed.flatMap(({ node }) => {
    const landingPosition = landing.get(node.id);
    return landingPosition ? [{ nodeId: node.id, landingPosition }] : [];
  });
  if (movedNodes.length === 0) return design;

  const top = placed.reduce(
    (highest, { node }) => Math.max(highest, design.layout?.[node.id]?.layer ?? 0),
    0,
  );

  return {
    ...design,
    layout: movedNodes.reduce<Record<string, LayoutHint>>(
      (layout, { nodeId, landingPosition }, index) => ({
        ...layout,
        // Snapped for the reason `planMove` snaps: this is a preview of what the
        // commit writes, and a preview off the ladder would jump on the drop.
        [nodeId]: {
          ...layout[nodeId],
          ...snapPoint(landingPosition, step),
          layer: top + 1 + index,
        },
      }),
      { ...design.layout },
    ),
  };
};
