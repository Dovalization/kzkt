import { edgeById } from "kzkt/design/lookup";

import type { EdgeSide } from "@/board/picking";
import type { Design, EdgeRoute } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * Changing how an edge is DRAWN, as commands.
 *
 * Beside `layer-commands.ts` and for the same reason: both write a sidecar
 * rather than anything the solver reads, both are pure functions of a design and
 * a selection, and both exist so the menu that calls them holds no logic of its
 * own. `routes` is bound by invariants 5 and 11 exactly as `layout` is — delete
 * it and every edge falls back to the generated shape, and it stays out of
 * `canonicalDesignForm`, so none of this changes what a design compares as.
 *
 * **They return `unsetEdgeRoute` the moment the entry empties**, so an edge that
 * was fixed and then floating leaves the document as it found it. A route key
 * holding `{}` is a difference the diff would report against a document nobody
 * meaningfully changed.
 */

/** The absence of a fixed side, spelled so a caller can pass it. Not a fifth side. */
export const AUTOMATIC = "automatic";

/** Whatever is left of a route, as the command that stores it — or removes it. */
const stored = (edgeId: string, route: EdgeRoute): Command =>
  route.from === undefined && route.to === undefined && route.via === undefined
    ? { op: "unsetEdgeRoute", edgeId }
    : { op: "setEdgeRoute", edgeId, route };

/**
 * Fix one end of an edge to a side, or hand that end back to the router.
 *
 * `AUTOMATIC` clears the key rather than writing a value, because it is the
 * absence of a fixed side: invariant 5 binds `routes` the way it binds `layout`, and an
 * edge nobody has fixed should carry nothing.
 */
export const fixEdgeSide = (
  design: Design,
  edgeId: string,
  end: "from" | "to",
  side: EdgeSide | typeof AUTOMATIC,
  /**
   * Which port on that side, where the reader named one.
   *
   * Absent leaves the choice to the router, and — this is the part that matters — it also
   * CLEARS a slot that was there. Dropping an end on a side's face means "this side,
   * anywhere", and a pin that survived that would be a decision nobody could take back
   * with the gesture that made it.
   */
  slot?: number,
): { command: Command; label: string } | undefined => {
  if (!edgeById(design, edgeId)) return undefined;

  const route: EdgeRoute = { ...design.routes?.[edgeId] };
  if (side === AUTOMATIC) delete route[end];
  else route[end] = { side, ...(slot === undefined ? {} : { slot }) };

  return {
    command: stored(edgeId, route),
    label: `fixed the edge's ${end === "from" ? "start" : "end"}`,
  };
};

/**
 * Hand an edge back to the router entirely — sides, bends and all.
 *
 * **The one thing dragging cannot say.** Every other route decision is made by
 * putting something somewhere: dropping an end on a side fixes that side,
 * sliding a segment writes the bend. None of those can express "no opinion", which
 * is an absence rather than a place, so it is the only route control left with
 * a menu row — and it clears the whole entry rather than one part of it,
 * because a menu of parts is the thing that got too big.
 */
export const clearEdgeRoute = (
  design: Design,
  edgeId: string,
): { command: Command; label: string } | undefined => {
  const route = design.routes?.[edgeId];
  if (!route || (route.from === undefined && route.to === undefined && !route.via?.length)) {
    return undefined;
  }

  return { command: { op: "unsetEdgeRoute", edgeId }, label: "let the edge route itself" };
};

/**
 * Drop an edge's waypoints and keep the ends it was fixed to.
 *
 * **`via` is the one part of a route that goes stale.** It holds world
 * coordinates, so moving either endpoint leaves a bend describing where the
 * cards were; a fixed SIDE is as true after the move as before it. Unsetting
 * the whole entry — which is what a move did — took the sides with it for a
 * reason that only ever applied to the bend.
 */
export const dropEdgeWaypoints = (design: Design, edgeId: string): Command | undefined => {
  const route = design.routes?.[edgeId];
  if (!route?.via?.length) return undefined;

  const ends: EdgeRoute = { ...route };
  delete ends.via;

  return stored(edgeId, ends);
};

/**
 * Hand ONE end back to the router, and drop the bend with it.
 *
 * What an edge loses when the card on that end is re-laid under it and the card
 * on the other end is not: the fixed side on the moved end was a decision about a
 * layout that no longer exists, and `via` holds world coordinates for where
 * that card was. The other end keeps its fixed side — that card did not move, and
 * the fixed side is a decision about it.
 *
 * One command rather than `fixEdgeSide(…, AUTOMATIC)` followed by
 * `dropEdgeWaypoints`, because each of those rebuilds the route from the
 * document: the second would put back what the first took out.
 */
export const releaseEdgeEnd = (
  design: Design,
  edgeId: string,
  end: "from" | "to",
): Command | undefined => {
  const route = design.routes?.[edgeId];
  if (!route || (route[end] === undefined && !route.via?.length)) return undefined;

  const kept: EdgeRoute = { ...route };
  delete kept[end];
  delete kept.via;

  return stored(edgeId, kept);
};
