import { getNode } from "kzkt/design/lookup";

import {
  buildBendCandidates,
  buildOffsetPoint,
  buildZigZagPoints,
  getPlainStub,
  getStubWithinFreeSpace,
  isFacingTowardTarget,
  isTopOrBottom,
  resolveCrossedStubs,
} from "./edge-geometry";
import { resolvePositions } from "./layout";
import { getExtentBounds, getExtentSize } from "./node-frame";
import { getCardBounds, getCrestRiseAt } from "./node-geometry";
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

export type EndpointLookup = (nodeId: string) => EdgeEndNode | undefined;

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

export const hasWaypoints = (route: EdgeRoute | undefined): boolean =>
  (route?.waypoints?.length ?? 0) > 0;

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
  towards: Point;
  isAimedAtBend: boolean;
}

/**
 * Which side each end of each edge wants.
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

    const position = here.position;
    const towards = other.position;

    const route = design.routes?.[edge.id];
    const chosenSide = route?.[end]?.side;
    const nearestBend = end === "from" ? route?.waypoints?.at(0) : route?.waypoints?.at(-1);
    const aimedBend = chosenSide ? nearestBend : undefined;

    // `towards` is the far node, and which face an edge leaves by is a fact about the two
    // cards. Where along a face it sits follows the end's own bend instead, once the
    // face is pinned and the edge has a bend.
    return {
      edgeId: edge.id,
      end,
      nodeId,
      side: chosenSide ?? getFacingSide(position, towards),
      towards: aimedBend ?? towards,
      isAimedAtBend: aimedBend !== undefined,
    };
  };

  return design.edges.flatMap((edge) => {
    const from = getSideClaim(edge, "from", edge.from.nodeId, edge.to.nodeId);
    const to = getSideClaim(edge, "to", edge.to.nodeId, edge.from.nodeId);

    return from && to ? [from, to] : [];
  });
};

/**
 * Which declared waypoints an edge actually walks through, by index.
 *
 * **Indices rather than points, and exported rather than private, because two
 * readers need the same answer.** The router walks the survivors; the board
 * hangs a drag handle on each one and has to know which entry of the DECLARED
 * array that handle writes back to. Re-deriving the test on the board's side
 * would be two implementations of one decision, and they would disagree the
 * first time either moved.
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
 */
