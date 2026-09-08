import { isVertical, ORTHOGONAL_STUB, step, turnCandidates, zigZag } from "./edge-geometry";
import { resolvePositions } from "./layout";
import { drawnNodeBounds, drawnNodeExtent } from "./node-frame";
import { nodeBounds } from "./node-geometry";

import type { EdgeEndpoint } from "./edge-geometry";
import type { Point, WorldRect } from "./projection";
import type { Design, Edge } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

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
  /**
   * How far each end stands off its card before turning, when it is not the
   * plain `ORTHOGONAL_STUB`.
   *
   * **Nested, so a fan of edges arriving on one side stops reading as a comb.**
   * Every edge on a side used to turn one stub out, which put every turn on a
   * single line hard against the card — three edges into the Object Store made
   * three corners isStacked in twenty-four units. Standing each one a little
   * further off than the last nests the approaches instead, which is what
   * `libavoid` calls nudging.
   *
   * On the attachment for the reason `via` is: the offset depends on which
   * OTHER edges chose that side, which `edgePath` cannot know from two points —
   * and the renderer and the hit test have to agree about it to the world unit.
   */
  fromStub?: number;
  toStub?: number;
}

export interface EdgeAttachment extends EdgeSides {
  from: Point;
  to: Point;
}

/**
 * The side of a card that faces a point.
 *
 * **Nothing overrides this, which is the whole of how a side gets chosen.** A
 * table of which sides each archetype would attach on sat here and is gone: it
 * could only ever act by CONTRADICTING the layout, because filtering the
 * facing side out is the one case where the answer changes. When it agreed it
 * was redundant, and it agreed everywhere in the corpus — swapping the queue and
 * stream entries for all four sides moved not one anchor in any starter.
 *
 * What it was defending was a queue reading left to right, and the board never
 * drew a pipe to be consistent with: `render/` keys on archetype in two places,
 * which figures a card shows and which icon it gets. The registry's own `ports`
 * says how many ins and outs a component has, by name, and this file already
 * argued that `ports` ranks the insertion menu rather than gating the geometry
 * — `storage.sql` declares no `out` and must still be able to feed a search
 * index. Invariant 7.
 *
 * **A MIXED pair was tried here and measured out.** Cards overlapping on
 * neither axis are diagonal, and an L — out of the source's bottom, into the
 * target's side — draws them with one bend where this needs two, the first of
 * which is a stub hugging the card it just left. It is the better shape and it
 * is not free: a vertical leg travels along the target's own ROW, which in a
 * columnar layout is the row other cards sit on, so it clips their labels and
 * badge rows. Measured at 336 units of band crossing on `checkout.fan-out` as
 * authored against 0, and four of the five starters worse.
 *
 * The cost is structural rather than a tuning failure — the search has freedom
 * in a mixed pair and still cannot find clear ground, because the row IS
 * occupied. Lifting it needs the band to be only as wide as it is drawn, which
 * is the stability this file gave up on purpose: reserving per finding would
 * move every route the moment the traffic slider made a badge appear.
 *
 * `docs/scoping/scope-layered-layout.md` has the numbers.
 *
 * **A vertical pair only when the cards actually sit above one another.** It was
 * whichever direction reached furthest, on the centres — and that made the
 * choice depend on a distance rather than on a relationship. Two nodes a column
 * apart got `right`/`left` until something pushed one of them far enough down,
 * and then the same edge flipped to `bottom`/`top` without its own ends having
 * moved relative to each other.
 *
 * The band this layout puts async work in is exactly that "something": its
 * offset is measured from the tallest column on either side, so an unrelated
 * column gaining a node could flip an edge onto a different pair of sides. On
 * the nine-node pipeline it did — `app -> queue` was the ONE edge in the design
 * whose centre delta was taller than it was wide, and it entered its target from
 * the top while the identically-placed `queue -> worker` entered from the left.
 *
 * Overlap is measured on what a node DRAWS, which is why the two axes use
 * different extents: a label and a badge row add height and no width. Where the
 * cards overlap both ways they are on top of each other, and the old
 * reaches-furthest rule breaks the tie — `left`/`right` still lead so an exact
 * diagonal takes a side rather than a corner.
 *
 * Worth the change on the numbers as well as the reading: it took band crossing
 * on the pipeline from 55 units to 0, and made every auto-laid starter in the
 * corpus clear of both cards and bands. The 55 had been written off twice as
 * stub length near the anchors that no spacing could remove — it was this.
 */
