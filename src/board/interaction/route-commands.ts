import { buildEdgeAttachments } from "@/board/edge-attachments";
import { isSameRoute } from "@/board/release-route";

import type { Design, EdgeRoute } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";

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
export const planRoute = (edgeId: string, route: EdgeRoute): Command =>
  route.from === undefined && route.to === undefined && route.waypoints === undefined
    ? { op: "unsetEdgeRoute", edgeId }
    : { op: "setEdgeRoute", edgeId, route };

/**
 * Hand an edge back to the board, whole. The board chooses both sides for where the cards
 * are now and writes them down, as it does for a new edge. The fixed ports and the bend go.
 *
 * **The one thing dragging cannot say.** Every other route decision is made by
 * putting something somewhere: dropping an end on a dot chooses that port,
 * sliding a segment writes the bend. None of those can say "your choice" about the
 * whole line, so it is the only route control left with a menu row.
 *
 * It writes the sides rather than removing the entry. An edge with no entry floats, so
 * a later move of either card chose its sides again, which E2 rules out. F8 in the
 * Phase 52 record.
 */
export const planResetEdgeRoute = (
  design: Design,
  edgeId: string,
  components: ReadonlyMap<string, ComponentDefinition>,
): { command: Command; label: string } | undefined => {
  const free: Design = {
    ...design,
    routes: Object.fromEntries(Object.entries(design.routes ?? {}).filter(([id]) => id !== edgeId)),
  };
  const attachment = buildEdgeAttachments(free, components).get(edgeId);
  if (!attachment) return undefined;

  const route: EdgeRoute = { from: { side: attachment.fromSide }, to: { side: attachment.toSide } };
  const current = design.routes?.[edgeId];
  if (current && isSameRoute(current, route)) return undefined;

  return { command: { op: "setEdgeRoute", edgeId, route }, label: "reset the route" };
};
