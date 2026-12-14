import { findKeptWaypoints } from "@/board/edge-attachments";
import {
  buildOffsetPoint,
  EDGE_BADGE_RADIUS,
  getEdgeApexPoint,
  getPlainStub,
} from "@/board/edge-geometry";

import type { EdgeAttachment } from "@/board/edge-attachments";
import type { Point, Projector } from "@/board/projection";

/**
 * The segments of a drawn edge, as things to slide.
 *
 * **A segment moves along its own normal, and that is the whole interaction.**
 * The obvious alternative — a handle on each bend, dragged anywhere — was built
 * first and is wrong for an orthogonal route: `EdgeRoute.waypoints` is a list of
 * points the line must PASS THROUGH, so a point dragged off the segment it came
 * from makes the path detour to it and come straight back, drawing a spike.
 * That is not a mistake in the drag, it is what "go through here" means, and no
 * amount of tuning removes it.
 *
 * Sliding a segment says the thing somebody actually means by moving a bend: this
 * stretch of line should be further over. It writes the two corners the segment
 * needs, it cannot express a shape the router would not have drawn, and the
 * constraint is visible — a horizontal segment only moves up and down.
 */

/** How big a segment handle is drawn, in screen pixels. Smaller than an end's. */
export const SEGMENT_HANDLE_RADIUS_PX = 4.5;

/**
 * How far from an end handle the pointer may be and still take it, in SCREEN
 * pixels.
 *
 * Screen rather than world, because the handle is drawn at a fixed screen size:
 * a world tolerance shrinks with the zoom while the disc does not, so at half
 * scale the drawn mark is bigger than the thing you can hit — the pointer
 * disagreeing with the eye, which is what `BoardShowing` exists to prevent.
 * A little larger than the drawn radius, which is the usual courtesy for a
 * small round target.
 */
export const END_HANDLE_HIT_RADIUS_PX = 10;

/**
 * How much room a segment needs before it offers a handle, in screen pixels.
 *
 * Screen rather than world, because the handles are drawn at a fixed screen
 * size: a world threshold keeps offering one on a segment that has shrunk to
 * nothing, and the marks then pile into each other as the board zooms out.
 * Eight radii is enough that two adjacent handles never touch.
 */
const HANDLE_CLEARANCE_PX = SEGMENT_HANDLE_RADIUS_PX * 8;

/**
 * Where a segment's handle sits: the middle of the segment, except where that is the apex.
 *
 * The apex belongs to the edge's first badge and its label, so on the segment that holds it the
 * handle sits one clearance beyond it, toward the target. The badge row runs the other way, so
 * the handle is clear of every badge however many there are. The clearance is a badge's
 * half-width plus the handle's hit radius, so the two hit areas do not touch at any zoom.
 *
 * A segment too short to hold both keeps the handle in the middle.
 */
const getHandleAt = (start: Point, end: Point, apex: Point, onScreen: number): Point => {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  if (length === 0 || onScreen === 0) return middle;

  const along = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  const apexAt = (apex.x - start.x) * along.x + (apex.y - start.y) * along.y;
  const apexOff = Math.abs((apex.x - start.x) * along.y - (apex.y - start.y) * along.x);
  const isApexOnSegment = apexOff <= APEX_ON_SEGMENT_TOLERANCE && apexAt >= 0 && apexAt <= length;
  if (!isApexOnSegment) return middle;

  const worldPerPixel = length / onScreen;
  const clearance = EDGE_BADGE_RADIUS + END_HANDLE_HIT_RADIUS_PX * worldPerPixel;
  const room = length - END_HANDLE_HIT_RADIUS_PX * worldPerPixel;
  const handleAt = Math.max(length / 2, apexAt + clearance);
  if (handleAt > room) return middle;

  return { x: start.x + along.x * handleAt, y: start.y + along.y * handleAt };
};

/** How far the apex may sit off a segment's line and still be on it, in world units. */
const APEX_ON_SEGMENT_TOLERANCE = 0.01;

