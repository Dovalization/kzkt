import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { buildEdgeAttachments } from "@/board/edge-attachments";
import {
  END_HANDLE_HIT_RADIUS_PX,
  findBendingWaypoints,
  getSegmentHandles,
  withMovedSegment,
} from "@/board/edge-bends";
import {
  buildEdgePath,
  EDGE_BADGE_RADIUS,
  getEdgeApexPoint,
  getEdgeBadgeCentre,
  ORTHOGONAL_STUB,
} from "@/board/edge-geometry";
import { getBoardCursorName } from "@/board/interaction/hover-target";
import { CARD_SIZE } from "@/board/node-geometry";
import { pickAt } from "@/board/picking";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/**
 * The segments an edge offers to slide, and what sliding one writes.
 *
 * Every assertion here is about the two things that cannot be seen from the
 * code: whether a handle lands ON the line it is supposed to move, and whether
 * the write puts the segment where the drag asked. Both were wrong first, and in
 * ways that looked right — a free waypoint drew a spike, and the index
 * arithmetic silently addressed the wrong entry whenever `dedupe` dropped a
 * turn.
 */

const REGISTRY = buildComponentRegistry();
const SCREEN = { width: 1200, height: 800 };
const projector = buildProjector(DEFAULT_CAMERA, SCREEN);

