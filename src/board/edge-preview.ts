import { type EndpointLookup, resolveEdgeAnchors } from "@/board/edge-anchors";
import { edgePath } from "@/board/edge-geometry";

import type { Point } from "@/board/projection";
import type { Design, Edge, EdgeRoute, EdgeSide } from "kzkt/design/design";

/**
 * The route an edge WOULD take, resolved against the design it would land in.
 *
 * **A preview that guesses is a preview that lies, and the two ways it lied were
 * both visible on one board.** Drawn to the side's existing anchor, a second
 * edge arriving at an occupied side came into the same point as the first —
 * where dropping it would separate them into two slots, so the reader was shown
 * one port and given two. And drawn as a straight-ish elbow to that point, the
 * line crossed the card it was aiming at, because avoiding cards is something
 * only the router does.
 *
 * Both go away for the same reason: this asks the ROUTER, on a design with the
 * pending edge already in it. What comes back is the path the release will draw,
 * not an approximation of it.
 *
 * The provisional design is thrown away immediately and nothing is dispatched —
 * a preview must not be able to change the document it is previewing.
 */

/** The id a not-yet-existing edge is resolved under. Never reaches a document. */
const PENDING_EDGE = "__kzkt_pending__";

export interface PendingEnd {
  /** The edge being re-pointed, or nothing while a new one is being pulled. */
  edgeId: string | undefined;
  /** Which end is moving. A new edge always moves its `to`. */
  end: "from" | "to";
  /** The end that stayed put — where a new edge would start. */
  anchor: { node: string; port: string | undefined; side: EdgeSide };
  /** Where the loose end is being offered. */
  onto: { node: string; side: EdgeSide };
}

/**
 * The design as it would be, with the pending end landed.
 *
 * Exported because the ROUTE is not the only thing that changes. An end leaving
 * a side re-spaces what stays behind, and an end arriving re-spaces what is
 * already there — so the two cards either side of a drag are drawn from this
 * too, and every edge on them sits where the release will put it rather than
 * where it sits now.
 *
 * Render-only. Nothing dispatches it, and a test asserts the design handed in
 * comes back untouched: a preview that could change the document it previews is
 * one nobody can trust.
 */
export const designWithPendingEnd = (design: Design, pending: PendingEnd): Design => {
  const { edgeId, end, anchor, onto } = pending;
  const other = end === "from" ? "to" : "from";

  const moved: Edge | undefined = edgeId
    ? design.edges.find((edge) => edge.id === edgeId)
    : undefined;

  const edge: Edge = moved
    ? { ...moved, [end]: { node: onto.node } }
    : {
        id: PENDING_EDGE,
        from: { node: anchor.node, ...(anchor.port ? { port: anchor.port } : {}) },
        to: { node: onto.node },
        mode: "sync",
        fanout: 1,
      };

  /*
   * Both sides pinned, because both are decided: the anchored end keeps the side
   * it is already drawn on, and the loose end takes the anchor it is over. A
   * preview that let the router re-choose either would jump as the pointer
   * moved, which is the opposite of what a preview is for.
   */
  const route: EdgeRoute = {
    ...design.routes?.[edge.id],
    [end]: { side: onto.side },
    [other]: { side: anchor.side },
  };

  return {
    ...design,
    edges: moved
      ? design.edges.map((each) => (each.id === edge.id ? edge : each))
      : [...design.edges, edge],
    routes: { ...design.routes, [edge.id]: route },
  };
};

export const previewRoute = (
  design: Design,
  lookup: EndpointLookup,
  pending: PendingEnd,
): Point[] | undefined => {
  // A self-loop is not a shape the router draws, and offering one as a preview
  // would show a line the release refuses to make.
  if (pending.onto.node === pending.anchor.node) return undefined;

  const provisional = designWithPendingEnd(design, pending);
  const id = pending.edgeId ?? PENDING_EDGE;
  const attachment = resolveEdgeAnchors(provisional, lookup).get(id);

  return attachment ? edgePath(attachment.from, attachment.to, attachment) : undefined;
};
