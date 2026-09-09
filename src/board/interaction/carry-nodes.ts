import { snapPoint } from "@/board/grid";

import type { SnapStep } from "@/board/grid";
import type { Point } from "@/board/projection";

/**
 * A card in hand, and where it would land.
 *
 * **Beside `drag-nodes.ts` rather than inside `viewport-controls.ts`**, on that
 * file's own precedent: what matters is where a carried selection goes, and
 * that is answerable without a canvas, a store or a pointer.
 */

export interface Carry {
  /** Where each carried card was when the gesture began, not last frame. */
  origins: ReadonlyMap<string, Point>;
  /** The card under the pointer at the grab. Its travel is what the rest follow. */
  grabbed: string;
}

/**
 * Where every carried card lands, for a travel measured from the GRAB.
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
 * puts each card on the ladder once; and `moveTo` re-snaps idempotently rather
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
 * already where they are, so it would dispatch. A carry normalises on its first
 * frame with a real delta, never on the grab.
 */
export const carriedTo = (carry: Carry, travel: Point, step: SnapStep): Map<string, Point> => {
  const held = carry.origins.get(carry.grabbed);
  if (!held) return new Map();

  const from = snapPoint(held, step);
  const to = snapPoint({ x: held.x + travel.x, y: held.y + travel.y }, step);
  const delta = { x: to.x - from.x, y: to.y - from.y };
  if (delta.x === 0 && delta.y === 0) return new Map();

  return new Map(
    [...carry.origins].map(([nodeId, origin]) => {
      const settled = snapPoint(origin, step);
      return [nodeId, { x: settled.x + delta.x, y: settled.y + delta.y }];
    }),
  );
};

/**
 * Where a nudged selection lands: on the ladder, then exactly one step over.
 *
 * A nudge is not a carry and must not borrow one. `carriedTo` derives its delta
 * from how far the grabbed card has travelled, which depends on where in its
 * cell that card started — right for a pointer, wrong for a key, where the
 * answer has to be one step every time whatever the phase.
 *
 * It shares the half that matters: `snapPoint(origin)` first, so an off-ladder
 * selection normalises once and then keeps its shape for ever after, rather than
 * converging a little on every press.
 */
export const nudgedTo = (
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
