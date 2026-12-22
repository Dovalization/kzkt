import { toDrawnAttachments } from "@/board/drawn-attachment";
import { buildEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgeEndPatch } from "@/board/edge-end";
import { buildEdgePath } from "@/board/edge-geometry";
import { getOpenFooterDrop } from "@/board/node-frame";
import { getHitNodeId, pickAt } from "@/board/picking";
import { getRouteAfterRelease, getRouteForNewEdge } from "@/board/release-route";

import type { Point, Projector } from "@/board/projection";
import type { Design, Edge, EdgeRoute, EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * The route an edge WOULD take, resolved against the design it would land in.
 *
 * **A preview that guesses is a preview that lies, and the two ways it lied were
 * both visible on one board.** Drawn to the side's existing anchor, a second
 * edge arriving at an occupied side came into the same point as the first —
 * where dropping it would separate them into two slots, so the user was shown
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
  /**
   * The end that stayed put — where a new edge would start.
   *
   * Its node and port, and NOT its side. The preview used to fix the anchored end at
   * the side the drag started from, and the release did not: a new edge pulled from a
   * top dot was previewed leaving by the top and landed leaving by the facing side, and
   * an end being re-pointed had its far end's port re-derived for the whole drag. The
   * route comes from `getRouteAfterRelease` now, the same call the release makes.
   */
  pinnedEnd: { node: string; port: string | undefined };
  /**
   * Where the loose end is being offered, or nothing while it is over open
   * board — see `PENDING_TARGET`. A dot names a side and a port. A card's face
   * names neither, and the board chooses, as it does on release.
   */
  onto?: { node: string; side?: EdgeSide; slot?: number };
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
export const withPendingEnd = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  pending: PendingEnd,
): Design => {
  const { edgeId, end, pinnedEnd } = pending;
  /*
   * Over open board the loose end lands on `PENDING_TARGET`, which is a place
   * rather than a card — so the side it arrives by is the router's to choose,
   * and fixing one would fix an edge at a node that does not exist.
   */
  const onto = pending.onto ?? { node: PENDING_TARGET, side: undefined };

  const moved: Edge | undefined = edgeId
    ? design.edges.find((edge) => edge.id === edgeId)
    : undefined;

  const edge: Edge = moved
    ? { ...moved, ...buildEdgeEndPatch(end, { nodeId: onto.node }) }
    : {
        id: PENDING_EDGE,
        from: { nodeId: pinnedEnd.node, ...(pinnedEnd.port ? { port: pinnedEnd.port } : {}) },
        to: { nodeId: onto.node },
        mode: "sync",
        fanout: 1,
      };

  /*
   * The route the release will write, from the one function that decides it.
   *
   * Over a card, that is `getRouteAfterRelease` with the dot or the face the end is over.
   * Over open board there is no card to choose a side from, so the held end is simply
   * left to the router — its entry removed — and everything else on the edge, the far
   * end's port included, stays exactly as the document has it.
   */
  const current: EdgeRoute = { ...design.routes?.[edge.id] };
  const floated: EdgeRoute = { ...current };
  delete floated[end];
  const landing = pending.onto
    ? {
        ...(pending.onto.side === undefined ? {} : { side: pending.onto.side }),
        ...(pending.onto.slot === undefined ? {} : { slot: pending.onto.slot }),
      }
    : undefined;
  const route: EdgeRoute =
    landing === undefined
      ? floated
      : moved
        ? (getRouteAfterRelease(design, components, { edge, end, onto: landing }) ?? current)
        : (getRouteForNewEdge(design, components, edge, landing) ?? current);
  const routes = { ...design.routes };
  if (route.from === undefined && route.to === undefined && route.waypoints === undefined) {
    delete routes[edge.id];
  } else {
    routes[edge.id] = route;
  }

  return {
    ...design,
    edges: moved
      ? design.edges.map((each) => (each.id === edge.id ? edge : each))
      : [...design.edges, edge],
    ...(Object.keys(routes).length > 0 ? { routes } : {}),
  };
};