const facing = (from: Point, towards: Point): Side => {
  const dx = towards.x - from.x;
  // World y grows toward the top of the screen, so a target with greater y is
  // above and wants the `top` side.
  const dy = towards.y - from.y;
  const extent = drawnNodeExtent();
  const isSideBySide = Math.abs(dy) < extent.height;
  const isStacked = Math.abs(dx) < extent.width;

  if (!isStacked) return dx > 0 ? "right" : "left";
  if (!isSideBySide) return dy > 0 ? "top" : "bottom";

  const reach: Record<Side, number> = { right: dx, left: -dx, top: dy, bottom: -dy };

  return (["right", "left", "top", "bottom"] as Side[]).reduce((best, side) =>
    reach[side] > reach[best] ? side : best,
  );
};

/**
 * Slots along one side, spread symmetrically about its centre.
 *
 * One edge sits in the middle; two sit at a third and two thirds; n divide the
 * side into n+1. The order is the caller's — it sorts along the side's own axis
 * so lines do not cross between the card and the fan — and this only decides
 * how far apart they sit.
 *
 * **This reverses the previous rule and is worth knowing why.** Each slot used
 * to ASK for the coordinate its far end sat at, and the answers were then
 * separated: an edge that wanted somewhere nobody else did got it exactly,
 * which kept a lone long edge perfectly straight. The cost is that a card's
 * ports then sit wherever the traffic happened to pull them — two edges on one
 * side bunched at whichever end their targets were, which reads as a mistake in
 * the drawing rather than as a consequence of the drawing.
 *
 * Symmetric is the call _(2026-09-05)_, and it buys back a smaller version of
 * the same straightness problem: a long horizontal segment now arrives at a slot
 * chosen without reference to where it came from, so it may step a few units
 * sideways at the very end. That step is bounded by the side's own width, and a
 * card whose ports are evenly spaced is legible in a way one whose ports drift
 * is not.
 */
export const slotsAlong = (span: { low: number; high: number }, count: number): number[] => {
  /*
   * A fixed pitch, centred — not the span cut into `count + 1`.
   *
   * Dividing the span made the spacing a function of how many edges a side
   * carries, so every dot got closer as the board grew: three on a card's short
   * side landed eighteen units apart, and a dot is sixteen across. Two units of
   * air reads as one lumpy mark rather than three, and the one under the pointer
   * grows into both its neighbours.
   *
   * `SLOT_PITCH` is a grid step, which is the same argument `LANE_PITCH` and
   * `STUB_PITCH` already make: two things a step apart read as two. The span
   * only sets a CEILING now — a side with more edges than fit compresses to
   * share what room there is, which is the case that has to give way somewhere.
   */
  const room = span.high - span.low;
  const pitch = Math.min(SLOT_PITCH, room / Math.max(1, count - 1));
  const middle = (span.low + span.high) / 2;
  const first = middle - (pitch * (count - 1)) / 2;

  return Array.from({ length: count }, (_, index) => first + index * pitch);
};

/**
 * A point on a card's perimeter: which side, and how far along it.
 *
 * `along` runs 0 to 1 from the side's own start — left to right on the
 * horizontal sides, bottom to top on the vertical ones — so a slot is a
 * fraction rather than an index and a side never runs out.
 */
