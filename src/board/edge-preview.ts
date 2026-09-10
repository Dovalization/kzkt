import { type EndpointLookup, resolveEdgeAnchors } from "@/board/edge-anchors";
import { edgePath } from "@/board/edge-geometry";
import { pickAt } from "@/board/picking";

import type { Point, Projector } from "@/board/projection";
import type { Design, Edge, EdgeRoute, EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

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
export const PENDING_EDGE = "__kzkt_pending__";

/**
 * The node a loose end stands on while it is over nothing.
 *
 * **What it buys is the card the drag STARTED from.** An edge leaving a side
 * re-spaces what stays behind, and until there is a target there is no
 * provisional design to re-space it in — so the source went on drawing its old
 * arrangement while offering the dots of the new one, and the pending line left
 * from a slot none of its neighbours had made room for.
 *
 * Giving the loose end somewhere to be makes it an ordinary claim, and the
 * source re-spaces from the first frame of the drag exactly as the target does
 * once one is found. It is never drawn: `board-view` adds it to the lookup the
 * anchors resolve through and nowhere else, so nothing paints a card for it.
 */
export const PENDING_TARGET = "__kzkt_pending_target__";

export interface PendingEnd {
  /** The edge being re-pointed, or nothing while a new one is being pulled. */
  edgeId: string | undefined;
  /** Which end is moving. A new edge always moves its `to`. */
  end: "from" | "to";
  /** The end that stayed put — where a new edge would start. */
  anchor: { node: string; port: string | undefined; side: EdgeSide };
  /**
   * Where the loose end is being offered, or nothing while it is over open
   * board — see `PENDING_TARGET`.
   */
  onto?: { node: string; side: EdgeSide; slot?: number };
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
  const { edgeId, end, anchor } = pending;
  /*
   * Over open board the loose end lands on `PENDING_TARGET`, which is a place
   * rather than a card — so the side it arrives by is the router's to choose,
   * and fixing one would fix an edge at a node that does not exist.
   */
  const onto = pending.onto ?? { node: PENDING_TARGET, side: undefined };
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
   * Both sides fixed, because both are decided: the anchored end keeps the side
   * it is already drawn on, and the loose end takes the anchor it is over. A
   * preview that let the router re-choose either would jump as the pointer
   * moved, which is the opposite of what a preview is for.
   */
  const route: EdgeRoute = {
    ...design.routes?.[edge.id],
    /*
     * The PORT as well as the side, where the release named one.
     *
     * Without it the preview drew the line into whatever port the router picked for that
     * side, whichever dot the pointer was over — so the reader could not see which of the
     * five they were about to get until they let go, on a gesture whose whole new point
     * is that they choose.
     */
    ...(onto.side
      ? { [end]: { side: onto.side, ...(onto.slot === undefined ? {} : { slot: onto.slot }) } }
      : {}),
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
  // would show a line the release refuses to make. Over open board there is no
  // target to compare, and no route to draw either — the elbow takes over.
  if (!pending.onto || pending.onto.node === pending.anchor.node) return undefined;

  const provisional = designWithPendingEnd(design, pending);
  const id = pending.edgeId ?? PENDING_EDGE;
  const attachment = resolveEdgeAnchors(provisional, lookup).get(id);

  return attachment ? edgePath(attachment.from, attachment.to, attachment) : undefined;
};

/**
 * The anchor the pointer is on, if it is on one.
 *
 * **What the line will ACTUALLY attach to, which is what a preview owes the
 * reader.** Ended at the raw pointer, the pending line runs under the card it is
 * aimed at and vanishes there — every card wearing dots and nothing saying which
 * of them you are about to get. Snapped, the line jumps between anchors as the
 * pointer crosses them, so the choice is drawn before it is made rather than
 * discovered after the drop.
 *
 * **`pickAt`, which is the function the release itself calls**, on the showing
 * the release passes. It lived in `board.tsx` and passed `{ isHolding: true }`
 * alone, which was the whole showing it needed until a card stopped answering
 * `offersPorts` for itself: with one node deciding, a showing that names no
 * candidate offers no dots on any card, so this resolved a card's own face on
 * every dot it drew and the preview never routed at all. It is here rather than
 * beside its caller so a test can call THIS function — the hole the regression
 * went through was a test that reimplemented the caller and passed the
 * candidate the caller did not.
 *
 * `candidateNode` is the HELD one, off the store that `viewport-controls`
 * writes on every move. Re-deriving it here would drop the hysteresis that
 * keeps one card's ports while the pointer wanders, and the preview would
 * disagree with the release exactly at the margins the hysteresis exists for.
 */
export const anchorUnder = (
  world: Point,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  projector: Projector,
  candidateNode: string | undefined,
  /** The edge being re-pointed, whose own pin stays a target — `BoardShowing.heldEdge`. */
  heldEdge?: string,
): { node: string; point: Point; side: EdgeSide; slot?: number } | undefined => {
  const hit = pickAt(design, components, projector, projector.project(world), {
    isHolding: true,
    ...(candidateNode === undefined ? {} : { candidateNode }),
    ...(heldEdge === undefined ? {} : { heldEdge }),
  });

  return hit?.kind === "port"
    ? {
        node: hit.nodeId,
        point: hit.at,
        side: hit.anchorSide,
        ...(hit.slot === undefined ? {} : { slot: hit.slot }),
      }
    : undefined;
};