export const getPreviewPath = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  pending: PendingEnd,
  /** The footers drawn open, so a bottom end meets the card where the board draws it. */
  openFooterNodeIds: ReadonlySet<string>,
  /** The fleets the board draws — `BoardShowing.solvedReplicaCounts`. */
  solvedReplicaCounts: ReadonlyMap<string, number>,
): Point[] | undefined => {
  // A self-loop is not a shape the router draws, and offering one as a preview
  // would show a line the release refuses to make. Over open board there is no
  // target to compare, and no route to draw either — the elbow takes over.
  if (!pending.onto || pending.onto.node === pending.pinnedEnd.node) return undefined;

  const provisional = withPendingEnd(design, components, pending);
  const id = pending.edgeId ?? PENDING_EDGE;
  const attachment = toDrawnAttachments(
    provisional,
    buildEdgeAttachments(provisional, components),
    (nodeId) => getOpenFooterDrop(openFooterNodeIds, nodeId),
    solvedReplicaCounts,
  ).get(id);

  return attachment ? buildEdgePath(attachment.from, attachment.to, attachment) : undefined;
};

/**
 * What a drop here lands on: a dot, a card's face, or nothing.
 *
 * **A face is a landing, because the release says so.** `releaseNewEdge` and
 * `releaseEdgeEnd` connect on any hit that names a node, and only a dot names a
 * side. When this answered nothing over a face, the preview drew the line to the
 * pointer and the release attached it at the port the board chose, so the line
 * jumped on let-go (E1).
 *
 * **What the line will ACTUALLY attach to, which is what a preview owes the
 * user.** Ended at the raw pointer, the pending line runs under the card it is
 * aimed at and vanishes there — every card wearing dots and nothing saying which
 * of them you are about to get. Snapped, the line jumps between anchors as the
 * pointer crosses them, so the choice is drawn before it is made rather than
 * discovered after the drop.
 *
 * **`pickAt`, which is the function the release itself calls**, on the showing
 * the release passes. It lived in `board.tsx` and passed `{ isHoldingSomething: true }`
 * alone, which was the whole showing it needed until a card stopped answering
 * `isWithinRevealDistance` for itself: with one node deciding, a showing that names no
 * candidate offers no dots on any card, so this resolved a card's own face on
 * every dot it drew and the preview never routed at all. It is here rather than
 * beside its caller so a test can call THIS function — the hole the regression
 * went through was a test that reimplemented the caller and passed the
 * candidate the caller did not.
 *
 * `candidateNodeId` is the HELD one, off the gesture that `viewport-controls`
 * writes on every move. Re-deriving it here would drop the hysteresis that
 * keeps one card's ports while the pointer wanders, and the preview would
 * disagree with the release exactly at the margins the hysteresis exists for.
 */
export const findLandingUnder = (
  world: Point,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  projector: Projector,
  candidateNodeId: string | undefined,
  /** The footers drawn open, which the release reads too — `BoardShowing.openFooterNodeIds`. */
  openFooterNodeIds: ReadonlySet<string>,
  /** The edge being re-pointed, whose own fixed port stays a target — `BoardShowing.heldEdgeId`. */
  heldEdgeId?: string,
): { node: string; point?: Point; side?: EdgeSide; slot?: number } | undefined => {
  const hit = pickAt(design, components, projector, projector.project(world), {
    isHoldingSomething: true,
    openFooterNodeIds,
    ...(candidateNodeId === undefined ? {} : { candidateNodeId: candidateNodeId }),
    ...(heldEdgeId === undefined ? {} : { heldEdgeId: heldEdgeId }),
  });

  if (hit?.kind === "port")
    return {
      node: hit.nodeId,
      point: hit.at,
      side: hit.side,
      ...(hit.slot === undefined ? {} : { slot: hit.slot }),
    };

  const node = getHitNodeId(hit);
  return node === undefined ? undefined : { node };
};