export const pointOnSide = (position: Point, side: Side, along: number): Point => {
  /*
   * The CARD, not the wider box the hit test uses.
   *
   * `drawnNodeBounds` adds the name above and the badge band below, and anchoring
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
 * Which side each end of each edge wants.
 *
 * **A port carries one direction; a side carries as many as it likes.** The
 * exclusivity is real and it needs no bookkeeping, because a port IS a slot and
 * `resolveEdgeAnchors` derives a distinct one per edge — an arrival and a
 * departure sharing a side simply land at different fractions along it.
 *
 * It was enforced a side at a time and that was the wrong grain. A card whose
 * top already emitted could not also receive from directly above, so the
 * arriving edge was pushed onto a horizontal side and had to travel around to
 * reach it — a detour to honour a constraint that was never about sides.
 */
export const claimSides = (design: Design, lookup: EndpointLookup): Claim[] => {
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

    /*
     * A pin wins outright, and it is now the ONLY thing that can put an edge on
     * a side its neighbour does not face.
     *
     * Somebody aimed this edge deliberately, and a generator quietly moving it
     * back is worse than a board that looks briefly odd — the override exists
     * precisely for the cases the generator gets wrong. A pin that produces a
     * questionable shape is a rule's business, not this function's; invariant 7.
     */
    const pinned = design.routes?.[edge.id]?.[end]?.side;

    /*
     * Where this end's line actually heads, which is the far node only for an
     * edge nobody has routed. An edge carrying waypoints turns onto the first
     * of them immediately, so a slot aimed at the far node lands a few units
     * off the corridor and spends the difference on a step nobody wanted.
     *
     * The SIDE is still chosen from the two nodes: which face an edge leaves by
     * is a fact about the two cards, and a corridor is a consequence of it.
     */
    return {
      edgeId: edge.id,
      end,
      nodeId,
      side: pinned ?? facing(at, towards),
      towards,
    };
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
/**
 * Which declared waypoints an edge actually walks through, by index.
 *
 * Waypoints that lie PAST the stub they are heading for are dropped.
 *
 * A route is written by the layout, which knows where the two cards are and not
 * how far off them this particular edge stands: a side carrying three edges
 * nests them a lane apart, so the third's stub is 72 out where the corridor
 * exit was placed for 24. Walking to the waypoint and then back to the stub
 * draws a reversal — the line goes right, then left, then in, which is the
 * "broken" shape rather than a long way round.
 *
 * Trimmed rather than clamped: a waypoint past the stub has nothing left to
 * say, and moving it would put a bend where the layout never asked for one.
 *
 * **Indices rather than points, and exported rather than private, because two
 * readers need the same answer.** The router walks the survivors; the board
 * hangs a drag handle on each one and has to know which entry of the DECLARED
 * array that handle writes back to. Re-deriving the test on the board's side
 * would be two implementations of one decision, and they would disagree the
 * first time either moved.
 *
 * **"Behind" is measured against `OUTWARD`, and the vertical sides had it
 * backwards** until Phase 51: world +y is UP, so a `bottom` stub ends at a
 * SMALLER y than its card, and a waypoint behind it has the larger one. The two
 * comparisons were the other way round, which kept a waypoint inside the stub
 * and dropped every one ahead of it — so any edge aimed off a top or bottom
 * port lost its whole bend and drew as though nobody had bent it. Nothing
 * caught it because every route the layout writes runs between left and right.
 */
export const keptWaypoints = (
  declared: readonly Point[],
  leaving: Point,
  fromSide: Side,
  arriving: Point,
  toSide: Side,
): number[] => {
  const beyond = (point: Point, at: Point, side: Side): boolean =>
    side === "left"
      ? point.x > at.x
      : side === "right"
        ? point.x < at.x
        : side === "bottom"
          ? point.y > at.y
          : point.y < at.y;

  return declared.reduce<number[]>(
    (kept, point, index) =>
      beyond(point, arriving, toSide) || beyond(point, leaving, fromSide) ? kept : [...kept, index],
    [],
  );
};

/**
 * Which of two edges sharing a side sits first along it.
 *
 * Along the side's own axis, so edges leaving toward higher ground attach
 * higher and their lines do not cross between the card and the fan.
 *
 * **Two far ends on one row are where that still crossed.** They share the
 * sort key, so their order fell to document order — which after a round trip
 * through the file is the spelling of two ids — and the farther line could be
 * drawn across the nearer one's turn on its way out: a crossing at the fan.
 * The line to the nearer of the two turns first, so it takes the slot on the
 * side it is heading for and the farther one the slot behind it. Two of the
 * corpus's busy sides have that shape, and one of them drew the crossing.
 * `docs/scoping/scope-slot-control.md` §5.
 */
const slotOrder =
  (side: Side, centre: Point) =>
  (left: Claim, right: Claim): number => {
    const isHorizontalSide = side === "top" || side === "bottom";
    const along = (point: Point): number => (isHorizontalSide ? point.x : point.y);
    const across = (point: Point): number =>
      Math.abs(isHorizontalSide ? point.y - centre.y : point.x - centre.x);

    const byRow = along(left.towards) - along(right.towards);
    if (byRow !== 0) return byRow;

    // Below or left of the card the nearer one takes the low slot; above or
    // right of it, the high one.
    const heading = Math.sign(along(left.towards) - along(centre));
    const byTurn = across(left.towards) - across(right.towards);

    return heading > 0 ? -byTurn : byTurn;
  };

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
  const standoff = new Map<string, number>();

  bySide.forEach((sharing, key) => {
    const first = sharing[0];
    const side = first?.side ?? "right";
    const centre = first ? lookup(first.nodeId)?.position : undefined;
    const ordered = centre ? [...sharing].sort(slotOrder(side, centre)) : [...sharing];

    const box = centre ? nodeBounds(centre) : undefined;
    const isVerticalSide = side === "left" || side === "right";
    const span = box
      ? isVerticalSide
        ? { low: box.minY + SLOT_INSET, high: box.maxY - SLOT_INSET }
        : { low: box.minX + SLOT_INSET, high: box.maxX - SLOT_INSET }
      : { low: 0, high: 0 };

    const slots = slotsAlong(span, ordered.length);

    ordered.forEach((entry, index) => {
      const at = lookup(entry.nodeId)?.position;
      const slot = slots[index];
      if (!at || slot === undefined) return;

      const bounds = nodeBounds(at);
      const along = isVerticalSide
        ? (slot - bounds.minY) / (bounds.maxY - bounds.minY)
        : (slot - bounds.minX) / (bounds.maxX - bounds.minX);

      placed.set(`${entry.edgeId}:${entry.end}`, pointOnSide(at, side, along));
      /*
       * Nested outward in the order the slots already run, so the approaches do
       * not cross each other on their way in — the same ordering the slots use,
       * for the same reason.
       *
       * **Except for an edge somebody bent, which keeps the plain stub.** A
       * nested stub grows when a neighbour sorts ahead on the side, and
       * `keptWaypoints` then drops every waypoint the longer stub has overtaken:
       * a bend 36 units out survived alone and vanished the moment a second edge
       * joined the side, with the document unchanged. The nesting exists for
       * edges the router shapes; a bent edge's shape is already decided, it is
       * placed first, and the free edges route around what it claimed. Measured
       * against the two alternatives — trimming from the anchor, clamping onto
       * the stub — this is the one that keeps the bend where it was left with no
       * growing reversal and no crossing the nesting would have prevented.
       * `docs/scoping/testbeds/bend-survival.ts`.
       */
      const isBent = (design.routes?.[entry.edgeId]?.via?.length ?? 0) > 0;
      standoff.set(
        `${entry.edgeId}:${entry.end}`,
        isBent ? ORTHOGONAL_STUB : ORTHOGONAL_STUB + index * STUB_PITCH,
      );
    });

    // `key` is only the grouping identity; the side came off the claims.
    void key;
  });

  /*
   * Every card, once — **including the two this edge joins.**
   *
   * They were excluded, on the reading that a stub starting ON a card cannot
   * avoid it. That is true of the stubs and false of the segment between them: an
   * edge arriving on a card's left, from a source directly above it, dropped
   * through the whole card and turned back out to reach its own anchor. The
   * stubs cost nothing to include, because `overlapAlong` measures a segment
   * leaving a boundary as zero overlap — so only the segment is ever scored, which
   * is the part that could have gone elsewhere.
   */
  const cards = design.nodes.flatMap((node) => {
    const at = lookup(node.id)?.position;
    return at ? [nodeBounds(at)] : [];
  });

  /*
   * What each node occupies BEYOND its face — the label above it and the badge
   * row below.
   *
   * `drawnNodeBounds` is already the pointer's answer to "how big is this node",
   * and the router knowing a smaller one is the drift `edge-geometry.ts` warns
   * about for the curve itself: two modules deriving the same thing differently,
   * caught by nothing but a mouse. 55 units of height, all of it drawn.
   *
   * Unconditional, which is what makes it usable. Reserving space per FINDING
   * instead would move every route on the board the moment the traffic slider
   * made a badge appear.
   */
  const bandByNode = new Map(
    design.nodes.flatMap((node) => {
      const at = lookup(node.id)?.position;
      return at ? [[node.id, drawnNodeBounds(at)] as const] : [];
    }),
  );

  /*
   * Every band except the two an edge is attached to.
   *
   * A stub leaving a card cannot avoid that card's own label or badge row —
   * they sit directly above and below it, so a vertical side is unreachable
   * without passing through one. Charging the edge for that is charging it for
   * being attached, and it made every one-bend route score worse than a
   * two-bend one that hugged the card instead. Other nodes' bands still count.
   */
  const bandsAround = (edge: Edge): WorldRect[] =>
    [...bandByNode].flatMap(([nodeId, box]) =>
      nodeId === edge.from.node || nodeId === edge.to.node ? [] : [box],
    );

  /*
   * Sides keyed by the end that claimed them, rather than two `claims.find(…)`
   * per edge over a list as long as the design — which was O(E squared) on a
   * function the pointer path calls.
   */
  const sideByEnd = claims.reduce<Map<string, Side>>(
    (sides, claim) => sides.set(`${claim.edgeId}:${claim.end}`, claim.side),
    new Map(),
  );

  // Filled as the walk goes, so each edge avoids the corridors the ones before
  // it took. Order-dependent by construction — see `Lanes`.
  const lanes: Lanes = { horizontal: new Map(), vertical: new Map() };

  /**
   * The turns that walk a path through a set of declared waypoints.
   *
   * `EdgeRoute.via` has been in the schema since Phase 45, is written by the
   * file format, and until now was read by nothing — the field existed and the
   * board drew as though it did not. It is what `layeredLayout` writes for an
   * edge it had to subdivide, and it is the one thing that can put a line
   * somewhere the router has no freedom to reach: `clearTurns` searches a single
   * coordinate, so two nodes on the same row give it no way around whatever sits
   * between them.
   *
   * A staircase, alternating axes: the first move follows the departing stub's
   * own axis, and each waypoint is reached by travelling to its far coordinate
   * and then turning onto it. `dedupe` in `edgePath` removes the turns that land
   * on a point already there, so a waypoint already on the path costs nothing.
   */
  const throughWaypoints = (
    leaving: Point,
    fromSide: Side,
    declared: readonly Point[],
    arriving: Point,
    toSide: Side,
  ): Point[] => {
    const waypoints = keptWaypoints(declared, leaving, fromSide, arriving, toSide).map(
      (index) => declared[index] as Point,
    );

    const walked = waypoints.reduce<{ at: Point; isHorizontal: boolean; turns: Point[] }>(
      ({ at, isHorizontal, turns }, waypoint) => ({
        at: waypoint,
        isHorizontal: !isHorizontal,
        turns: [
          ...turns,
          isHorizontal ? { x: waypoint.x, y: at.y } : { x: at.x, y: waypoint.y },
          waypoint,
        ],
      }),
      { at: leaving, isHorizontal: !isVertical(fromSide), turns: [] },
    );

    // Back onto the arriving stub's own line, on whichever axis is free.
    return [
      ...walked.turns,
      walked.isHorizontal ? { x: arriving.x, y: walked.at.y } : { x: walked.at.x, y: arriving.y },
    ];
  };

  const isPinned = (edge: Edge): boolean => (design.routes?.[edge.id]?.via ?? []).length > 0;

  /*
   * The edges with nowhere else to go, FIRST.
   *
   * An edge carrying declared waypoints does not consult the lanes at all — its
   * shape is already decided, by a layout that reserved it a corridor. Walking
   * the document in order let a free edge pick a corridor before a pinned one
   * had claimed it, and the pinned edge then drew straight through, because by
   * then it was not choosing anything. 288 units of an async edge came out
   * exactly underneath a sync one that way, on a nine-node board, and the only
   * thing that gave it away was the dashes reappearing at either end.
   *
   * Claiming in constraint order is the standard repair and it costs one
   * partition: what cannot move is placed first, and what can then routes
   * around it. The result is a map, so this changes what the edges avoid and
   * nothing about what is returned.
   */
  const inClaimOrder = [
    ...design.edges.filter(isPinned),
    ...design.edges.filter((edge) => !isPinned(edge)),
  ];

  return inClaimOrder.reduce<Map<string, EdgeAttachment>>((attachments, edge) => {
    const from = placed.get(`${edge.id}:from`);
    const to = placed.get(`${edge.id}:to`);
    const fromSide = sideByEnd.get(`${edge.id}:from`);
    const toSide = sideByEnd.get(`${edge.id}:to`);
    if (!from || !to || !fromSide || !toSide) return attachments;

    const fromStub = standoff.get(`${edge.id}:from`) ?? ORTHOGONAL_STUB;
    const toStub = standoff.get(`${edge.id}:to`) ?? ORTHOGONAL_STUB;
    const leaving = step(from, fromSide, fromStub);
    const arriving = step(to, toSide, toStub);
    const waypoints = design.routes?.[edge.id]?.via;
    const via =
      waypoints && waypoints.length > 0
        ? throughWaypoints(leaving, fromSide, waypoints, arriving, toSide)
        : clearTurns(
            from,
            fromSide,
            to,
            toSide,
            { from: fromStub, to: toStub },
            cards,
            bandsAround(edge),
            lanes,
          );

    const drawn = [leaving, ...via, arriving];
    drawn.forEach((point, index) => {
      const previous = drawn[index - 1];
      if (previous) claimLane(lanes, previous, point);
    });

    return attachments.set(edge.id, { from, fromSide, to, toSide, via, fromStub, toStub });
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
 * How far apart two parallel segments sit before they read as two lines rather than
 * one. A grid step: the same ladder every position snaps to.
 */
const LANE_PITCH = 24;

/**
 * How much further out each successive edge on a side turns.
 *
 * The same step as `LANE_PITCH`, and for the same reason: two parallel segments a
 * grid step apart read as two. A side carrying one edge is unaffected, which is
 * most of them.
 */
const STUB_PITCH = LANE_PITCH;

/** How far a slot stays clear of a side's own corners. */
export const SLOT_INSET = LANE_PITCH;

/**
 * How far apart two slots on one side sit, before the side runs out of room.
 *
 * The same step as `LANE_PITCH` and `STUB_PITCH`, and the same argument: two
 * marks a grid step apart read as two. It has to clear `PORT_RADIUS * 2` with
 * air to spare, and it does — a dot is sixteen units across, and the one under
 * the pointer doubles.
 */
const SLOT_PITCH = LANE_PITCH;

/**
 * How far either way the cross-axis corridor is searched, in `LANE_PITCH` steps.
 *
 * Twelve is 288 world units, which clears a card and the band it draws in with
 * room to spare — the point being that this family only earns its place when it
 * can reach PAST whatever the Z was stuck on.
 */
const CROSS_REACH = 12;

/**
 * What a candidate costs, worst kind of collision first.
 *
 * Compared as a TUPLE rather than summed, and the difference is not
 * cosmetic. Any weighted sum has a length at which the cheap kind outweighs the
 * dear one: at a quarter weight, 300 units along another edge scores worse than
 * 60 units straight through a card, so the router would cut the card to keep
 * its line to itself. Ordering the kinds says what is actually meant, and there
 * is no length at which it stops meaning it.
 *
 * **The order is what a reader LOSES, not how untidy it looks**, and it was
 * written the other way round first. `card` is the face: a line through it
 * misreads the topology. `lane` is a segment another edge has already taken, and it
 * is the same kind of harm one step quieter — two edges drawn as one line, where
 * nothing on the board says there are two. `band` is the label above a node and
 * the marks below it: a line across those is untidy and costs nothing, because
 * the line and the label are both still there to read.
 *
 * Ranking `band` above `lane` put 288 units of an async edge exactly underneath
 * a sync one on a nine-node board, and the only reason anyone could tell was
 * that the dashes reappeared at either end.
 */
interface Coverage {
  card: number;
  band: number;
  lane: number;
}

const isBetterThan = (candidate: Coverage, winner: Coverage): boolean =>
  candidate.card !== winner.card
    ? candidate.card < winner.card
    : candidate.lane !== winner.lane
      ? candidate.lane < winner.lane
      : candidate.band < winner.band;

/**
 * The segments already committed, so the next edge can avoid drawing on top of them.
 *
 * `edge-geometry.ts` kept "lane assignment" as a later step with its own
 * trigger, and this is it: two edges crossing the same empty corridor each
 * picked the midpoint, scored it clear — it IS clear, of cards — and drew one
 * line where a reader needs two.
 *
 * Bucketed by the coordinate a segment sits ON, rounded to `LANE_PITCH`, and split
 * by orientation, because a horizontal segment can only ever collide with another
 * horizontal one. Without the buckets this is every committed segment scored
 * against every candidate segment, which is quadratic in the edge count on a
 * function the pointer path calls.
 *
 * The consequence to know: the result depends on the ORDER `design.edges` is in,
 * because the first edge to claim a corridor keeps it. That is fine for a
 * drawing — nothing here is stored, and `canonicalDesignForm` sorts the edges
 * before anything compares them — but it does mean two designs that differ only
 * in edge order can draw differently.
 */
interface Lanes {
  horizontal: Map<number, WorldRect[]>;
  vertical: Map<number, WorldRect[]>;
}

const isSegmentHorizontal = (from: Point, to: Point): boolean =>
  Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);

/** A committed segment as a thin box, which is what lets `overlapAlong` score it. */
const asLane = (from: Point, to: Point): { across: number; box: WorldRect } => {
  const isHorizontal = isSegmentHorizontal(from, to);
  const across = isHorizontal ? from.y : from.x;
  const half = LANE_PITCH / 2;

  return {
    across,
    box: isHorizontal
      ? {
          minX: Math.min(from.x, to.x),
          maxX: Math.max(from.x, to.x),
          minY: across - half,
          maxY: across + half,
        }
      : {
          minX: across - half,
          maxX: across + half,
          minY: Math.min(from.y, to.y),
          maxY: Math.max(from.y, to.y),
        },
  };
};

/** The three buckets a segment at this coordinate could collide in. */
const bucketsAt = (across: number): number[] => {
  const bucket = Math.round(across / LANE_PITCH);
  return [bucket - 1, bucket, bucket + 1];
};

const claimLane = (lanes: Lanes, from: Point, to: Point): void => {
  if (from.x === to.x && from.y === to.y) return;

  const { across, box } = asLane(from, to);
  const side = isSegmentHorizontal(from, to) ? lanes.horizontal : lanes.vertical;
  const bucket = Math.round(across / LANE_PITCH);

  side.set(bucket, [...(side.get(bucket) ?? []), box]);
};

/** Every committed segment this one could lie along. */
const lanesNear = (lanes: Lanes, from: Point, to: Point): WorldRect[] => {
  const isHorizontal = isSegmentHorizontal(from, to);
  const side = isHorizontal ? lanes.horizontal : lanes.vertical;

  return bucketsAt(isHorizontal ? from.y : from.x).flatMap((bucket) => side.get(bucket) ?? []);
};

/**
 * The turns between two stubs, picked so the segment between them clears the cards.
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
  stubs: { from: number; to: number },
  obstacles: readonly WorldRect[],
  bands: readonly WorldRect[],
  lanes: Lanes,
): Point[] => {
  const leaving = step(from, fromSide, stubs.from);
  const arriving = step(to, toSide, stubs.to);
  const isOnVerticalAxis = isVertical(fromSide);
  const along = (point: Point): number => (isOnVerticalAxis ? point.y : point.x);

  const sumOver = (from: Point, to: Point, boxes: readonly WorldRect[]): number =>
    boxes.reduce((total, box) => total + overlapAlong(from, to, box), 0);

  const covered = (
    turns: Point[],
    nearCards: readonly WorldRect[],
    nearBands: readonly WorldRect[],
  ): Coverage =>
    [leaving, ...turns, arriving].reduce<Coverage>(
      (total, point, index, path) => {
        const previous = path[index - 1];
        if (!previous) return total;

        return {
          card: total.card + sumOver(previous, point, nearCards),
          band: total.band + sumOver(previous, point, nearBands),
          lane: total.lane + sumOver(previous, point, lanesNear(lanes, previous, point)),
        };
      },
      { card: 0, band: 0, lane: 0 },
    );

  // The expected shape first, so it wins whenever nothing is in the way and ties
  // go to it: the midpoint for a Z, the plain corner for the other pair.
  const isSameAxis = isVertical(fromSide) === isVertical(toSide);
  const spread = turnCandidates(along(leaving), along(arriving));
  const candidates = isSameAxis ? spread : [along(arriving), ...spread];

  /*
   * The same Z, turned onto the other axis — and it is the whole of the repair
   * for the one shape the search could not reach.
   *
   * A Z leaves its middle segment free and its two LEGS pinned, at whatever
   * coordinate each anchor sits on. When both endpoints share a row, that is
   * exactly the row anything between them is on, and no value of the free
   * coordinate lifts a leg off it — measured at 12 of 28 single-node drags
   * putting a line through a card. Turning the Z the other way swaps which part
   * is free: the legs become short segments out of each stub, and the long one
   * moves to a corridor this can choose.
   *
   * Listed second, so a tie still goes to the shape a reader expects. Offered
   * only for a same-axis pair, because the other pair already has the freedom —
   * its two stubs travel on different axes, so its corner is not pinned to
   * either anchor's line.
   *
   * The reach is deliberately larger than `turnCandidates` gives: with both
   * anchors on one row its span is zero, and it falls back to four stubs, which
   * does not clear a card that is 120 tall before its name and marks.
   */
  const across = (point: Point): number => (isOnVerticalAxis ? point.x : point.y);
  const crossing = isSameAxis
    ? Array.from({ length: CROSS_REACH * 2 + 1 }, (_, index) => index - CROSS_REACH).map(
        (steps) => (across(leaving) + across(arriving)) / 2 + steps * LANE_PITCH,
      )
    : [];

  const routes = [
    ...candidates.map((at) => zigZag(leaving, arriving, isOnVerticalAxis, at)),
    ...crossing.map((at) => zigZag(leaving, arriving, !isOnVerticalAxis, at)),
  ];

  /*
   * The cards this edge could possibly touch, rather than every card on the
   * board.
   *
   * Scoring is ten candidate routes over three segments each, so an unfiltered
   * `obstacles` costs thirty `overlapAlong` calls per card per edge — over a
   * million of them on a 200-node design. The cheap half of that work is a
   * rectangle comparison and the expensive half is the overlap arithmetic, so
   * narrowing first turns O(E x N) expensive into O(E x N) cheap plus
   * O(E x k) expensive. Measured 2.0x to 2.4x across 51 to 401 nodes.
   *
   * How much it wins depends entirely on the LAYOUT, which is worth knowing
   * before anyone re-measures it: on a board where connected nodes sit near each
   * other the filter keeps a handful of cards, and on one where they do not it
   * keeps half of them and buys almost nothing. The first benchmark of this
   * change said 5%, because its fixture had no layout at all and every edge
   * spanned the board.
   *
   * EXACT rather than a heuristic radius: the bound is the union of every
   * candidate route's own points, so any card a route could cross is a card that
   * intersects it. Filtering on a guessed margin is how a line quietly starts
   * cutting through a node again.
   */
  const points = [leaving, arriving, ...routes.flat()];
  const bounds: WorldRect = {
    minX: Math.min(...points.map((point) => point.x)),
    maxX: Math.max(...points.map((point) => point.x)),
    minY: Math.min(...points.map((point) => point.y)),
    maxY: Math.max(...points.map((point) => point.y)),
  };
  const withinBounds = (box: WorldRect): boolean =>
    box.maxX >= bounds.minX &&
    box.minX <= bounds.maxX &&
    box.maxY >= bounds.minY &&
    box.minY <= bounds.maxY;

  const nearCards = obstacles.filter(withinBounds);
  const nearBands = bands.filter(withinBounds);

  const scored = routes.map((turns) => ({ turns, covered: covered(turns, nearCards, nearBands) }));

  // Strictly better, so a tie keeps the earlier candidate — which is what puts
  // the expected shape first in the list and lets it win when nothing is in the way.
  const best = scored.reduce((winner, candidate) =>
    isBetterThan(candidate.covered, winner.covered) ? candidate : winner,
  );

  return best.turns;
};

/**
 * The same anchors, for a reader whose positions come from the DOCUMENT — and
 * remembered against the design that produced them.
 *
 * **This is the pointer path, and it was recomputing everything on every move.**
 * `pickAt` runs on `pointermove` with no throttle, and it genuinely needs `via`:
 * a hit test given only the two sides walks a path the router already moved off
 * the cards. So the routing cannot be skipped — but a design does not change
 * while a mouse crosses it, and the store replaces the object on every edit, so
 * identity is exactly the right key. One computation per edit rather than one
 * per pointer event.
 *
 * Separate from `resolveEdgeAnchors` rather than replacing it, because the
 * RENDERER's lookup is not derivable this way: `edge-labels` reads a live
 * position off each renderable, which is what a node being dragged actually
 * sits at and is not what `resolvePositions` would say. Memoising that on the
 * design would hand the renderer a stale answer for the whole of a drag.
 *
 * `components` is compared because nothing stops a second registry, and the
 * guard costs one reference check.
 */
const anchorsByDesign = new WeakMap<
  Design,
  { components: ReadonlyMap<string, ComponentDefinition>; anchors: Map<string, EdgeAttachment> }
>();

export const documentEdgeAnchors = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): Map<string, EdgeAttachment> => {
  const cached = anchorsByDesign.get(design);
  if (cached && cached.components === components) return cached.anchors;

  const positions = resolvePositions(design);
  const anchors = resolveEdgeAnchors(design, (nodeId) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;

    const node = design.nodes.find((candidate) => candidate.id === nodeId);
    return { position, component: node ? components.get(node.component) : undefined };
  });

  anchorsByDesign.set(design, { components, anchors });

  return anchors;
};
