import { isVertical, ORTHOGONAL_STUB, step, turnCandidates, zigZag } from "./edge-geometry";
import { nodeBounds } from "./node-geometry";

import type { EdgeEndpoint } from "./edge-geometry";
import type { Point, WorldRect } from "./projection";
import type { Design, Edge } from "kzkt/design/design";
import type { Archetype } from "kzkt/registry/component";

/** The same lookup `edgeAnchors` takes, so every caller already holds one. */
export type EndpointLookup = (nodeId: string) => EdgeEndpoint | undefined;

/**
 * Where each edge meets each card, and which way it leaves.
 *
 * Resolved for the WHOLE design at once, the way `resolvePositions` is, because
 * neither half can be answered one edge at a time: a side is chosen from where
 * the other node sits, and the slot along that side depends on which other
 * edges chose it. An edge asked in isolation would land on top of its
 * neighbours.
 */

export type Side = "top" | "right" | "bottom" | "left";

/** Which side each end of an edge leaves and arrives on. */
export interface EdgeSides {
  fromSide: Side;
  toSide: Side;
  /**
   * The turns between the two stubs, chosen with every card in view.
   *
   * On the attachment rather than computed in `edgePath`, because avoiding a
   * card is a WHOLE-DESIGN question and that function knows two points. It is
   * also what keeps the drawn line, the flow, the apex and the hit test on one
   * answer: they all read the attachment.
   */
  via?: Point[];
}

export interface EdgeAttachment extends EdgeSides {
  from: Point;
  to: Point;
}

/**
 * Which sides an archetype will attach on, per direction.
 *
 * **By archetype rather than by component** — invariant 9's rule that
 * contributors set numbers and never behaviour, applied to geometry. Seven
 * entries is a set small enough to tune by looking at a board; fourteen
 * components would be fourteen chances to drift.
 *
 * **Uniform wherever uniform is right.** A proxy and a service both take
 * anything from anywhere, and making them differ would be difference for its
 * own sake. The two that constrain are `queue` and `stream`, and only because a
 * pipe that reads left to right is the shape carrying the meaning: a queue
 * drawn receiving from below stops looking like a buffer between two things.
 *
 * **Every archetype can emit, including `datastore`.** `storage.sql` declares
 * `ports.out: []`, which today makes change-data-capture, replication and a
 * store feeding a search index inexpressible — on a board that already ships a
 * search index with no way to say how data reaches it. `ports` ranks the
 * insertion menu; it does not gate the geometry. Invariant 7.
 */
const ALL_SIDES: readonly Side[] = ["top", "right", "bottom", "left"];
const PIPE = { in: ["left"] as const, out: ["right"] as const };

export const ARCHETYPE_SIDES: Record<Archetype, { in: readonly Side[]; out: readonly Side[] }> = {
  client: { in: ALL_SIDES, out: ALL_SIDES },
  proxy: { in: ALL_SIDES, out: ALL_SIDES },
  service: { in: ALL_SIDES, out: ALL_SIDES },
  datastore: { in: ALL_SIDES, out: ALL_SIDES },
  cache: { in: ALL_SIDES, out: ALL_SIDES },
  queue: PIPE,
  stream: PIPE,
};

/**
 * Every side of a card, ordered by how much the target lies in its direction.
 *
 * The first entry is the side that faces the target, and — this is the half that
 * was missing — **every fallback after it is the next best ACTUAL direction**
 * rather than a fixed second choice. A static table cannot know that: keyed only
 * on the winner, `top` had to name one of `left` and `right` as its runner-up
 * for every target above the card, so a source up and to the LEFT that found
 * `top` already taken arrived on the RIGHT, ran the whole width of the card
 * behind it, and turned back in.
 *
 * `left`/`right` first so an exact diagonal takes a horizontal side; the sort is
 * stable, so equal scores keep this order.
 */