const buildPortOffsetComparator =
  (side: EdgeSide, centre: Point, getAsk: (claim: Claim) => number) =>
  (left: Claim, right: Claim): number => {
    const getAlongCoordinate = (point: Point): number => (isTopOrBottom(side) ? point.x : point.y);
    const getAcrossDistance = (point: Point): number =>
      Math.abs(isTopOrBottom(side) ? point.y - centre.y : point.x - centre.x);

    const byAsk = getAsk(left) - getAsk(right);
    if (byAsk !== 0) return byAsk;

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
    const isLeftOrRight = side === "left" || side === "right";
    const getAlongSideCoordinate = (point: Point): number => (isLeftOrRight ? point.y : point.x);
    /*
     * Each claim asks for the lattice point nearest the MIDPOINT between its two cards.
     *
     * The midpoint rather than the far end, and the difference is the whole of whether
     * this works. Aiming at the far end makes both ends of one edge chase each other: two
     * cards a step apart each round toward the other's centre, overshoot, and swap — so
     * the step survives, inverted. Asking for the point BETWEEN them is what the rule
     * before 2026-09-05 did, and its reason transfers exactly: two ends asking for the
     * midpoint agree whenever a straight line is possible at all.
     */
    const midpoint = (claim: Claim): number =>
      centre === undefined || claim.isAimedAtBend
        ? getAlongSideCoordinate(claim.towards)
        : (getAlongSideCoordinate(centre) + getAlongSideCoordinate(claim.towards)) / 2;
    const ordered = centre
      ? [...sharing].sort(buildPortOffsetComparator(side, centre, midpoint))
      : [...sharing];

    const box = centre ? getCardBounds(centre) : undefined;
    const usableRange = box
      ? isLeftOrRight
        ? { min: box.minY + PORT_INSET, max: box.maxY - PORT_INSET }
        : { min: box.minX + PORT_INSET, max: box.maxX - PORT_INSET }
      : { min: 0, max: 0 };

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
      const position = lookup(entry.nodeId)?.position;
      const offset = offsets[index];
      if (!position || offset === undefined) return;

      const port = getPointAtOffset(position, side, offset);
      placed.set(`${entry.edgeId}:${entry.end}`, port);
      const riseUnits = side === "top" ? getCrestRiseAt(position, port.x) : 0;
      /*
       * Nested outward in the order the offsets already run, so the approaches do
       * not cross each other on their way in — the same ordering the offsets use,
       * for the same reason.
       */
      stubLengthByEnd.set(
        `${entry.edgeId}:${entry.end}`,
        hasWaypoints(design.routes?.[entry.edgeId])
          ? getPlainStub(side, riseUnits)
          : getPlainStub(side, riseUnits) + index * STUB_PITCH,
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
    const position = lookup(node.id)?.position;
    return position ? [getCardBounds(position)] : [];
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
      const position = lookup(node.id)?.position;
      return position ? [[node.id, getExtentBounds(position)] as const] : [];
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

    const walked = waypoints.reduce<{ point: Point; isHorizontal: boolean; bends: Point[] }>(
      ({ point, isHorizontal, bends }, waypoint) => ({
        point: waypoint,
        isHorizontal: !isHorizontal,
        bends: [
          ...bends,
          isHorizontal ? { x: waypoint.x, y: point.y } : { x: point.x, y: waypoint.y },
          waypoint,
        ],
      }),
      { point: leaving, isHorizontal: !isTopOrBottom(fromSide), bends: [] },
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
      Math.sign(getAlongCoordinate(arriving) - getAlongCoordinate(walked.point)) ===
        -Math.sign(getAlongCoordinate(walked.point) - getAlongCoordinate(corner));
    const isClosingOnFreeAxis = walked.isHorizontal !== isReversing;

    return [
      ...walked.bends,
      isClosingOnFreeAxis
        ? { x: arriving.x, y: walked.point.y }
        : { x: walked.point.x, y: arriving.y },
    ];
  };

  const isBent = (edge: Edge): boolean => hasWaypoints(design.routes?.[edge.id]);

  // Pinned routes first, so free edges route around them (scope-layered-layout.md §10).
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

    const extentsInTheWay = design.nodes.flatMap((node) => {
      const position = lookup(node.id)?.position;
      const isEndCard = node.id === edge.from.nodeId || node.id === edge.to.nodeId;
      return position && !isEndCard ? [getExtentBounds(position)] : [];
    });
    const { from: fromStub, to: toStub } = resolveCrossedStubs({
      from,
      fromSide,
      fromStub: getStubWithinFreeSpace(
        {
          port: from,
          side: fromSide,
          stub: stubLengthByEnd.get(`${edge.id}:from`) ?? getPlainStub(fromSide),
        },
        extentsInTheWay,
      ),
      to,
      toSide,
      toStub: getStubWithinFreeSpace(
        {
          port: to,
          side: toSide,
          stub: stubLengthByEnd.get(`${edge.id}:to`) ?? getPlainStub(toSide),
        },
        extentsInTheWay,
      ),
    });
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
 * **The order is what a user LOSES, not how untidy it looks**, and it was
 * written the other way round first. `card` is the face: a line through it
 * misreads the topology. `lane` is a segment another edge has already taken, and it
 * is the same kind of harm one step quieter — two edges drawn as one line, where
 * nothing on the board says there are two. `extent` is the label above a node and
 * the marks below it: a line across those is untidy and costs nothing, because
 * the line and the label are both still there to read.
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
  const fullSpread = buildBendCandidates(getAlongCoordinate(leaving), getAlongCoordinate(arriving));
  const nearestStubEnd = Math.min(getAlongCoordinate(leaving), getAlongCoordinate(arriving));
  const farthestStubEnd = Math.max(getAlongCoordinate(leaving), getAlongCoordinate(arriving));
  const spread = isFacingTowardTarget(from, fromSide, to, toSide)
    ? fullSpread.filter(
        (coordinate) => coordinate >= nearestStubEnd - 1e-9 && coordinate <= farthestStubEnd + 1e-9,
      )
    : fullSpread;
  const candidates = isSameAxis ? spread : [getAlongCoordinate(arriving), ...spread];

  /*
   * The same Z, turned onto the other axis — and it is the whole of the repair
   * for the one shape the search could not reach.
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
    ...candidates.map((middleCoordinate) =>
      buildZigZagPoints(leaving, arriving, isOnVerticalAxis, middleCoordinate),
    ),
    ...crossing.map((middleCoordinate) =>
      buildZigZagPoints(leaving, arriving, !isOnVerticalAxis, middleCoordinate),
    ),
  ];

  /*
   * The cards this edge could possibly touch, rather than every card on the
   * board.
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