/** What one corner of a slid segment becomes, in the edge's declared `waypoints`. */
export interface BendEnd {
  at: Point;
  /** The entry of `waypoints` this corner writes. */
  index: number;
  /** Whether it replaces the entry there, or is inserted before it. */
  replaces: boolean;
}

export interface SegmentHandle {
  /** Where the handle is drawn: the middle of the segment, or clear of the apex if that is the apex. */
  at: Point;
  /** Whether the segment is horizontal, and so which coordinate a drag changes. */
  isHorizontal: boolean;
  /** Its two corners, in path order. */
  ends: [BendEnd, BendEnd];
}

/** A point moved onto a new line, across whichever axis its segment does not use. */
const withAcross = (point: Point, isHorizontal: boolean, coordinate: number): Point =>
  isHorizontal ? { x: point.x, y: coordinate } : { x: coordinate, y: point.y };

/** Where an edge's two stubs end, which is where its declared waypoints begin. */
const buildStubEnds = (attachment: EdgeAttachment): { leaving: Point; arriving: Point } => ({
  leaving: buildOffsetPoint(
    attachment.from,
    attachment.fromSide,
    attachment.fromStub ?? getPlainStub(attachment.fromSide),
  ),
  arriving: buildOffsetPoint(
    attachment.to,
    attachment.toSide,
    attachment.toStub ?? getPlainStub(attachment.toSide),
  ),
});

/**
 * Every segment an edge offers to slide, in path order.
 *
 * The projector is for the clearance threshold and nothing else. Both the
 * renderer and the hit test call this, which is the point: a handle the pointer
 * can take and one the eye can see have to be the same set, and computing it
 * once is the only way to guarantee they are.
 */