const sidesTowards = (from: Point, towards: Point): Side[] => {
  const dx = towards.x - from.x;
  // World y grows toward the top of the screen, so a target with greater y is
  // above and wants the `top` side.
  const dy = towards.y - from.y;
  const reach: Record<Side, number> = { right: dx, left: -dx, top: dy, bottom: -dy };

  return (["right", "left", "top", "bottom"] as Side[]).sort(
    (left, right) => reach[right] - reach[left],
  );
};

/**
 * A point on a card's perimeter: which side, and how far along it.
 *
 * `along` runs 0 to 1 from the side's own start — left to right on the
 * horizontal sides, bottom to top on the vertical ones — so a slot is a
 * fraction rather than an index and a side never runs out.
 */
const pointOnSide = (position: Point, side: Side, along: number): Point => {
  /*
   * The CARD, not the wider box the hit test uses.
   *
   * `nodeHitBounds` adds the name above and the badge band below, and anchoring
   * there was tried: it keeps a top-side edge off the node's own label, and it
   * leaves both endpoints floating in empty space — the line stops short of the
   * card at both ends and reads as disconnected, which is a worse bug than the
   * one it fixed.
   *
   * An edge touches the card and passes BEHIND whatever decorates it. That
   * costs nothing, because the node layer draws over the edge layer already —
   * the same reason a line crossing a card disappears under it rather than
   * over it.
   *
   * The replica stack is the one thing this can no longer hide behind, and it
   * moved: `renderReplicaStacks` draws the ghosts UNDER the edges, so a busy
   * node no longer swallows the lines reaching it.
   */
  const box = nodeBounds(position);

  switch (side) {
    case "top":
      return { x: box.minX + (box.maxX - box.minX) * along, y: box.maxY };
    case "bottom":
      return { x: box.minX + (box.maxX - box.minX) * along, y: box.minY };
    case "left":
      return { x: box.minX, y: box.minY + (box.maxY - box.minY) * along };
    case "right":
      return { x: box.maxX, y: box.minY + (box.maxY - box.minY) * along };
  }
};

interface Claim {
  edgeId: string;
  end: "from" | "to";
  nodeId: string;
  side: Side;
  /** Where the OTHER end of this edge is, which is what orders the slots. */
  towards: Point;
}

/**
 * Which side each end of each edge wants, with a node's two directions kept
 * apart.
 *
 * **A side carries one direction, decided by whichever edge claims it first.**
 * That is "a port cannot be both an input and an output", generalised to the
 * thing that actually exists on a card. Several edges may converge on one input
 * side; nothing may leave it. Ties break by edge order, which is stable because
 * `canonicalDesignForm` sorts the array.
 */
const claimSides = (design: Design, lookup: EndpointLookup): Claim[] => {
  const directionBySide = new Map<string, "in" | "out">();

  const claim = (
    edge: Edge,
    end: "from" | "to",
    nodeId: string,
    otherId: string,
  ): Claim | undefined => {
    const here = lookup(nodeId);
    const other = lookup(otherId);
    if (!here || !other) return undefined;

    const at = here.position;
    const towards = other.position;
    const archetype: Archetype | undefined = here.component?.archetype;
    const direction = end === "from" ? "out" : "in";
    const allowed = archetype ? ARCHETYPE_SIDES[archetype][direction] : ALL_SIDES;

    /*
     * A pinned side wins outright, including over the archetype's own list and
     * over a side already taken the other way.
     *
     * Somebody aimed this edge deliberately, and a generator quietly moving it
     * back is worse than a board that looks briefly odd — the override exists
     * precisely for the cases the generator gets wrong. A pin that produces a
     * questionable shape is a rule's business, not this function's; invariant 7.
     */
    const pinned = design.routes?.[edge.id]?.[end]?.side;

    // Otherwise: the best allowed side this node is not already using the
    // other way.
    const preferred = sidesTowards(at, towards).filter((side) => allowed.includes(side));
    const free = preferred.find(
      (side) => (directionBySide.get(`${nodeId}:${side}`) ?? direction) === direction,
    );
    const side = pinned ?? free ?? preferred[0] ?? "right";

    directionBySide.set(`${nodeId}:${side}`, direction);

    return { edgeId: edge.id, end, nodeId, side, towards };
  };

  return design.edges.flatMap((edge) => {
    const from = claim(edge, "from", edge.from.node, edge.to.node);
    const to = claim(edge, "to", edge.to.node, edge.from.node);

    return from && to ? [from, to] : [];
  });
};

