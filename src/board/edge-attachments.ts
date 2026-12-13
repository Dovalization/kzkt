import { getNode } from "kzkt/design/lookup";

import {
  buildBendCandidates,
  buildOffsetPoint,
  buildZigZagPoints,
  getPlainStub,
  isTopOrBottom,
} from "./edge-geometry";
import { resolvePositions } from "./layout";
import { getExtentBounds, getExtentSize } from "./node-frame";
import { getCardBounds } from "./node-geometry";
import {
  buildAlignedOffsets,
  getLatticeIndex,
  getPointAtOffset,
  PORT_INSET,
} from "./side-geometry";

import type { EdgeEndNode as EdgeEndNode } from "./edge-geometry";
import type { Point, WorldRect } from "./projection";
import type { Design, Edge, EdgeRoute, EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/** The same lookup `edgeAnchors` takes, so every caller already holds one. */
export type EndpointLookup = (nodeId: string) => EdgeEndNode | undefined;

/** Where each node of a design sits and what it is, resolved once for every lookup. */
export const buildEndpointLookup = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): EndpointLookup => {
  const positions = resolvePositions(design);

  return (nodeId) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;

    const node = getNode(design, nodeId);
    return { position, component: node ? components.get(node.componentId) : undefined };
  };
};

/**
 * Whether a route carries a bend — one predicate, where there were four spellings, one
 * of them `isFixed`, the word ADR-037 had given to an END.
 */
export const hasWaypoints = (route: EdgeRoute | undefined): boolean =>
  (route?.waypoints?.length ?? 0) > 0;

/**
 * Where each edge meets each card, and which way it leaves.
 *
 * Resolved for the WHOLE design at once, the way `resolvePositions` is, because
 * neither half can be answered one edge at a time: a side is chosen from where
 * the other node sits, and the slot along that side depends on which other
 * edges chose it. An edge asked in isolation would land on top of its
 * neighbours.
 */