export const getSegmentHandles = (
  attachment: EdgeAttachment,
  declared: readonly Point[],
  projector: Projector,
): SegmentHandle[] => {
  const { leaving, arriving } = buildStubEnds(attachment);

  /*
   * The path BEFORE `buildEdgePath` dedupes it, which is the only version the index
   * arithmetic below survives.
   *
   * `buildPathThrough` emits a corner and then the waypoint itself for each one,
   * after `[from, leaving]` — so the k-th survivor sits at index `2k + 3`. That
   * holds exactly until a turn lands on a point already there and `dedupe` drops
   * it, which is the case its own docstring calls free ("a waypoint already on
   * the path costs nothing") and which would silently shift every handle after
   * it onto the wrong entry of `waypoints`.
   *
   * Read off the shape rather than searched for by coordinate: two waypoints on
   * one line are indistinguishable by value, so a search would pick whichever
   * came first and write the drag into the wrong one. The duplicates dedupe
   * would have removed are zero-length segments here, and the runs below absorb
   * them rather than cutting on them.
   */
  const drawn = [attachment.from, leaving, ...(attachment.bends ?? []), arriving, attachment.to];

  const surviving = findKeptWaypoints(
    declared,
    leaving,
    attachment.fromSide,
    arriving,
    attachment.toSide,
  );
  const declaredAt = new Map(surviving.map((index, order) => [2 * order + 3, index]));

  /*
   * A corner that is not a declared waypoint is INSERTED before the first
   * survivor further along the path, which is what keeps `waypoints` in the order the
   * line walks it. A corner past every survivor appends.
   */
  const buildBendEndAt = (index: number, point: Point): BendEnd => {
    const declaredIndex = declaredAt.get(index);
    if (declaredIndex !== undefined) return { at: point, index: declaredIndex, replaces: true };

    const before = surviving.filter((_, order) => 2 * order + 3 < index).length;
    return { at: point, index: surviving[before] ?? declared.length, replaces: false };
  };

  /** Whether the path runs straight through a point rather than turning at it. */
  const isStraightThrough = (index: number): boolean => {
    const [before, here, after] = [drawn[index - 1], drawn[index], drawn[index + 1]];
    if (!before || !here || !after) return false;

    return (
      (before.x === here.x && here.x === after.x) || (before.y === here.y && here.y === after.y)
    );
  };

  /*
   * Where the drawn path may be cut, which is not at every point on it.
   *
   * **Neither stub is a segment.** A stub's near corner IS the anchor, so
   * sliding one writes a waypoint at the card's own edge, the trim removes it,
   * and the line goes out to the new coordinate and comes straight back. That
   * is not a tuning question: `waypoints` cannot express a moved anchor, so a stub has
   * nothing to write. It reached the board because the fallback below takes the
   * longest segment and a straight edge's segments are all one stub long.
   *
   * **Between them, a straight run is ONE segment** however many turns lie along
   * it. `getClearBends` returns a degenerate Z for a straight line — two turns at
   * the same point — which cut a 48-unit run into 24, 0 and 24 and sent the tie
   * for longest to whichever came first. The turns inside a run are the router's
   * and are recomputed on the next resolve; only the two ends reach `waypoints`.
   *
   * A DECLARED waypoint stops a run, because it does reach `waypoints`. Sliding across
   * one would move the ends and leave it behind, drawing a spike out to a point
   * the drag never touched.
   */
  const [firstCut, lastCut] = [1, drawn.length - 2];
  const cutPoints = drawn.flatMap((point, index) => {
    if (index < firstCut || index > lastCut) return [];
    const isEnd = index === firstCut || index === lastCut;

    return isEnd || declaredAt.has(index) || !isStraightThrough(index) ? [{ index, point }] : [];
  });

  const apex = getEdgeApexPoint(attachment.from, attachment.to, attachment);
  const segments = cutPoints
    .slice(1)
    .flatMap((end, order): { onScreen: number; handle: SegmentHandle }[] => {
      const start = cutPoints[order];
      if (!start || (start.point.x === end.point.x && start.point.y === end.point.y)) return [];

      const [here, there] = [projector.project(start.point), projector.project(end.point)];
      const onScreen = Math.hypot(there.x - here.x, there.y - here.y);

      return [
        {
          onScreen,
          handle: {
            at: getHandleAt(start.point, end.point, apex, onScreen),
            isHorizontal:
              Math.abs(end.point.x - start.point.x) >= Math.abs(end.point.y - start.point.y),
            ends: [buildBendEndAt(start.index, start.point), buildBendEndAt(end.index, end.point)],
          },
        },
      ];
    });

  /*
   * Whichever segments have room — and if none does, the longest anyway.
   *
   * The fallback is what stops a selected edge being a dead end. Two cards side
   * by side are joined by segments that are all shorter than the clearance, so
   * selecting that edge offered nothing at all: the user clicks the line, the
   * board says nothing, and the only available reading is that the feature is
   * broken. One handle on the longest segment is honest — it is the segment with the
   * most room, even when that is not much — and it is never no answer.
   */
  const roomy = segments.filter(({ onScreen }) => onScreen >= HANDLE_CLEARANCE_PX);
  if (roomy.length > 0) return roomy.map(({ handle }) => handle);

  const longest = segments.reduce<(typeof segments)[number] | undefined>(
    (best, segment) => (best && best.onScreen >= segment.onScreen ? best : segment),
    undefined,
  );

  return longest ? [longest.handle] : [];
};

/**
 * The edge's declared `waypoints` with one segment slid onto a new line.
 *
 * **The far corner is written first**, so the near one's index is still valid
 * when it lands: every write here is at or before the one after it in path
 * order, and an insert shifts everything from its own index on. Doing it the
 * other way round put the two corners in the wrong order the moment a segment with
 * no declared corner at either end was moved.
 *
 * Returns where the two corners ended up as well as the array, because a drag
 * that has already written once must go on writing THOSE entries rather than
 * inserting a third and a fourth on the next frame.
 */
/**
 * The declared waypoints the path actually turns at, as points.
 *
 * Here rather than in `render/` because it is a fact about the route, and the
 * renderer's job is to paint what it is handed. It is also the difference
 * between a bend the user placed and one the router chose, which is the
 * distinction the fixed-side mark exists to draw.
 *
 * A waypoint behind a stub is left out: `findKeptWaypoints` declines to draw it, so
 * a mark there would sit where the path has no corner. It is still an
 * instruction, and moving the node it hides behind brings both back.
 */