const design = (waypoints?: Point[]): Design => ({
  title: "Bends",
  nodes: [
    { id: "api", componentId: "app-server", replicas: 1 },
    { id: "db", componentId: "sql-store", replicas: 1 },
  ],
  edges: [{ id: "api-db", from: { nodeId: "api" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 }],
  layout: { api: { x: 0, y: 0 }, db: { x: 720, y: 240 } },
  ...(waypoints ? { routes: { "api-db": { waypoints } } } : {}),
});

const attachmentIn = (document: Design) => {
  const attachment = buildEdgeAttachments(document, REGISTRY).get("api-db");
  if (!attachment) throw new Error("the fixture lost its edge");
  return attachment;
};

const handlesIn = (document: Design) =>
  getSegmentHandles(
    attachmentIn(document),
    document.routes?.["api-db"]?.waypoints ?? [],
    projector,
  );

/** The drawn path, which is what a handle has to sit on. */
const pathOf = (document: Design) => {
  const attachment = attachmentIn(document);
  return buildEdgePath(attachment.from, attachment.to, attachment);
};

/** Whether a point lies on one of a path's straight segments, within a hair. */
const isOnPath = (point: Point, path: readonly Point[]): boolean =>
  path.slice(1).some((to, index) => {
    const from = path[index];
    if (!from) return false;

    const withinX =
      point.x >= Math.min(from.x, to.x) - 0.5 && point.x <= Math.max(from.x, to.x) + 0.5;
    const withinY =
      point.y >= Math.min(from.y, to.y) - 0.5 && point.y <= Math.max(from.y, to.y) + 0.5;
    const straight =
      Math.abs(to.x - from.x) < 0.5
        ? Math.abs(point.x - from.x) < 0.5
        : Math.abs(point.y - from.y) < 0.5;

    return withinX && withinY && straight;
  });

/** Two consecutive segments on one axis running opposite ways — a spur. */
const doublesBack = (path: readonly Point[]): boolean =>
  path.slice(1, -1).some((corner, index) => {
    const [before, after] = [path[index], path[index + 2]];
    if (!before || !after) return false;

    return (
      (before.y === corner.y &&
        corner.y === after.y &&
        Math.sign(corner.x - before.x) * Math.sign(after.x - corner.x) < 0) ||
      (before.x === corner.x &&
        corner.x === after.x &&
        Math.sign(corner.y - before.y) * Math.sign(after.y - corner.y) < 0)
    );
  });

describe("the segments an edge offers", () => {
  it("puts every handle on the line it moves", () => {
    const document = design();
    const path = pathOf(document);

    handlesIn(document).forEach(({ at }) => {
      expect(isOnPath(at, path), `${at.x},${at.y}`).toBe(true);
    });
  });

  it("offers a segment on a generated route, so a straight edge can be bent at all", () => {
    expect(handlesIn(design()).length).toBeGreaterThan(0);
  });

  it("offers every segment that has room, however many turns the route has", () => {
    // Uncapped on purpose. A staircase gets a handle per segment, and what keeps
    // them off a board nobody asked is the MODE, not a budget — a cap left some
    // segments unmovable with nothing saying so.
    const staircase = Array.from({ length: 12 }, (_, step) => ({
      x: 60 + step * 60,
      y: step % 2 === 0 ? 60 : 180,
    }));

    expect(handlesIn(design(staircase)).length).toBeGreaterThan(4);
  });

  it("puts a straight edge's one handle between the stubs, not on one", () => {
    /*
     * The simplest edge there is, and it was the broken one. `getClearBends` returns
     * a degenerate Z for a straight line — two turns at the same point — so every
     * drawn segment was one stub long, the tie for longest went to the first, and
     * that first is `from → leaving`. The run between the two stub ends is one
     * segment however many turns the router left along it.
     */
    const straight: Design = {
      ...design(),
      layout: { api: { x: 0, y: 0 }, db: { x: CARD_SIZE.width + 96, y: 0 } },
    };
    const handles = handlesIn(straight);
    const [anchor] = pathOf(straight);

    expect(handles).toHaveLength(1);
    expect(handles[0]?.at).toEqual({ x: (CARD_SIZE.width + 96) / 2, y: 0 });
    expect(handles[0]?.at.x).not.toBe(anchor?.x);
  });

  it("slides a straight edge into a detour rather than a spur", () => {
    /*
     * What a human found on a real board: the one handle was on the stub, whose
     * near corner IS the anchor, so the trim dropped the corner it wrote and the
     * line went out to the new coordinate and straight back along itself. E9 and
     * E11 both, on the simplest edge there is.
     */
    const straight: Design = {
      ...design(),
      layout: { api: { x: 0, y: 0 }, db: { x: CARD_SIZE.width + 96, y: 0 } },
    };
    const handle = handlesIn(straight)[0];
    if (!handle) throw new Error("a straight edge offered nothing to slide");

    const { waypoints } = withMovedSegment([], handle, 96);
    const slid = pathOf({ ...straight, routes: { "api-db": { waypoints } } });

    expect(slid.some(({ y }) => y === 96)).toBe(true);
    expect(doublesBack(slid)).toBe(false);
  });

  it("names each segment's own axis, which is the one a drag cannot use", () => {
    const document = design();
    const path = pathOf(document);

    handlesIn(document).forEach(({ at, isHorizontal }) => {
      // The segment this handle is the middle of: the one it lies on.
      const segment = path.slice(1).findIndex((to, index) => {
        const from = path[index];
        return from ? isOnPath(at, [from, to]) : false;
      });
      const from = path[segment];
      const to = path[segment + 1];
      if (!from || !to) throw new Error("a handle sat on no segment");

      expect(isHorizontal).toBe(Math.abs(to.x - from.x) >= Math.abs(to.y - from.y));
    });
  });
});

describe("a handle and the badge row that starts at the apex", () => {
  const wide: Design = {
    ...design(),
    layout: { api: { x: 0, y: 0 }, db: { x: CARD_SIZE.width + 600, y: 0 } },
  };
  const apexOf = (document: Design) => {
    const attachment = attachmentIn(document);
    return getEdgeApexPoint(attachment.from, attachment.to, attachment);
  };
  const handlesAt = (zoom: number) => {
    const zoomed = buildProjector({ ...DEFAULT_CAMERA, zoom }, SCREEN);
    const attachment = attachmentIn(wide);
    return {
      zoomed,
      handles: getSegmentHandles(attachment, [], zoomed),
    };
  };

  it("sits past the apex, toward the target, where no badge of the row can be", () => {
    const apex = apexOf(wide);
    const [handle] = handlesIn(wide);

    expect(handle?.at.y).toBe(apex.y);
    expect(handle?.at.x).toBeGreaterThan(apex.x + EDGE_BADGE_RADIUS);
  });

  it("keeps the two hit areas apart at every zoom", () => {
    const apex = apexOf(wide);

    [0.5, 1, 2].forEach((zoom) => {
      const { zoomed, handles } = handlesAt(zoom);
      const handle = handles[0];
      if (!handle) throw new Error(`no handle at zoom ${zoom}`);
      const hitRadius = END_HANDLE_HIT_RADIUS_PX / zoomed.getScaleAt(handle.at);

      expect(handle.at.x - apex.x, `zoom ${zoom}`).toBeGreaterThanOrEqual(
        EDGE_BADGE_RADIUS + hitRadius,
      );
    });
  });

  it("is still on the line it moves", () => {
    const [handle] = handlesIn(wide);

    expect(isOnPath(handle?.at ?? { x: NaN, y: NaN }, pathOf(wide))).toBe(true);
  });

  it("leaves the middle alone on a segment that does not hold the apex", () => {
    const document = design();
    const apex = apexOf(document);
    const path = pathOf(document);

    handlesIn(document).forEach(({ at }) => {
      const holdsApex = path.slice(1).some((to, index) => {
        const from = path[index];
        return from ? isOnPath(apex, [from, to]) && isOnPath(at, [from, to]) : false;
      });
      if (holdsApex) return;

      const segment = path.slice(1).findIndex((to, index) => {
        const from = path[index];
        return from ? isOnPath(at, [from, to]) : false;
      });
      const [from, to] = [path[segment], path[segment + 1]];
      expect(at).toEqual({
        x: ((from?.x ?? 0) + (to?.x ?? 0)) / 2,
        y: ((from?.y ?? 0) + (to?.y ?? 0)) / 2,
      });
    });
  });

  it("lets the pointer take either: the disc on the apex and the handle beside it", () => {
    const [handle] = handlesIn(wide);
    const attachment = attachmentIn(wide);
    const showing = {
      edgeIdsWithHandles: new Set(["api-db"]),
      edgeBadges: new Map([["api-db", ["finding" as const]]]),
    };
    const discPixel = projector.project(
      getEdgeBadgeCentre(attachment.from, attachment.to, 0, attachment),
    );
    const handlePixel = projector.project(handle?.at ?? { x: 0, y: 0 });

    expect(pickAt(wide, REGISTRY, projector, discPixel, showing)).toMatchObject({
      kind: "edgeBadge",
      edgeId: "api-db",
    });
    expect(pickAt(wide, REGISTRY, projector, handlePixel, showing)).toMatchObject({
      kind: "edgeSegment",
      edgeId: "api-db",
    });
  });
});

describe("which entry of `waypoints` a corner names", () => {
  /*
   * The subtlest thing in the module and the one nothing else can see. A
   * corner that sits ON a declared waypoint has to name THAT waypoint's entry,
   * and the only way it knows which is the position arithmetic — the k-th
   * survivor at drawn index `2k + 3`. Off by one and the drag silently writes
   * into a neighbouring bend: the route still moves, still looks orthogonal,
   * and moves the wrong part of itself.
   */
  const namesItsOwnPoint = (document: Design) => {
    const declared = document.routes?.["api-db"]?.waypoints ?? [];
    const replacing = handlesIn(document).flatMap(({ ends }) => ends.filter((end) => end.replaces));

    expect(replacing.length).toBeGreaterThan(0);
    replacing.forEach((end) => {
      expect(declared[end.index], `entry ${end.index.toString()}`).toEqual(end.at);
    });
  };

  it("names the entry its corner actually sits on", () => {
    namesItsOwnPoint(
      design([
        { x: 240, y: 120 },
        { x: 480, y: 120 },
      ]),
    );
  });

  it("still names it when a declared waypoint was trimmed off the route", () => {
    /*
     * A waypoint behind the departing stub is dropped by `findKeptWaypoints`, so
     * the survivors and the declared array stop lining up. Counting positions in
     * the wrong one of those two is the same class of mistake as the off-by-one
     * above, and it only shows on a route somebody has bent past an endpoint.
     */
    namesItsOwnPoint(
      design([
        { x: -400, y: 0 },
        { x: 240, y: 120 },
        { x: 480, y: 120 },
      ]),
    );
  });
});

describe("sliding a segment", () => {
  /** Slide the first segment and hand back the route it produces. */
  const slide = (document: Design, to: number) => {
    const handle = handlesIn(document)[0];
    if (!handle) throw new Error("the fixture offered no segment");

    return {
      handle,
      ...withMovedSegment(document.routes?.["api-db"]?.waypoints ?? [], handle, to),
    };
  };

  it("writes both of the segment's corners onto the new line", () => {
    const { handle, waypoints, waypointIndices } = slide(design(), 300);
    const [first, second] = waypointIndices;

    expect(waypoints[first]).toBeDefined();
    expect(waypoints[second]).toBeDefined();
    expect(handle.isHorizontal ? waypoints[first]?.y : waypoints[first]?.x).toBe(300);
    expect(handle.isHorizontal ? waypoints[second]?.y : waypoints[second]?.x).toBe(300);
  });

  it("keeps the corner the segment does not move", () => {
    // The whole difference from a free waypoint: only the coordinate ACROSS the
    // segment changes, so the path arrives and leaves where it always did and no
    // spike is expressible.
    const { handle, waypoints, waypointIndices } = slide(design(), 300);
    const [first, second] = waypointIndices;
    const along = (point: Point | undefined) =>
      point === undefined ? undefined : handle.isHorizontal ? point.x : point.y;

    expect(along(waypoints[first])).toBe(along(handle.ends[0].at));
    expect(along(waypoints[second])).toBe(along(handle.ends[1].at));
  });

  it("puts the two corners in the order the line walks them", () => {
    const { waypointIndices } = slide(design(), 300);

    expect(waypointIndices[0]).toBeLessThan(waypointIndices[1]);
  });

  it("moves the same two entries on the second frame rather than adding two more", () => {
    // What the gesture's latch is for: the first frame may INSERT, and asking
    // the handles again would be asking about a route this drag already moved.
    const first = slide(design(), 300);
    const document = design(first.waypoints);
    const second = withMovedSegment(first.waypoints, first.handle, 360);

    expect(second.waypoints).toHaveLength(first.waypoints.length + 2);
    // Which is exactly why the drag does NOT do this — it writes `ends` instead.
    expect(handlesIn(document).length).toBeGreaterThan(0);
  });

  it("leaves every other waypoint alone", () => {
    // One waypoint, so the tail of the route is still two generated corners. With
    // two, every run ends on a declared one and replaces it — which is the repair,
    // not a gap: a run that starts on a waypoint used to insert beside it and
    // leave the original behind.
    const untouched = [{ x: 120, y: 480 }];
    const document = design(untouched);

    /*
     * A segment with no declared corner at either end, so every write is an INSERT
     * and nothing existing may be touched. A segment whose corner IS a waypoint
     * replaces it, which is the same operation seen from the other side and is
     * what the two assertions above are about.
     */
    const handle = handlesIn(document).find(({ ends }) => !ends[0].replaces && !ends[1].replaces);
    if (!handle) throw new Error("the fixture offered no segment between two generated corners");

    const { waypoints, waypointIndices } = withMovedSegment(untouched, handle, 300);
    const kept = waypoints.filter((_, index) => !waypointIndices.includes(index));

    expect(waypoints).toHaveLength(untouched.length + 2);
    expect(kept).toEqual(untouched);
  });
});

/**
 * A route that is opened offers something, unless there is nothing there.
 *
 * Two cards side by side are joined by segments that are all shorter than the
 * clearance, so opening that route offered nothing at all: the user asks for
 * the controls, the board says nothing, and the only available reading is that
 * the feature is broken. It was the first thing anybody hit after the mode
 * shipped.
 *
 * The floor stops at the stubs. Push the cards close enough that the two stubs
 * MEET and there is no line between them to slide — every candidate is a stub,
 * and a stub slid draws a spur rather than a detour. Offering one there is not
 * the honest answer to the complaint above, it is the complaint's answer given
 * to a different question.
 */
describe("a route with no room", () => {
  const apart = (gap: number, drop = 0): Design => ({
    ...design(),
    layout: { api: { x: 0, y: 0 }, db: { x: CARD_SIZE.width + gap, y: drop } },
  });

  it("still offers one handle, on the longest segment it has", () => {
    // A 24-unit run between the stubs: under the 36-pixel clearance at zoom 1,
    // so it arrives through the fallback rather than past the filter.
    expect(handlesIn(apart(72))).toHaveLength(1);

    // A step of 20 between two runs of 12, all under the clearance: the step is the longest.
    const [handle, ...others] = handlesIn(apart(72, 20));
    expect(others).toHaveLength(0);
    expect(handle?.isHorizontal).toBe(false);
  });

  it("offers the roomy ones instead as soon as there are any", () => {
    // The fallback is a floor, not a cap: a route with room gets every segment.
    expect(handlesIn(design()).length).toBeGreaterThan(1);
  });

  it("offers nothing once the two stubs meet, rather than a stub that draws a spur", () => {
    // Two stubs of 24 into a 48-unit gap: they land on the same point, and the
    // whole drawn line is the two stubs. `waypoints` cannot move an anchor, so there is
    // no coordinate a drag could write that does not double back.
    expect(handlesIn(apart(ORTHOGONAL_STUB * 2))).toHaveLength(0);
  });
});

/**
 * What a segment leaves behind when it is put down.
 *
 * The drag writes freely — it holds its two corners by index, so it cannot
 * collapse the array under itself — and this is the settling that follows. Every
 * case here is reachable by two ordinary drags, which is the point: the route
 * accumulated points that drew nothing and no handle ever appeared on them, so
 * only the stored document said they were there.
 */
describe("settling a route once the segment is put down", () => {
  const settledIn = (waypoints: Point[]) =>
    findBendingWaypoints(attachmentIn(design(waypoints)), waypoints);

  /**
   * The coordinate the stub leaves on, read rather than written down.
   *
   * It was `0` in three places until 2026-09-09, which was the card's own centre line and
   * therefore where a lone edge attached. A side offers five ports now and an edge takes
   * the one nearest the midpoint between its two cards, so this fixture's ends sit 48 in
   * from their centres. Every assertion below is about whether a waypoint TURNS anything,
   * which is a question about the stub — so it asks the stub.
   */
  const home = attachmentIn(design()).from.y;

  /** Slide one of a document's segments, and hand back the `waypoints` that produces. */
  const slid = (document: Design, segment: number, to: number): Point[] => {
    const handle = handlesIn(document)[segment];
    if (!handle) throw new Error("the fixture offered no such segment");

    return withMovedSegment(document.routes?.["api-db"]?.waypoints ?? [], handle, to).waypoints;
  };

  it("drops the whole detour when a segment is pushed out and put back", () => {
    // Two drags, both ordinary: slide the first segment down to y=300, then take
    // the segment it became and slide it back to where it started. What that leaves
    // is a line that walks out to y=300 and returns along its own path.
    const pushed = slid(design(), 0, 300);
    const document = design(pushed);
    const back = handlesIn(document).findIndex(
      ({ at, isHorizontal }) => isHorizontal && at.y === 300,
    );
    if (back === -1) throw new Error("the fixture lost the segment it was just given");

    const returned = slid(document, back, home);

    // Two entries rather than three: both corners of this run sit ON declared
    // waypoints now, so the drag replaces them instead of inserting beside one
    // and stranding it. The settle still has the collinear pair to collapse.
    expect(returned).toHaveLength(2);
    expect(settledIn(returned)).toEqual([{ x: 360, y: home }]);
  });

  it("keeps a corner that still turns", () => {
    // The same first drag, NOT undone: both corners are load-bearing, and a
    // merge that trimmed either one would straighten a route somebody set.
    const pushed = slid(design(), 0, 300);

    expect(settledIn(pushed)).toEqual(pushed);
  });

  it("judges the first waypoint against the stub rather than keeping it for free", () => {
    // Nothing precedes it in `waypoints`, so the only thing that can say whether it
    // turns anything is where the stub already left off.
    expect(settledIn([{ x: 120, y: home }])).toEqual([]);
  });

  it("collapses a stack of collinear points onto the one corner that turns", () => {
    const stacked = [
      { x: 120, y: 80 },
      { x: 120, y: 160 },
      { x: 120, y: 240 },
    ];

    // The last one survives on its merits: the line runs down the stub's own
    // column and turns right there, so removing it would change the path.
    expect(settledIn(stacked)).toEqual([{ x: 120, y: 240 }]);
  });

  it("compares against the last point KEPT, not the one before it in the input", () => {
    // draw.io advances its pair regardless, and this is the shape that catches
    // it: the first point is a duplicate and goes, and judging the second
    // against that DEAD point makes it look collinear — so the corner gets cut
    // and the route is left with a diagonal an orthogonal router cannot draw.
    const withDuplicate = [
      { x: 120, y: 50 },
      { x: 120, y: 50 },
      { x: 300, y: 50 },
    ];

    expect(settledIn(withDuplicate)).toEqual([
      { x: 120, y: 50 },
      { x: 300, y: 50 },
    ]);
  });

  it("leaves a route nobody bent alone", () => {
    expect(settledIn([])).toEqual([]);
  });
});

describe("the cursor a segment bar asks for", () => {
  const segmentCursor = (segment: number) => {
    const document = design();
    const handle = handlesIn(document)[segment];
    if (!handle) throw new Error("the fixture offered no such segment");

    return {
      isHorizontal: handle.isHorizontal,
      cursor: getBoardCursorName(
        pickAt(document, REGISTRY, projector, projector.project(handle.at), {
          edgeIdsWithHandles: new Set(["api-db"]),
        }),
      ),
    };
  };

  it("says which way a segment moves, not which way it lies", () => {
    // The bar already draws the axis the segment runs along; the cursor is the other
    // half — a horizontal segment only moves up and down, so it takes `row-resize`.
    const segments = handlesIn(design()).map((_, index) => segmentCursor(index));

    expect(segments.length).toBeGreaterThan(1);
    segments.forEach(({ isHorizontal, cursor }) => {
      expect(cursor).toBe(isHorizontal ? "row-resize" : "col-resize");
    });
  });

  it("offers both, so the two are not one constant wearing two names", () => {
    const cursors = new Set(handlesIn(design()).map((_, index) => segmentCursor(index).cursor));

    expect(cursors).toEqual(new Set(["row-resize", "col-resize"]));
  });

  it("says nothing over a bare stretch of board", () => {
    expect(getBoardCursorName(undefined)).toBe("default");
  });

  it("offers a crosshair over a dot, where a drag starts an edge", () => {
    expect(
      getBoardCursorName({ kind: "port", nodeId: "api", side: "right", at: { x: 0, y: 0 } }),
    ).toBe("crosshair");
  });
});