/** Which side each end of an edge leaves and arrives on. */
export interface EdgeSides {
  fromSide: EdgeSide;
  toSide: EdgeSide;
  /**
   * The turns between the two stubs, chosen with every card in view.
   *
   * On the attachment rather than computed in `buildEdgePath`, because avoiding a
   * card is a WHOLE-DESIGN question and that function knows two points. It is
   * also what keeps the drawn line, the flow, the apex and the hit test on one
   * answer: they all read the attachment.
   */
  bends?: Point[];
  /**
   * How far each end stands off its card before turning, when it is not the
   * plain stub (`getPlainStub`).
   *
   * **Nested, so a fan of edges arriving on one side stops reading as a comb.**
   * Every edge on a side used to turn one stub out, which put every turn on a
   * single line hard against the card — three edges into the Object Store made
   * three corners isStacked in twenty-four units. Standing each one a little
   * further off than the last nests the approaches instead, which is what
   * `libavoid` calls nudging.
   *
   * On the attachment for the reason `waypoints` is: the offset depends on which
   * OTHER edges chose that side, which `buildEdgePath` cannot know from two points —
   * and the renderer and the hit test have to agree about it to the world unit.
   */
  fromStub?: number;
  toStub?: number;
  /** How far the replica stack behind each end's card reaches past the drawn end (`toDrawnAttachment`). */
  fromStackUnits?: number;
  toStackUnits?: number;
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
 * — `sql-store` declares no `out` and must still be able to feed a search
 * index. Invariant 7.
 *
 * **A MIXED pair was tried here and measured out.** Cards overlapping on
 * neither axis are diagonal, and an L — out of the source's bottom, into the
 * target's side — draws them with one bend where this needs two, the first of
 * which is a stub hugging the card it just left. It is the better shape and it
 * is not free: a vertical leg travels along the target's own ROW, which in a
 * columnar layout is the row other cards sit on, so it clips their labels and
 * badge rows. Measured at 336 units of extent crossing on `checkout.fan-out` as
 * authored against 0, and four of the five starters worse.
 *
 * The cost is structural rather than a tuning failure — the search has freedom
 * in a mixed pair and still cannot find clear ground, because the row IS
 * occupied. Lifting it needs the extent to be only as wide as it is drawn, which
 * is the stability this file gave up on purpose: reserving per finding would
 * move every route the moment the traffic slider made a badge appear.
 *
 * scope-layered-layout has the numbers.
 *
 * **A vertical pair only when the cards actually sit above one another.** It was
 * whichever direction reached furthest, on the centres — and that made the
 * choice depend on a distance rather than on a relationship. Two nodes a column
 * apart got `right`/`left` until something pushed one of them far enough down,
 * and then the same edge flipped to `bottom`/`top` without its own ends having
 * moved relative to each other.
 *
 * The swimlane this layout puts async work in is exactly that "something": its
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
 * Worth the change on the numbers as well as the reading: it took extent crossing
 * on the pipeline from 55 units to 0, and made every auto-laid starter in the
 * corpus clear of both cards and extents. The 55 had been written off twice as
 * stub length near the anchors that no spacing could remove — it was this.
 */
const getFacingSide = (from: Point, towards: Point): EdgeSide => {
  const dx = towards.x - from.x;
  // World y grows toward the top of the screen, so a target with greater y is
  // above and wants the `top` side.
  const dy = towards.y - from.y;
  const extent = getExtentSize();
  const isSideBySide = Math.abs(dy) < extent.height;
  const isStacked = Math.abs(dx) < extent.width;

  if (!isStacked) return dx > 0 ? "right" : "left";
  if (!isSideBySide) return dy > 0 ? "top" : "bottom";

  const distanceBySide: Record<EdgeSide, number> = { right: dx, left: -dx, top: dy, bottom: -dy };

  return (["right", "left", "top", "bottom"] as EdgeSide[]).reduce((best, side) =>
    distanceBySide[side] > distanceBySide[best] ? side : best,
  );
};

interface Claim {
  edgeId: string;
  end: "from" | "to";
  nodeId: string;
  side: EdgeSide;
  /** Where the OTHER end of this edge is, which is what orders the slots. */
  towards: Point;
}

/**
 * Which side each end of each edge wants.
 *
 * **A port carries one direction; a side carries as many as it likes.** The
 * exclusivity is real and it needs no bookkeeping, because a port IS a slot and
 * `resolveEdgeAttachments` derives a distinct one per edge — an arrival and a
 * departure sharing a side simply land at different fractions along it.
 *
 * It was enforced a side at a time and that was the wrong grain. A card whose
 * top already emitted could not also receive from directly above, so the
 * arriving edge was pushed onto a horizontal side and had to travel around to
 * reach it — a detour to honour a constraint that was never about sides.
 */
export const buildSideClaims = (design: Design, lookup: EndpointLookup): Claim[] => {
  const getSideClaim = (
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
     * A chosen side wins outright, and it is now the ONLY thing that can put an edge on
     * a side its neighbour does not face.
     *
     * Somebody chosen this edge deliberately, and a generator quietly moving it
     * back is worse than a board that looks briefly odd — the override exists
     * precisely for the cases the generator gets wrong. A chosen side that produces a
     * questionable shape is a rule's business, not this function's; invariant 7.
     */
    const chosenSide = design.routes?.[edge.id]?.[end]?.side;

    // `towards` is the far node, bend or no bend: which face an edge leaves by is a
    // fact about the two cards, and where along that face is ordered by the same.
    return {
      edgeId: edge.id,
      end,
      nodeId,
      side: chosenSide ?? getFacingSide(at, towards),
      towards,
    };
  };

  return design.edges.flatMap((edge) => {
    const from = getSideClaim(edge, "from", edge.from.nodeId, edge.to.nodeId);
    const to = getSideClaim(edge, "to", edge.to.nodeId, edge.from.nodeId);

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
 * Waypoints that lie BEHIND the stub they are heading for are dropped from the drawing.
 *
 * A bend outlives every edit but a straighten (ADR-039), so a waypoint can end up
 * between a stub's end and its card: the end was re-pointed to another side, or a
 * card moved so the bend now sits inside the stub. Walking out to it and back draws a
 * reversal — the line goes right, then left, then in. The document keeps the waypoint;
 * only the drawing leaves it out, and the next edit that moves the stub brings it back.
 *
 * Trimmed rather than clamped: a waypoint behind the stub has nothing left to say
 * about the drawn line, and moving it would put a bend where nobody asked for one.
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
 * and dropped every one ahead of it — so any edge chosen off a top or bottom
 * port lost its whole bend and drew as though nobody had bent it. Nothing
 * caught it because every route the layout writes runs between left and right.
 */
export const findKeptWaypoints = (
  declared: readonly Point[],
  leaving: Point,
  fromSide: EdgeSide,
  arriving: Point,
  toSide: EdgeSide,
): number[] => {
  const isBeyond = (point: Point, at: Point, side: EdgeSide): boolean =>
    side === "left"
      ? point.x > at.x
      : side === "right"
        ? point.x < at.x
        : side === "bottom"
          ? point.y > at.y
          : point.y < at.y;

  return declared.reduce<number[]>(
    (kept, point, index) =>
      isBeyond(point, arriving, toSide) || isBeyond(point, leaving, fromSide)
        ? kept
        : [...kept, index],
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
 * scope-slot-control §5.
 */
const buildPortOffsetComparator =
  (side: EdgeSide, centre: Point) =>
  (left: Claim, right: Claim): number => {
    const getAlongCoordinate = (point: Point): number => (isTopOrBottom(side) ? point.x : point.y);
    const getAcrossDistance = (point: Point): number =>
      Math.abs(isTopOrBottom(side) ? point.y - centre.y : point.x - centre.x);

    const byRow = getAlongCoordinate(left.towards) - getAlongCoordinate(right.towards);
    if (byRow !== 0) return byRow;

    // Below or left of the card the nearer one takes the low slot; above or
    // right of it, the high one.
    const heading = Math.sign(getAlongCoordinate(left.towards) - getAlongCoordinate(centre));
    const byTurn = getAcrossDistance(left.towards) - getAcrossDistance(right.towards);

    return heading > 0 ? -byTurn : byTurn;
  };

export function resolveEdgeAttachments(
  design: Design,
  lookup: EndpointLookup,
): Map<string, EdgeAttachment> {
  const claims = buildSideClaims(design, lookup);

  const bySide = claims.reduce<Map<string, Claim[]>>((grouped, entry) => {
    const key = `${entry.nodeId}:${entry.side}`;
    return grouped.set(key, [...(grouped.get(key) ?? []), entry]);
  }, new Map());

  const placed = new Map<string, Point>();
  const stubLengthByEnd = new Map<string, number>();

  bySide.forEach((sharing, key) => {
    const first = sharing[0];
    const side = first?.side ?? "right";
    const centre = first ? lookup(first.nodeId)?.position : undefined;
    const ordered = centre
      ? [...sharing].sort(buildPortOffsetComparator(side, centre))
      : [...sharing];

    const box = centre ? getCardBounds(centre) : undefined;
    const isLeftOrRight = side === "left" || side === "right";
    const usableRange = box
      ? isLeftOrRight
        ? { min: box.minY + PORT_INSET, max: box.maxY - PORT_INSET }
        : { min: box.minX + PORT_INSET, max: box.maxX - PORT_INSET }
      : { min: 0, max: 0 };

    /*
     * Each claim asks for the lattice point nearest the MIDPOINT between its two cards.
     *
     * The midpoint rather than the far end, and the difference is the whole of whether
     * this works. Aiming at the far end makes both ends of one edge chase each other: two
     * cards a step apart each round toward the other's centre, overshoot, and swap — so
     * the step survives, inverted. Asking for the point BETWEEN them is what the rule
     * before 2026-09-05 did, and its reason transfers exactly: two ends asking for the
     * midpoint agree whenever a straight line is possible at all.
     *
     * What is new is the quantising. The old rule took the raw coordinate and separated
     * the answers only as much as it had to, which is what let two edges bunch at one end
     * of a side; `buildAlignedOffsets` rounds the ask onto a fixed lattice instead, so the ports
     * stay a grid step apart and hold still when a neighbour arrives.
     */
    const getAlongSideCoordinate = (point: Point): number => (isLeftOrRight ? point.y : point.x);
    const midpoint = (claim: Claim): number =>
      centre === undefined
        ? getAlongSideCoordinate(claim.towards)
        : (getAlongSideCoordinate(centre) + getAlongSideCoordinate(claim.towards)) / 2;

    /*
     * The port each end was CHOSEN to, where the user named one.
     *
     * Read off the route sidecar, and only where the chosen SIDE is the side this claim
     * actually took — a slot on a side the edge no longer uses is an index into a list it
     * is not in. `design.ts` says a slot cannot be written without a side for the same
     * reason.
     */
    const getChosenPort = (claim: Claim): number | undefined => {
      const end = design.routes?.[claim.edgeId]?.[claim.end];
      if (!end || end.side !== claim.side || end.slot === undefined) return undefined;

      return getLatticeIndex(usableRange, claim.side, end.slot);
    };

    const offsets = buildAlignedOffsets(
      usableRange,
      ordered.map(midpoint),
      ordered.map(getChosenPort),
    );

    ordered.forEach((entry, index) => {
      const at = lookup(entry.nodeId)?.position;
      const offset = offsets[index];
      if (!at || offset === undefined) return;

      placed.set(`${entry.edgeId}:${entry.end}`, getPointAtOffset(at, side, offset));
      /*
       * Nested outward in the order the offsets already run, so the approaches do
       * not cross each other on their way in — the same ordering the offsets use,
       * for the same reason.
       *
       * **Except for an edge somebody bent, which keeps the plain stub.** A
       * nested stub grows when a neighbour sorts ahead on the side, and
       * `findKeptWaypoints` then drops every waypoint the longer stub has overtaken:
       * a bend 36 units out survived alone and vanished the moment a second edge
       * joined the side, with the document unchanged. The nesting exists for
       * edges the router shapes; a bent edge's shape is already decided, it is
       * placed first, and the free edges route around what it claimed. Measured
       * against the two alternatives — trimming from the anchor, clamping onto
       * the stub — this is the one that keeps the bend where it was left with no
       * growing reversal and no crossing the nesting would have prevented.
       * the bend-survival testbed.
       */
      stubLengthByEnd.set(
        `${entry.edgeId}:${entry.end}`,
        hasWaypoints(design.routes?.[entry.edgeId])
          ? getPlainStub(side)
          : getPlainStub(side) + index * STUB_PITCH,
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
   * stubs cost nothing to include, because `getOverlapAlong` measures a segment
   * leaving a boundary as zero overlap — so only the segment is ever scored, which
   * is the part that could have gone elsewhere.
   */
  const cards = design.nodes.flatMap((node) => {
    const at = lookup(node.id)?.position;
    return at ? [getCardBounds(at)] : [];
  });

  /*
   * What each node occupies BEYOND its face — the label above it and the badge
   * row below.
   *
   * `getExtentBounds` is already the pointer's answer to "how big is this node",
   * and the router knowing a smaller one is the drift `edge-geometry.ts` warns
   * about for the curve itself: two modules deriving the same thing differently,
   * caught by nothing but a mouse. 55 units of height, all of it drawn.
   *
   * Unconditional, which is what makes it usable. Reserving space per FINDING
   * instead would move every route on the board the moment the traffic slider
   * made a badge appear.
   */
  const extentByNode = new Map(
    design.nodes.flatMap((node) => {
      const at = lookup(node.id)?.position;
      return at ? [[node.id, getExtentBounds(at)] as const] : [];
    }),
  );

  /*
   * Every extent except the two an edge is attached to.
   *
   * A stub leaving a card cannot avoid that card's own label or badge row —
   * they sit directly above and below it, so a vertical side is unreachable
   * without passing through one. Charging the edge for that is charging it for
   * being attached, and it made every one-bend route score worse than a
   * two-bend one that hugged the card instead. Other nodes' extents still count.
   */
  const buildExtentsAround = (edge: Edge): WorldRect[] =>
    [...extentByNode].flatMap(([nodeId, box]) =>
      nodeId === edge.from.nodeId || nodeId === edge.to.nodeId ? [] : [box],
    );

  /*
   * Sides keyed by the end that claimed them, rather than two `claims.find(…)`
   * per edge over a list as long as the design — which was O(E squared) on a
   * function the pointer path calls.
   */
  const sideByEnd = claims.reduce<Map<string, EdgeSide>>(
    (sides, claim) => sides.set(`${claim.edgeId}:${claim.end}`, claim.side),
    new Map(),
  );

  // Filled as the walk goes, so each edge avoids the lanes the ones before
  // it took. Order-dependent by construction — see `Lanes`.
  const lanes: Lanes = { horizontal: new Map(), vertical: new Map() };

  /**
   * The turns that walk a path through a set of declared waypoints.
   *
   * `EdgeRoute.waypoints` has been in the schema since Phase 45, is written by the
   * file format, and until now was read by nothing — the field existed and the
   * board drew as though it did not. It is what `buildLayeredLayout` writes for an
   * edge it had to subdivide, and it is the one thing that can put a line
   * somewhere the router has no freedom to reach: `getClearBends` searches a single
   * coordinate, so two nodes on the same row give it no way around whatever sits
   * between them.
   *
   * A staircase, alternating axes: the first move follows the departing stub's
   * own axis, and each waypoint is reached by travelling to its far coordinate
   * and then turning onto it. `dedupe` in `buildEdgePath` removes the turns that land
   * on a point already there, so a waypoint already on the path costs nothing.
   */
  const buildPathThrough = (
    leaving: Point,
    fromSide: EdgeSide,
    declared: readonly Point[],
    arriving: Point,
    toSide: EdgeSide,
  ): Point[] => {
    const waypoints = findKeptWaypoints(declared, leaving, fromSide, arriving, toSide).map(
      (index) => declared[index] as Point,
    );

    const walked = waypoints.reduce<{ at: Point; isHorizontal: boolean; bends: Point[] }>(
      ({ at, isHorizontal, bends }, waypoint) => ({
        at: waypoint,
        isHorizontal: !isHorizontal,
        bends: [
          ...bends,
          isHorizontal ? { x: waypoint.x, y: at.y } : { x: at.x, y: waypoint.y },
          waypoint,
        ],
      }),
      { at: leaving, isHorizontal: !isTopOrBottom(fromSide), bends: [] },
    );

    /*
     * Back onto the arriving stub's own line — on the free axis, unless that would
     * reverse the segment that just reached the last waypoint.
     *
     * The staircase alternates axes, so the closing move continues along the axis the
     * line arrived on. When the stub's line lies BEHIND the waypoint on that axis, the
     * line went out to the waypoint and came straight back: a 30-unit spur where a
     * user had put a bend near the port. Closing on the other axis first draws the
     * same corner the user drew and no spur. A bend outlives a side change now
     * (ADR-039), so the case is reachable from the board rather than only from a file.
     */
    const corner = walked.bends.at(-2);
    const getAlongCoordinate = (point: Point): number => (walked.isHorizontal ? point.x : point.y);
    const isReversing =
      corner !== undefined &&
      Math.sign(getAlongCoordinate(arriving) - getAlongCoordinate(walked.at)) ===
        -Math.sign(getAlongCoordinate(walked.at) - getAlongCoordinate(corner));
    const isClosingOnFreeAxis = walked.isHorizontal !== isReversing;

    return [
      ...walked.bends,
      isClosingOnFreeAxis ? { x: arriving.x, y: walked.at.y } : { x: walked.at.x, y: arriving.y },
    ];
  };

  const isBent = (edge: Edge): boolean => hasWaypoints(design.routes?.[edge.id]);

  /*
   * The edges with nowhere else to go, FIRST.
   *
   * An edge carrying declared waypoints does not consult the lanes at all — its
   * shape is already decided, by a layout that reserved it a route. Walking
   * the document in order let a free edge pick a lane before a chosen one
   * had claimed it, and the chosen edge then drew straight through, because by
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
    ...design.edges.filter(isBent),
    ...design.edges.filter((edge) => !isBent(edge)),
  ];

  return inClaimOrder.reduce<Map<string, EdgeAttachment>>((attachments, edge) => {
    const from = placed.get(`${edge.id}:from`);
    const to = placed.get(`${edge.id}:to`);
    const fromSide = sideByEnd.get(`${edge.id}:from`);
    const toSide = sideByEnd.get(`${edge.id}:to`);
    if (!from || !to || !fromSide || !toSide) return attachments;

    const fromStub = stubLengthByEnd.get(`${edge.id}:from`) ?? getPlainStub(fromSide);
    const toStub = stubLengthByEnd.get(`${edge.id}:to`) ?? getPlainStub(toSide);
    const leaving = buildOffsetPoint(from, fromSide, fromStub);
    const arriving = buildOffsetPoint(to, toSide, toStub);
    const waypoints = design.routes?.[edge.id]?.waypoints;
    const bends =
      waypoints && waypoints.length > 0
        ? buildPathThrough(leaving, fromSide, waypoints, arriving, toSide)
        : getClearBends(
            from,
            fromSide,
            to,
            toSide,
            { from: fromStub, to: toStub },
            cards,
            buildExtentsAround(edge),
            lanes,
          );

    const drawn = [leaving, ...bends, arriving];
    drawn.forEach((point, index) => {
      const previous = drawn[index - 1];
      if (previous) claimLane(lanes, previous, point);
    });

    return attachments.set(edge.id, { from, fromSide, to, toSide, bends, fromStub, toStub });
  }, new Map());
}

/** How much of a segment a rectangle covers, in world units along that segment. */
const getOverlapAlong = (from: Point, to: Point, box: WorldRect): number => {
  const isHorizontal = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
  const along = isHorizontal ? [from.x, to.x] : [from.y, to.y];
  const across = isHorizontal ? from.y : from.x;
  const acrossSpan = isHorizontal ? [box.minY, box.maxY] : [box.minX, box.maxX];
  const alongSpan = isHorizontal ? [box.minX, box.maxX] : [box.minY, box.maxY];

  if (across < (acrossSpan[0] ?? 0) || across > (acrossSpan[1] ?? 0)) return 0;

  const min = Math.max(Math.min(...along), alongSpan[0] ?? 0);
  const max = Math.min(Math.max(...along), alongSpan[1] ?? 0);

  return Math.max(0, max - min);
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

/**
 * How far either way the cross-axis lane is searched, in `LANE_PITCH` steps.
 *
 * Twelve is 288 world units, which clears a card and the band it draws in with
 * room to spare — the point being that this family only earns its place when it
 * can reach PAST whatever the Z was stuck on.
 */
const MAX_CROSS_LANE_STEPS = 12;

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
 * **The order is what a user LOSES, not how untidy it looks**, and it was
 * written the other way round first. `card` is the face: a line through it
 * misreads the topology. `lane` is a segment another edge has already taken, and it
 * is the same kind of harm one step quieter — two edges drawn as one line, where
 * nothing on the board says there are two. `extent` is the label above a node and
 * the marks below it: a line across those is untidy and costs nothing, because
 * the line and the label are both still there to read.
 *
 * Ranking `extent` above `lane` put 288 units of an async edge exactly underneath
 * a sync one on a nine-node board, and the only reason anyone could tell was
 * that the dashes reappeared at either end.
 */
interface Coverage {
  card: number;
  extent: number;
  lane: number;
}

const isBetterThan = (candidate: Coverage, winner: Coverage): boolean =>
  candidate.card !== winner.card
    ? candidate.card < winner.card
    : candidate.lane !== winner.lane
      ? candidate.lane < winner.lane
      : candidate.extent < winner.extent;

/**
 * The segments already committed, so the next edge can avoid drawing on top of them.
 *
 * `edge-geometry.ts` kept "lane assignment" as a later step with its own
 * trigger, and this is it: two edges crossing the same empty lane each
 * picked the midpoint, scored it clear — it IS clear, of cards — and drew one
 * line where a user needs two.
 *
 * Bucketed by the coordinate a segment sits ON, rounded to `LANE_PITCH`, and split
 * by orientation, because a horizontal segment can only ever collide with another
 * horizontal one. Without the buckets this is every committed segment scored
 * against every candidate segment, which is quadratic in the edge count on a
 * function the pointer path calls.
 *
 * The consequence to know: the result depends on the ORDER `design.edges` is in,
 * because the first edge to claim a lane keeps it. That is fine for a
 * drawing — nothing here is stored, and `canonicalDesignForm` sorts the edges
 * before anything compares them — but it does mean two designs that differ only
 * in edge order can draw differently.
 */
interface Lanes {
  horizontal: Map<number, WorldRect[]>;
  vertical: Map<number, WorldRect[]>;
}

const isHorizontal = (from: Point, to: Point): boolean =>
  Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);

/** A committed segment as a thin box, which is what lets `getOverlapAlong` score it. */
const toLane = (from: Point, to: Point): { across: number; box: WorldRect } => {
  const isHorizontalSegment = isHorizontal(from, to);
  const across = isHorizontalSegment ? from.y : from.x;
  const half = LANE_PITCH / 2;

  return {
    across,
    box: isHorizontalSegment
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
const getBucketsAt = (across: number): number[] => {
  const bucket = Math.round(across / LANE_PITCH);
  return [bucket - 1, bucket, bucket + 1];
};

const claimLane = (lanes: Lanes, from: Point, to: Point): void => {
  if (from.x === to.x && from.y === to.y) return;

  const { across, box } = toLane(from, to);
  const side = isHorizontal(from, to) ? lanes.horizontal : lanes.vertical;
  const bucket = Math.round(across / LANE_PITCH);

  side.set(bucket, [...(side.get(bucket) ?? []), box]);
};

/** Every committed segment this one could lie along. */
const findLanesNear = (lanes: Lanes, from: Point, to: Point): WorldRect[] => {
  const isHorizontalSegment = isHorizontal(from, to);
  const side = isHorizontalSegment ? lanes.horizontal : lanes.vertical;

  return getBucketsAt(isHorizontalSegment ? from.y : from.x).flatMap(
    (bucket) => side.get(bucket) ?? [],
  );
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
const getClearBends = (
  from: Point,
  fromSide: EdgeSide,
  to: Point,
  toSide: EdgeSide,
  stubs: { from: number; to: number },
  obstacles: readonly WorldRect[],
  extents: readonly WorldRect[],
  lanes: Lanes,
): Point[] => {
  const leaving = buildOffsetPoint(from, fromSide, stubs.from);
  const arriving = buildOffsetPoint(to, toSide, stubs.to);
  const isOnVerticalAxis = isTopOrBottom(fromSide);
  const getAlongCoordinate = (point: Point): number => (isOnVerticalAxis ? point.y : point.x);

  const sumOver = (from: Point, to: Point, boxes: readonly WorldRect[]): number =>
    boxes.reduce((total, box) => total + getOverlapAlong(from, to, box), 0);

  const buildCoverage = (
    bends: Point[],
    nearCards: readonly WorldRect[],
    nearExtents: readonly WorldRect[],
  ): Coverage =>
    [leaving, ...bends, arriving].reduce<Coverage>(
      (total, point, index, path) => {
        const previous = path[index - 1];
        if (!previous) return total;

        return {
          card: total.card + sumOver(previous, point, nearCards),
          extent: total.extent + sumOver(previous, point, nearExtents),
          lane: total.lane + sumOver(previous, point, findLanesNear(lanes, previous, point)),
        };
      },
      { card: 0, extent: 0, lane: 0 },
    );

  // The expected shape first, so it wins whenever nothing is in the way and ties
  // go to it: the midpoint for a Z, the plain corner for the other pair.
  const isSameAxis = isTopOrBottom(fromSide) === isTopOrBottom(toSide);
  const spread = buildBendCandidates(getAlongCoordinate(leaving), getAlongCoordinate(arriving));
  const candidates = isSameAxis ? spread : [getAlongCoordinate(arriving), ...spread];

  /*
   * The same Z, turned onto the other axis — and it is the whole of the repair
   * for the one shape the search could not reach.
   *
   * A Z leaves its middle segment free and its two LEGS fixed, at whatever
   * coordinate each anchor sits on. When both endpoints share a row, that is
   * exactly the row anything between them is on, and no value of the free
   * coordinate lifts a leg off it — measured at 12 of 28 single-node drags
   * putting a line through a card. Turning the Z the other way swaps which part
   * is free: the legs become short segments out of each stub, and the long one
   * moves to a lane this can choose.
   *
   * Listed second, so a tie still goes to the shape a user expects. Offered
   * only for a same-axis pair, because the other pair already has the freedom —
   * its two stubs travel on different axes, so its corner is not fixed to
   * either anchor's line.
   *
   * The reach is deliberately larger than `buildBendCandidates` gives: with both
   * anchors on one row its span is zero, and it falls back to four stubs, which
   * does not clear a card that is 120 tall before its name and marks.
   */
  const getAcrossCoordinate = (point: Point): number => (isOnVerticalAxis ? point.x : point.y);
  const crossing = isSameAxis
    ? Array.from(
        { length: MAX_CROSS_LANE_STEPS * 2 + 1 },
        (_, index) => index - MAX_CROSS_LANE_STEPS,
      ).map(
        (steps) =>
          (getAcrossCoordinate(leaving) + getAcrossCoordinate(arriving)) / 2 + steps * LANE_PITCH,
      )
    : [];

  const routes = [
    ...candidates.map((at) => buildZigZagPoints(leaving, arriving, isOnVerticalAxis, at)),
    ...crossing.map((at) => buildZigZagPoints(leaving, arriving, !isOnVerticalAxis, at)),
  ];

  /*
   * The cards this edge could possibly touch, rather than every card on the
   * board.
   *
   * Scoring is ten candidate routes over three segments each, so an unfiltered
   * `obstacles` costs thirty `getOverlapAlong` calls per card per edge — over a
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
  const overlapsBounds = (box: WorldRect): boolean =>
    box.maxX >= bounds.minX &&
    box.minX <= bounds.maxX &&
    box.maxY >= bounds.minY &&
    box.minY <= bounds.maxY;

  const nearCards = obstacles.filter(overlapsBounds);
  const nearExtents = extents.filter(overlapsBounds);

  const scored = routes.map((bends) => ({
    bends,
    covered: buildCoverage(bends, nearCards, nearExtents),
  }));

  // Strictly better, so a tie keeps the earlier candidate — which is what puts
  // the expected shape first in the list and lets it win when nothing is in the way.
  const best = scored.reduce((winner, candidate) =>
    isBetterThan(candidate.covered, winner.covered) ? candidate : winner,
  );

  return best.bends;
};

/**
 * The same anchors, for a reader whose positions come from the DOCUMENT — and
 * remembered against the design that produced them.
 *
 * **This is the pointer path, and it was recomputing everything on every move.**
 * `pickAt` runs on `pointermove` with no throttle, and it genuinely needs `waypoints`:
 * a hit test given only the two sides walks a path the router already moved off
 * the cards. So the routing cannot be skipped — but a design does not change
 * while a mouse crosses it, and the store replaces the object on every edit, so
 * identity is exactly the right key. One computation per edit rather than one
 * per pointer event.
 *
 * Separate from `resolveEdgeAttachments` rather than replacing it, because the
 * RENDERER's lookup is not derivable this way: `edge-labels` reads a live
 * position off each renderable, which is what a node being dragged actually
 * sits at and is not what `resolvePositions` would say. Memoising that on the
 * design would hand the renderer a stale answer for the whole of a drag.
 *
 * `components` is compared because nothing stops a second registry, and the
 * guard costs one reference check.
 */
const attachmentsByDesign = new WeakMap<
  Design,
  { components: ReadonlyMap<string, ComponentDefinition>; attachments: Map<string, EdgeAttachment> }
>();

export const buildEdgeAttachments = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): Map<string, EdgeAttachment> => {
  const cached = attachmentsByDesign.get(design);
  if (cached && cached.components === components) return cached.attachments;

  const attachments = resolveEdgeAttachments(design, buildEndpointLookup(design, components));

  attachmentsByDesign.set(design, { components, attachments });

  return attachments;
};