export const getDrawnBends = (attachment: EdgeAttachment, declared: readonly Point[]): Point[] => {
  if (declared.length === 0) return [];

  const { leaving, arriving } = buildStubEnds(attachment);

  return findKeptWaypoints(declared, leaving, attachment.fromSide, arriving, attachment.toSide).map(
    (index) => declared[index] as Point,
  );
};

export const withMovedSegment = (
  declared: readonly Point[],
  handle: SegmentHandle,
  coordinate: number,
): { waypoints: Point[]; waypointIndices: [number, number] } => {
  const [first, second] = handle.ends;
  const waypoints = [...declared];

  const place = (end: BendEnd): number => {
    const movedBend = withAcross(end.at, handle.isHorizontal, coordinate);
    if (end.replaces) waypoints[end.index] = movedBend;
    else waypoints.splice(end.index, 0, movedBend);
    return end.index;
  };

  const secondIndex = place(second);
  const firstIndex = place(first);

  return {
    waypoints,
    waypointIndices: [firstIndex, first.replaces ? secondIndex : secondIndex + 1],
  };
};

/**
 * How close two coordinates count as lying on one line, in world units.
 *
 * A dragged segment snaps to the grid while an anchor sits wherever `buildOffsetsAlong`
 * put it, so a waypoint laid flush against a stub is flush to within a rounding
 * rather than exactly. draw.io rounds to whole pixels at the same three places
 * and for the same reason.
 */
const SAME_LINE = 0.5;

/** Whether the middle point turns a corner, or merely sits on the line. */
const isBendBetween = (before: Point, at: Point, after: Point): boolean => {
  const isSameCoordinate = (one: number, other: number): boolean =>
    Math.abs(one - other) < SAME_LINE;
  const isSamePoint = (one: Point, other: Point): boolean =>
    isSameCoordinate(one.x, other.x) && isSameCoordinate(one.y, other.y);

  // A point already stood on turns nothing, whichever way the line goes next.
  if (isSamePoint(before, at) || isSamePoint(at, after)) return false;

  return (
    !(isSameCoordinate(before.x, at.x) && isSameCoordinate(at.x, after.x)) &&
    !(isSameCoordinate(before.y, at.y) && isSameCoordinate(at.y, after.y))
  );
};

/**
 * The declared waypoints that still bend something, in path order.
 *
 * **A segment slid flush with its neighbour leaves a corner that no longer turns**,
 * and `withMovedSegment` cannot drop it while the drag is live: the gesture
 * holds its two corners by INDEX, so collapsing the array mid-drag would move
 * the entries the next frame writes. So the drag writes freely and this settles
 * the result once the segment is put down — the same split draw.io makes, which
 * merges in its preview and again in `connect`.
 *
 * Without it a route accumulates points that draw nothing: a zero-length segment,
 * and a waypoint that says "pass through here" about somewhere the line was
 * going anyway. `getSegmentHandles` hides them, since the clearance test discards a
 * segment with no length, so nothing on screen ever says they are there.
 *
 * The stubs stand in as the outer neighbours, which is what lets the FIRST and
 * last waypoint be judged at all. A point is compared against the last one kept
 * rather than the one before it in the input, so three that flatten together
 * collapse to none rather than to the middle one.
 *
 * It only ever drops a point the path already ignores. A waypoint behind a stub
 * is left alone deliberately — `findKeptWaypoints` declines to draw it, but it is
 * still an instruction, and moving the node it hides behind brings it back.
 */
export const findBendingWaypoints = (
  attachment: EdgeAttachment,
  declared: readonly Point[],
): Point[] => {
  const { leaving, arriving } = buildStubEnds(attachment);

  return declared.reduce<Point[]>((kept, point, index) => {
    const before = kept[kept.length - 1] ?? leaving;
    const after = declared[index + 1] ?? arriving;

    return isBendBetween(before, point, after) ? [...kept, point] : kept;
  }, []);
};