/**
 * Every edge's two attachment points, sides chosen and slots spread.
 *
 * Slots are DERIVED rather than declared: the edges landing on one side share
 * it evenly, ordered by where their far ends sit along that side's own axis, so
 * two edges never cross on their way out and a side never fills up. Fixed
 * anchor points were the alternative and fail in both directions at once — they
 * run out on a busy node and draw empty sockets on a quiet one.
 */
export function resolveEdgeAnchors(
  design: Design,
  lookup: EndpointLookup,
): Map<string, EdgeAttachment> {
  const claims = claimSides(design, lookup);

  const bySide = claims.reduce<Map<string, Claim[]>>((grouped, entry) => {
    const key = `${entry.nodeId}:${entry.side}`;
    return grouped.set(key, [...(grouped.get(key) ?? []), entry]);
  }, new Map());

  const placed = new Map<string, Point>();

  bySide.forEach((sharing, key) => {
    const side = sharing[0]?.side ?? "right";
    // Along the side's own axis, so edges leaving toward higher ground attach
    // higher and their lines do not cross between the card and the fan.
    const ordered = [...sharing].sort((left, right) =>
      side === "top" || side === "bottom"
        ? left.towards.x - right.towards.x
        : left.towards.y - right.towards.y,
    );

    ordered.forEach((entry, index) => {
      const at = lookup(entry.nodeId)?.position;
      if (!at) return;

      placed.set(
        `${entry.edgeId}:${entry.end}`,
        pointOnSide(at, side, (index + 1) / (ordered.length + 1)),
      );
    });

    // `key` is only the grouping identity; the side came off the claims.
    void key;
  });

  /*
   * Every card, once — **including the two this edge joins.**
   *
   * They were excluded, on the reading that a stub starting ON a card cannot
   * avoid it. That is true of the stubs and false of the run between them: an
   * edge arriving on a card's left, from a source directly above it, dropped
   * through the whole card and turned back out to reach its own anchor. The
   * stubs cost nothing to include, because `overlapAlong` measures a segment
   * leaving a boundary as zero overlap — so only the run is ever scored, which
   * is the part that could have gone elsewhere.
   */
  const cards = design.nodes.flatMap((node) => {
    const at = lookup(node.id)?.position;
    return at ? [nodeBounds(at)] : [];
  });

  return design.edges.reduce<Map<string, EdgeAttachment>>((attachments, edge) => {
    const from = placed.get(`${edge.id}:from`);
    const to = placed.get(`${edge.id}:to`);
    const fromSide = claims.find((c) => c.edgeId === edge.id && c.end === "from")?.side;
    const toSide = claims.find((c) => c.edgeId === edge.id && c.end === "to")?.side;
    if (!from || !to || !fromSide || !toSide) return attachments;

    return attachments.set(edge.id, {
      from,
      fromSide,
      to,
      toSide,
      via: clearTurns(from, fromSide, to, toSide, cards),
    });
  }, new Map());
}

/** How much of a segment a rectangle covers, in world units along that segment. */
const overlapAlong = (from: Point, to: Point, box: WorldRect): number => {
  const isHorizontal = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
  const along = isHorizontal ? [from.x, to.x] : [from.y, to.y];
  const across = isHorizontal ? from.y : from.x;
  const acrossSpan = isHorizontal ? [box.minY, box.maxY] : [box.minX, box.maxX];
  const alongSpan = isHorizontal ? [box.minX, box.maxX] : [box.minY, box.maxY];

  if (across < (acrossSpan[0] ?? 0) || across > (acrossSpan[1] ?? 0)) return 0;

  const low = Math.max(Math.min(...along), alongSpan[0] ?? 0);
  const high = Math.min(Math.max(...along), alongSpan[1] ?? 0);

  return Math.max(0, high - low);
};

