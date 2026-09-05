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
 * was aimed and then un-aimed leaves the document as it found it. A route key
 * holding `{}` is a difference the diff would report against a document nobody
 * meaningfully changed.
 */

/** The absence of a pin, spelled so a radio group can carry it. Not a fifth side. */
export const AUTOMATIC = "automatic";

/**
 * Which face of each card an edge leaves and arrives on.
 *
 * `EdgeRoute.from.side` and `to.side` have been in the schema and honoured by
 * the router since Phase 45 — _"a pin wins outright, and it is now the ONLY
 * thing that can put an edge on a side its neighbour does not face"_ — and the
 * only way to set one was to pull an edge off a port while creating it. Which
 * meant a side could be chosen once, at the moment of least information, and
 * never again.
 *
 * A side per END, because they are independent questions — an edge can be aimed
 * out of one card without any opinion about how it meets the other.
 */
export const SIDE_OPTIONS = [
  { value: AUTOMATIC, label: "Automatic" },
  { value: "top", label: "Top" },
  { value: "right", label: "Right" },
  { value: "bottom", label: "Bottom" },
  { value: "left", label: "Left" },
];

/** Whatever is left of a route, as the command that stores it — or removes it. */
const stored = (edgeId: string, route: EdgeRoute): Command =>
  route.from === undefined && route.to === undefined && route.via === undefined
    ? { op: "unsetEdgeRoute", edgeId }
    : { op: "setEdgeRoute", edgeId, route };

/**
 * Pin one end of an edge to a side, or hand that end back to the router.
 *
 * `AUTOMATIC` clears the key rather than writing a value, because it is the
 * absence of a pin: invariant 5 binds `routes` the way it binds `layout`, and an
 * edge nobody has aimed should carry nothing.
 */
export const pinEdgeSide = (
  design: Design,
  edgeId: string,
  end: "from" | "to",
  side: EdgeSide | typeof AUTOMATIC,
): { command: Command; label: string } | undefined => {
  if (!edgeById(design, edgeId)) return undefined;

  const route: EdgeRoute = { ...design.routes?.[edgeId] };
  if (side === AUTOMATIC) delete route[end];
  else route[end] = { side };

  return {
    command: stored(edgeId, route),
    label: `aimed the edge's ${end === "from" ? "start" : "end"}`,
  };
};

/** Hand an edge's middle back to the router, dropping the points it was pinned to. */
export const clearEdgeBends = (
  design: Design,
  edgeId: string,
): { command: Command; label: string } | undefined => {
  const route = design.routes?.[edgeId];
  if (!route?.via?.length) return undefined;

  const next: EdgeRoute = { ...route };
  delete next.via;

  return { command: stored(edgeId, next), label: "let the edge route itself" };
};
