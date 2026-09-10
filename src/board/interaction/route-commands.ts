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

/** Whatever is left of a route, as the command that stores it — or removes it. */
export const stored = (edgeId: string, route: EdgeRoute): Command =>
  route.from === undefined && route.to === undefined && route.via === undefined
    ? { op: "unsetEdgeRoute", edgeId }
    : { op: "setEdgeRoute", edgeId, route };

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