/**
 * The turns between two stubs, picked so the run between them clears the cards.
 *
 * **This is the whole of obstacle avoidance, and it is deliberately small.** Both
 * stub pairs leave exactly one free number, so the search is over that one
 * coordinate and nothing else — a Z where the two stubs share an axis, and where
 * they do not, the same two turns with the second one landing on the arriving
 * stub's own line.
 *
 * **The single-corner L is a member of that family rather than a different
 * shape**, which is what makes one search cover both: it is the candidate at the
 * arriving stub's own coordinate, where `dedupe` folds the two turns into one.
 * Reading it as its own case is what let an edge cut through the card it was
 * arriving at — there was no freedom to search because the shape looked fixed.
 *
 * Scored by how much card a route COVERS rather than by whether it is clear,
 * for the reason the edge chip's placement search learned: on a dense board
 * nothing is clear, and "take the first candidate" then parks the line
 * somewhere absurd. Least-covered degrades into a near miss instead.
 */
const clearTurns = (
  from: Point,
  fromSide: Side,
  to: Point,
  toSide: Side,
  obstacles: readonly WorldRect[],
): Point[] => {
  const leaving = step(from, fromSide, ORTHOGONAL_STUB);
  const arriving = step(to, toSide, ORTHOGONAL_STUB);
  const isOnVerticalAxis = isVertical(fromSide);
  const along = (point: Point): number => (isOnVerticalAxis ? point.y : point.x);

  const covered = (turns: Point[]): number =>
    [leaving, ...turns, arriving].reduce((total, point, index, path) => {
      const previous = path[index - 1];
      if (!previous) return total;

      return total + obstacles.reduce((run, box) => run + overlapAlong(previous, point, box), 0);
    }, 0);

  // The expected shape first, so it wins whenever nothing is in the way and ties
  // go to it: the midpoint for a Z, the plain corner for the other pair.
  const spread = turnCandidates(along(leaving), along(arriving));
  const candidates =
    isVertical(fromSide) === isVertical(toSide) ? spread : [along(arriving), ...spread];

  const scored = candidates.map((at) => {
    const turns = zigZag(leaving, arriving, isOnVerticalAxis, at);
    return { turns, covered: covered(turns) };
  });

  const best = scored.reduce((winner, candidate) =>
    candidate.covered < winner.covered ? candidate : winner,
  );

  return best.turns;
};

/**
 * Which sides of a node an edge could be dragged FROM, and where each sits.
 *
 * **The affordance has to match the board, and for a while it did not.** Ports
 * were drawn on the left and right only — `portAnchors`, unchanged since before
 * anchors went to four sides — so a card offered two places to start a drag
 * while its existing edges demonstrably left from four. The dots contradicted
 * the lines beside them.
 *
 * Two things narrow the list. The archetype's own `out` sides, so a queue still
 * reads as a pipe and only offers its right. And any side already RECEIVING,
 * because a side carries one direction: several edges may converge on an input,
 * nothing may leave it. That rule lives here, in what the editor offers, rather
 * than in the schema — `CLAUDE.md` forbids a validation gate, and invariant 7
 * says a questionable topology gets a rule rather than a refusal, so a
 * hand-written file that does this still loads, simulates and draws.
 */
export const candidateAnchors = (
  design: Design,
  lookup: EndpointLookup,
  nodeId: string,
  attachments: ReadonlyMap<string, EdgeAttachment>,
): { side: Side; point: Point }[] => {
  const here = lookup(nodeId);
  if (!here) return [];

  const archetype: Archetype | undefined = here.component?.archetype;
  const allowed = archetype ? ARCHETYPE_SIDES[archetype].out : ALL_SIDES;

  // Sides this node is already receiving on, which nothing may leave from.
  const receiving = new Set(
    design.edges.flatMap((edge) => {
      const attachment = attachments.get(edge.id);
      return attachment && edge.to.node === nodeId ? [attachment.toSide] : [];
    }),
  );

  return allowed
    .filter((side) => !receiving.has(side))
    .map((side) => ({ side, point: pointOnSide(here.position, side, 0.5) }));
};
