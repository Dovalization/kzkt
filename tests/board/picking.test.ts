import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { toDetailTier } from "@/board/detail-tier";
import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { getSegmentHandles } from "@/board/edge-bends";
import { getEdgeApexPoint, getEdgeBadgeCentre } from "@/board/edge-geometry";
import { buildCandidatePorts, isWithinRevealDistance } from "@/board/edge-slots";
import { resolvePositions } from "@/board/layout";
import { getFooterDrop } from "@/board/node-frame";
import { buildStepperLayout, CARD_SIZE, getCardBounds } from "@/board/node-geometry";
import {
  buildBoardShowing,
  findNearestCandidatePort,
  findNodesInScreenRect,
  getHitNodeId,
  pickAt,
  toScreenRect,
} from "@/board/picking";
import { DOT_RADIUS } from "@/board/port-geometry";
import { buildProjector, type Camera, DEFAULT_CAMERA, type Projector } from "@/board/projection";

import type { Design } from "kzkt/design/design";
import type { NodeState } from "kzkt/simulation/output";

const SCREEN = { width: 1200, height: 800 };

/** A node past its capacity, which carries a badge and so opens its footer. */
const saturatedState: NodeState = {
  offeredRps: 4000,
  throughputRps: 2000,
  utilisation: 2,
  backlog: 0,
  latencyP99Ms: 80,
  latencyP50Ms: 20,
  errorRate: 0.5,
  replicas: 2,
  costUnits: 0,
  loadStatus: "saturated",
  status: "saturated",
  latencyP99BreakdownMs: { serviceMs: 60, queueingMs: 0, callWaitMs: 20 },
};
const REGISTRY = buildComponentRegistry();

/** The node under a point, ignoring edge hits — what these assertions are about. */
const pickNodeAt = (design: Design, projector: Projector, point: { x: number; y: number }) =>
  getHitNodeId(pickAt(design, REGISTRY, projector, point));

const node = (id: string) => ({ id, componentId: "app-server", replicas: 1 });

const board = (): Design => ({
  title: "Board",
  nodes: [node("left"), node("middle"), node("right")],
  edges: [],
  layout: {
    left: { x: -320, y: 0 },
    middle: { x: 0, y: 0 },
    right: { x: 320, y: 0 },
  },
});

/**
 * Cameras that between them exercise everything the projector still does.
 *
 * Four of the seven were pitch and yaw cases — edge-on, overhead, turned, and
 * turned-and-edge-on — and they went with the camera that could do those. Zoom
 * and focus are the two axes left, which is the whole of what a square-on
 * camera varies.
 */
const CAMERAS: { name: string; camera: Camera }[] = [
  { name: "default", camera: DEFAULT_CAMERA },
  { name: "zoomed in", camera: { ...DEFAULT_CAMERA, zoom: 3.5 } },
  { name: "zoomed out", camera: { ...DEFAULT_CAMERA, zoom: 0.3 } },
  { name: "off-centre focus", camera: { ...DEFAULT_CAMERA, focusX: -820, focusY: 640 } },
];

/** One edge's resolved attachment, the way every reader of an edge gets one. */
const attachmentIn = (design: Design, edgeId: string) => {
  const positions = resolvePositions(design);
  const attachment = resolveEdgeAttachments(design, (nodeId) => {
    const position = positions.get(nodeId);
    return position ? { position, component: REGISTRY.get("app-server") } : undefined;
  }).get(edgeId);
  if (!attachment) throw new Error("the fixture lost an edge");

  return attachment;
};

describe("pickNodeAt", () => {
  it("finds each node under its own projected centre, from every camera", () => {
    // The round trip that matters: project a node's world centre to a pixel,
    // then ask what is under that pixel. Anything that quietly mixes screen and
    // world space passes at the default camera and fails at a shallow one.
    const design = board();
    const positions = resolvePositions(design);

    CAMERAS.forEach(({ name, camera }) => {
      const projector = buildProjector(camera, SCREEN);

      design.nodes.forEach((each) => {
        const position = positions.get(each.id);
        if (!position) throw new Error(`no position for ${each.id}`);

        const screenPoint = projector.project(position);
        expect(pickNodeAt(design, projector, screenPoint), `${each.id} from ${name}`).toBe(each.id);
      });
    });
  });

  it("finds nothing in the gap between two nodes, from every camera", () => {
    // Runs across cameras rather than one, because that is what separates a
    // world-space hit test from a screen-space one with a pixel radius. At the
    // default camera both answer correctly; zoom out or flatten the pitch and
    // the pixel version starts claiming the gap, since the same radius now
    // covers far more board.
    const design = board();
    // Halfway between `left` and `middle`, which are 320 apart with 168-wide
    // footprints — so the gap is real rather than assumed.
    const gapPosition = { x: -160, y: 0 };

    CAMERAS.forEach(({ name, camera }) => {
      const projector = buildProjector(camera, SCREEN);

      expect(pickNodeAt(design, projector, projector.project(gapPosition)), name).toBeUndefined();
    });
  });

  it("keeps its hit area tied to the footprint, not to a pixel radius", () => {
    // A point just outside the footprint's world edge, checked while zoomed out
    // far enough that the whole node covers a handful of pixels.
    //
    // Derived from `CARD_SIZE` rather than written as a number, and probed
    // SIDEWAYS. Both vertical directions are extended on purpose — the label above
    // and the status badge below both belong to the node — so a point just past
    // `maxY` or `minY` is legitimately a hit and says nothing about the footprint.
    // Written vertically, this test broke twice for reasons that were not bugs.
    const design = board();
    const camera = { ...DEFAULT_CAMERA, zoom: 0.3 };
    const projector = buildProjector(camera, SCREEN);
    const halfWidth = CARD_SIZE.width / 2;

    // Past the PORTS, whose hit areas reach `DOT_RADIUS * 1.8` beyond the edge on
    // purpose — a port is a small target and deliberately easier to hit than it
    // looks. 12 units out was landing on one.
    const justOutside = projector.project({ x: halfWidth + DOT_RADIUS * 2, y: 0 });
    const justInside = projector.project({ x: halfWidth - 4, y: 0 });

    expect(pickNodeAt(design, projector, justOutside)).toBeUndefined();
    expect(pickNodeAt(design, projector, justInside)).toBe("middle");
  });

  it("finds nothing on empty board, however far off screen", () => {
    // Was "finds nothing above the horizon". There is no horizon; what remains
    // worth asserting is that a point far outside the content still resolves to
    // a real ground position and picks nothing, rather than throwing.
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);

    expect(pickNodeAt(board(), projector, { x: 600, y: -4000 })).toBeUndefined();
  });

  it("resolves an overlap to the node drawn on top", () => {
    // `renderNodes` paints in document order, so the LAST node lands on top and
    // the pointer must agree. This caught the change to a uniform depth
    // silently flipping picking to the first node.
    const design: Design = {
      ...board(),
      nodes: [node("far"), node("near")],
      layout: { far: { x: 0, y: 300 }, near: { x: 0, y: 280 } },
    };
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    const overlap = projector.project({ x: 0, y: 290 });

    expect(pickNodeAt(design, projector, overlap)).toBe("near");
  });

  it("resolves an overlap to the higher LAYER, not to the later node", () => {
    // Painting and picking both walk `buildPlacedNodes`, which is where a layer
    // becomes an order — so one cannot be restacked without the other. Two
    // implementations of that would let Bring to Front put a node on top and
    // leave the pointer hitting whatever used to be there.
    const design: Design = {
      ...board(),
      nodes: [node("far"), node("near")],
      layout: { far: { x: 0, y: 300, layer: 1 }, near: { x: 0, y: 280 } },
    };
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    const overlap = projector.project({ x: 0, y: 290 });

    expect(pickNodeAt(design, projector, overlap)).toBe("far");
  });

  it("still places a node with no layout entry", () => {
    // `design.layout` is sparse, so an unpositioned node has to be pickable
    // wherever the renderer puts it — the two share `resolvePositions` exactly
    // so they cannot disagree.
    const design: Design = { ...board(), layout: { left: { x: -320, y: 0 } } };
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    const position = resolvePositions(design).get("middle");
    if (!position) throw new Error("every node should resolve to a position");

    expect(pickNodeAt(design, projector, projector.project(position))).toBe("middle");
  });
});

describe("findNodesInScreenRect", () => {
  const rectAround = (camera: Camera, ids: string[], padding: number) => {
    const design = board();
    const projector = buildProjector(camera, SCREEN);
    const positions = resolvePositions(design);
    const points = ids.map((id) => {
      const position = positions.get(id);
      if (!position) throw new Error(`no position for ${id}`);
      return projector.project(position);
    });

    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);

    return {
      projector,
      rect: {
        minX: Math.min(...xs) - padding,
        maxX: Math.max(...xs) + padding,
        minY: Math.min(...ys) - padding,
        maxY: Math.max(...ys) + padding,
      },
    };
  };

  it("selects what the rectangle covers, from every camera", () => {
    CAMERAS.forEach(({ name, camera }) => {
      const { projector, rect } = rectAround(camera, ["left", "middle"], 4);

      expect(findNodesInScreenRect(board(), projector, rect).sort(), name).toEqual([
        "left",
        "middle",
      ]);
    });
  });

  it("selects everything under a rectangle spanning the screen", () => {
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    const whole = { minX: 0, maxX: SCREEN.width, minY: 0, maxY: SCREEN.height };

    expect(findNodesInScreenRect(board(), projector, whole).sort()).toEqual([
      "left",
      "middle",
      "right",
    ]);
  });

  it("selects nothing from an empty patch of board", () => {
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    const empty = toScreenRect({ x: 10, y: 700 }, { x: 60, y: 760 });

    expect(findNodesInScreenRect(board(), projector, empty)).toEqual([]);
  });

  it("keeps working when dragged above the horizon instead of selecting nothing", () => {
    // A marquee flung to the top of the screen reaches where no ground point
    // exists. Clamping just below the vanishing line keeps the gesture meaning
    // "everything from here back", which is what the drag asked for.
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    const overTheTop = { minX: 0, maxX: SCREEN.width, minY: -400, maxY: SCREEN.height };

    expect(findNodesInScreenRect(board(), projector, overTheTop).length).toBeGreaterThan(0);
  });
});

describe("toScreenRect", () => {
  it("normalises a drag made in any direction", () => {
    expect(toScreenRect({ x: 90, y: 80 }, { x: 10, y: 20 })).toEqual({
      minX: 10,
      maxX: 90,
      minY: 20,
      maxY: 80,
    });
  });
});

/**
 * The finding disc at the middle of an edge.
 *
 * Two properties, and the second is the one worth a test: the disc must WIN the
 * pointer from the line it sits on, and it must exist only where one is drawn.
 * Getting the first wrong makes the mark unhoverable — the line's tolerance is
 * more than twice the disc's radius, so it would swallow every pointer that got
 * close. Getting the second wrong puts an invisible hit target at the middle of
 * every edge on the board.
 */
describe("the finding disc on an edge", () => {
  /*
   * Two nodes, not the usual three. `board()` puts `middle` at the origin,
   * which is exactly where a left-to-right edge's apex lands — and a node wins
   * the pointer over anything on an edge, correctly. The disc would have been
   * unreachable for a reason that has nothing to do with what is under test.
   */
  const flagged = (): Design => ({
    ...board(),
    nodes: [node("left"), node("right")],
    edges: [
      {
        id: "left-right",
        from: { nodeId: "left" },
        to: { nodeId: "right" },
        mode: "sync",
        fanout: 1,
      },
    ],
  });

  /**
   * The disc's own centre, projected — the pixel a pointer would be on.
   *
   * Through `resolveEdgeAttachments`, which is what `pickAt` walks. It used to build
   * the two points with `edgeAnchorPoint`, the left/right placement the board
   * stopped drawing at Phase 45 — so the test was aiming at a line the code
   * under test does not use, and passing because both ends were wrong together.
   */
  const discPixel = (design: Design, projector: Projector) => {
    const attachment = attachmentIn(design, design.edges[0]?.id ?? "");

    return projector.project(getEdgeApexPoint(attachment.from, attachment.to, attachment));
  };

  it("takes the pointer from the line it sits on, at every camera", () => {
    const design = flagged();

    CAMERAS.forEach(({ name, camera }) => {
      const projector = buildProjector(camera, SCREEN);
      const hit = pickAt(design, REGISTRY, projector, discPixel(design, projector), {
        edgeBadges: new Map([["left-right", ["finding"] as const]]),
      });

      expect(hit, name).toEqual({ kind: "edgeBadge", edgeId: "left-right", badge: "finding" });
    });
  });

  it("is not there when the edge carries no finding", () => {
    const design = flagged();
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);

    // Same pixel, no flag: the line underneath answers instead. Nothing is
    // drawn there, so nothing may be hit there.
    expect(pickAt(design, REGISTRY, projector, discPixel(design, projector))).toEqual({
      kind: "edge",
      edgeId: "left-right",
    });
  });

  it("names an edge rather than a node", () => {
    // `getHitNodeId` used to be `kind !== "edge"`, which silently reported an edge
    // id as a node's the moment a second edge-shaped hit existed.
    expect(
      getHitNodeId({ kind: "edgeBadge", edgeId: "left-right", badge: "finding" }),
    ).toBeUndefined();
    expect(getHitNodeId({ kind: "edge", edgeId: "left-right" })).toBeUndefined();
    expect(getHitNodeId({ kind: "node", nodeId: "left" })).toBe("left");
  });
});

describe("the hit width of an edge", () => {
  const joined = (): Design => ({
    ...board(),
    nodes: [node("left"), node("right")],
    edges: [
      {
        id: "left-right",
        from: { nodeId: "left" },
        to: { nodeId: "right" },
        mode: "sync",
        fanout: 1,
      },
    ],
  });

  const pixelBesideApex = (projector: Projector, design: Design, pixelsAway: number) => {
    const attachment = attachmentIn(design, "left-right");
    const apex = projector.project(getEdgeApexPoint(attachment.from, attachment.to, attachment));

    return { x: apex.x, y: apex.y + pixelsAway };
  };

  it.each([0.5, 2])("is 24 screen pixels from the line at zoom %s", (zoom) => {
    const design = joined();
    const projector = buildProjector({ ...DEFAULT_CAMERA, zoom }, SCREEN);

    expect(pickAt(design, REGISTRY, projector, pixelBesideApex(projector, design, 20))).toEqual({
      kind: "edge",
      edgeId: "left-right",
    });
    expect(
      pickAt(design, REGISTRY, projector, pixelBesideApex(projector, design, 30)),
    ).toBeUndefined();
  });
});

/**
 * The MODE disc, which sits a quarter along rather than at the apex.
 *
 * Its gate is different from the finding disc's and that is the point: whether a
 * rule fired is not knowable from the design, so `flaggedEdges` has to say — but
 * `edge.mode` is right there, so the pointer reads the same field the renderer
 * drew from and needs telling nothing.
 */
describe("the mode disc on an edge", () => {
  const twoNodes = (mode: "sync" | "async"): Design => ({
    ...board(),
    nodes: [node("left"), node("right")],
    edges: [
      { id: "left-right", from: { nodeId: "left" }, to: { nodeId: "right" }, mode, fanout: 1 },
    ],
  });

  const markPixel = (design: Design, projector: Projector, slot: number) => {
    const attachment = attachmentIn(design, "left-right");

    return projector.project(getEdgeBadgeCentre(attachment.from, attachment.to, slot, attachment));
  };

  it("is there on an async edge, with nothing else told to the pointer", () => {
    const design = twoNodes("async");
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);

    const showing = { edgeBadges: new Map([["left-right", ["async"] as const]]) };

    expect(pickAt(design, REGISTRY, projector, markPixel(design, projector, 0), showing)).toEqual({
      kind: "edgeBadge",
      edgeId: "left-right",
      badge: "async",
    });
  });

  it("is absent on a sync edge, where the line answers instead", () => {
    const design = twoNodes("sync");
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);

    expect(pickAt(design, REGISTRY, projector, markPixel(design, projector, 0))).toEqual({
      kind: "edge",
      edgeId: "left-right",
    });
  });

  it("does not collide with the finding disc", () => {
    // Both marks at once, each answering at its own point. If these ever
    // resolved to one another the two tooltips would swap.
    const design = twoNodes("async");
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    // Packed: finding takes slot 0, async appends at slot 1.
    const showing = { edgeBadges: new Map([["left-right", ["finding", "async"] as const]]) };

    expect(
      pickAt(design, REGISTRY, projector, markPixel(design, projector, 0), showing),
    ).toMatchObject({ badge: "finding" });
    expect(
      pickAt(design, REGISTRY, projector, markPixel(design, projector, 1), showing),
    ).toMatchObject({ badge: "async" });
  });
});

describe("group hit-testing", () => {
  const grouped = (): Design => ({
    ...board(),
    groups: [{ id: "zone", label: "Zone", tags: [], childIds: ["left", "middle"] }],
  });

  it("is the group, well inside its region but away from any node", () => {
    const design = grouped();
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    // Between `left` (-320,0) and `middle` (0,0), clear of both footprints
    // (each 192 wide) — inside the group's padded bounds, on neither node.
    const between = { x: -160, y: -100 };

    expect(pickAt(design, REGISTRY, projector, projector.project(between))).toEqual({
      kind: "group",
      groupId: "zone",
    });
  });

  it("prefers a node over the group behind it, same as it prefers a node over an edge", () => {
    const design = grouped();
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    const positions = resolvePositions(design);
    const middle = positions.get("middle");
    if (!middle) throw new Error("the fixture lost `middle`");

    expect(pickNodeAt(design, projector, projector.project(middle))).toBe("middle");
  });

  it("is nothing outside every group's region", () => {
    const design = grouped();
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    // `right` (320,0) is not in `zone`'s children, and sits well clear of
    // `left`/`middle`'s padded bounds.
    const farAway = { x: 900, y: 900 };

    expect(pickAt(design, REGISTRY, projector, projector.project(farAway))).toBeUndefined();
  });

  it("has no node id, unlike every other hit kind", () => {
    const design = grouped();
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);

    expect(pickNodeAt(design, projector, projector.project({ x: -160, y: -100 }))).toBeUndefined();
  });
});

describe("an autoscaled node's count is a reading", () => {
  /**
   * The card offers a stepper on exactly one row, and on an autoscaled node the
   * number that row shows is the fleet the solver RAN — where the stepper would
   * move `replicas`, the floor, which is not on the card at all. Two numbers,
   * one control, one of them invisible.
   *
   * So the plate goes and the count stays. `graph-layer.ts` gates the drawing
   * on the same condition; ungated here, a tap on a touch screen would step a
   * number with no control in sight, which is the failure the addressed gate
   * was already written to stop.
   */
  const withPolicy = (design: Design): Design => ({
    ...design,
    nodes: design.nodes.map((node) =>
      node.id === "middle" ? { ...node, autoscale: { maxReplicas: 20 } } : node,
    ),
  });

  const stepperHit = (design: Design) => {
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    const position = resolvePositions(design).get("middle");
    if (!position) throw new Error("middle should be placed");
    const { plus } = buildStepperLayout(position);

    return pickAt(
      design,
      REGISTRY,
      projector,
      projector.project({ x: (plus.minX + plus.maxX) / 2, y: (plus.minY + plus.maxY) / 2 }),
      { addressed: new Set(["middle"]), stepperNodeIds: new Set(["middle"]) },
    );
  };

  it("steps a fixed fleet", () => {
    expect(stepperHit(board())).toEqual({ kind: "replicas", nodeId: "middle", delta: 1 });
  });

  it("selects an autoscaled one rather than stepping it", () => {
    expect(stepperHit(withPolicy(board()))).toEqual({ kind: "node", nodeId: "middle" });
  });
});

describe("a client has no replicas to step", () => {
  /**
   * A client is a crowd of callers. The card offered "−" and "+" on it, and a press on the plate
   * stepped a count that means nothing. `graph-layer.ts` asks the same predicate before it draws.
   */
  const asClient = (design: Design): Design => ({
    ...design,
    nodes: design.nodes.map((candidate) =>
      candidate.id === "middle" ? { ...candidate, componentId: "client" } : candidate,
    ),
  });

  it("selects the card instead of stepping it", () => {
    const design = asClient(board());
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    const position = resolvePositions(design).get("middle");
    if (!position) throw new Error("middle should be placed");
    const { plus } = buildStepperLayout(position);

    const hit = pickAt(
      design,
      REGISTRY,
      projector,
      projector.project({ x: (plus.minX + plus.maxX) / 2, y: (plus.minY + plus.maxY) / 2 }),
      { addressed: new Set(["middle"]), stepperNodeIds: new Set(["middle"]) },
    );

    expect(hit).toEqual({ kind: "node", nodeId: "middle" });
  });
});

/**
 * The two grab handles an edge in placement draws.
 *
 * Both bugs these pin were the same mistake in opposite directions — the
 * pointer and the eye disagreeing about a mark — and neither is visible from
 * the code that draws it. The handle is drawn at a fixed SCREEN radius, so a
 * world-unit tolerance made the drawn disc bigger than its target at any zoom
 * below 1; and `buildBoardShowing` returns almost nothing at `shape`, so a handle
 * that goes on drawing there had to be exempted by name.
 */
describe("picking up an edge's end", () => {
  /** `END_HANDLE_HIT_RADIUS_PX`, which `picking.ts` keeps private. In screen pixels. */
  const END_HANDLE_TEST_REACH = 9;

  const wired = (): Design => ({
    ...board(),
    edges: [
      {
        id: "left-right",
        from: { nodeId: "left" },
        to: { nodeId: "right" },
        mode: "sync",
        fanout: 1,
      },
    ],
  });

  const endPixel = (design: Design, projector: Projector, end: "from" | "to") =>
    projector.project(attachmentIn(design, "left-right")[end]);

  const placing = { edgeIdsWithHandles: new Set(["left-right"]) };

  it("takes each end from its own drawn point, at every camera", () => {
    CAMERAS.forEach(({ name, camera }) => {
      const design = wired();
      const projector = buildProjector(camera, SCREEN);

      (["from", "to"] as const).forEach((end) => {
        expect(
          pickAt(design, REGISTRY, projector, endPixel(design, projector, end), placing),
          `${name} · ${end}`,
        ).toEqual({ kind: "edgeEnd", edgeId: "left-right", end });
      });
    });
  });

  it("offers nothing on an edge that is drawing no handles", () => {
    const design = wired();
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    const hit = pickAt(design, REGISTRY, projector, endPixel(design, projector, "to"), {});

    expect(hit).not.toMatchObject({ kind: "edgeEnd" });
  });

  it("keeps a constant screen hit radius as the board zooms out", () => {
    // The bug this replaced: a world tolerance is divided by the scale on the
    // way to screen pixels, so at 0.3 zoom a 10-unit hit radius was three pixels
    // under a disc drawn at six. A point a fixed number of PIXELS off the mark
    // has to hit from every camera or it is the same bug again.
    const nudged = { x: END_HANDLE_TEST_REACH, y: 0 };

    CAMERAS.forEach(({ name, camera }) => {
      const design = wired();
      const projector = buildProjector(camera, SCREEN);
      const at = endPixel(design, projector, "to");
      const hit = pickAt(
        design,
        REGISTRY,
        projector,
        { x: at.x + nudged.x, y: at.y + nudged.y },
        placing,
      );

      expect(hit, name).toMatchObject({ kind: "edgeEnd", end: "to" });
    });
  });

  it("wins over the card the handle sits on", () => {
    // A handle is drawn on its node's own boundary, so the two overlap by
    // design. The node winning would make every handle on a card unreachable.
    const design = wired();
    const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
    const hit = pickAt(design, REGISTRY, projector, endPixel(design, projector, "to"), placing);

    expect(getHitNodeId(hit)).toBeUndefined();
  });

  it("is still offered at a tier that draws no figures", () => {
    // `buildBoardShowing` returns almost nothing at `shape`, and a handle drawn there
    // and not offered is a mark plainly on screen that cannot be picked up.
    const showing = buildBoardShowing(
      { nodes: new Set(), edges: new Set(["left-right"]) },
      undefined,
      {},
      new Map(),
      new Set(),
      new Map(),
      "shape",
    );

    expect(showing.edgeIdsWithHandles).toEqual(new Set(["left-right"]));
  });

  it("reports a card's badge groups at a tier that draws no figures", () => {
    // The board draws them there as plain discs, and the pointer has to find each group.
    const showing = buildBoardShowing(
      { nodes: new Set(), edges: new Set() },
      undefined,
      { left: saturatedState },
      new Map(),
      new Set(),
      new Map(),
      "shape",
    );

    expect(showing.badgeGroupCounts?.get("left")?.length).toBeGreaterThan(0);
  });
});

/**
 * The anchor a drop landed on, which is the whole of the side-fixing gesture.
 *
 * Geometry with no port in it, deliberately: `pickInNode` pairs the same test
 * with an out port because starting a drag needs somewhere for traffic to
 * LEAVE, and a store has none — while its four anchors are still the four
 * places an edge can arrive. A drop that could not name a side on a database
 * would leave the commonest target on any board unaimable.
 */
describe("findNearestCandidatePort", () => {
  const anchorsOn = (design: Design, nodeId: string) => {
    const positions = resolvePositions(design);
    return buildCandidatePorts((id) => {
      const position = positions.get(id);
      return position ? { position, component: REGISTRY.get("app-server") } : undefined;
    }, nodeId);
  };

  it("names the side of the anchor the point is on", () => {
    const design = board();
    const anchors = anchorsOn(design, "middle");

    anchors.forEach(({ side, point }) => {
      expect(findNearestCandidatePort(anchors, point, DOT_RADIUS)?.side, side).toBe(side);
    });
  });

  it("names nothing for a point on the card but off every anchor", () => {
    // Which is what makes an abandoned drag write nothing: picking an end up and
    // putting it back down fixes a side only if it landed on one.
    const design = board();
    const at = resolvePositions(design).get("middle");
    if (!at) throw new Error("the fixture lost a node");

    expect(findNearestCandidatePort(anchorsOn(design, "middle"), at, DOT_RADIUS)).toBeUndefined();
  });

  it("offers a store's anchors, which have no out port behind them", () => {
    const store: Design = {
      ...board(),
      nodes: [{ id: "db", componentId: "sql-store", replicas: 1 }],
      layout: { db: { x: 0, y: 0 } },
    };
    const anchors = anchorsOn(store, "db");

    expect(anchors).toHaveLength(4);
    expect(
      findNearestCandidatePort(anchors, anchors[0]?.point ?? { x: 0, y: 0 }, DOT_RADIUS)?.side,
    ).toBe(anchors[0]?.side);
  });

  it("takes the NEAREST of two whose reaches overlap, not the first declared", () => {
    /*
     * Widen the hit radius until every anchor qualifies, then stand next to one.
     *
     * It used to answer with whichever came first in the list, which is document
     * order — so where two reaches overlap the winner was decided by which edge
     * happened to be declared earlier. A highlight on the chosen dot cannot be
     * drawn honestly on top of that, because there is no answer to "why that one".
     */
    const design = board();
    const anchors = anchorsOn(design, "middle");
    const last = anchors[anchors.length - 1];
    if (!last || anchors.length < 2) throw new Error("the fixture offered too few anchors");

    const everythingQualifies = 1000;

    expect(findNearestCandidatePort(anchors, last.point, everythingQualifies)?.side).toBe(
      last.side,
    );
    expect(findNearestCandidatePort(anchors, last.point, everythingQualifies)?.side).not.toBe(
      anchors[0]?.side,
    );
  });
});

/**
 * Whether a card offers its four sides to the pointer.
 *
 * `graph-layer` paints them on `isHoldingSomething || isAddressed`, and this had only
 * the second half — while a gesture CLEARS the hover, so mid-drag nothing was
 * addressed at all. Four dots on every card on the board and not one of them
 * hittable, which is the exact disagreement `BoardShowing` exists to prevent.
 */
describe("candidate anchors while an edge is in the air", () => {
  const wired = (): Design => board();
  const projectorAt = (zoom: number) => buildProjector({ ...DEFAULT_CAMERA, zoom }, SCREEN);

  const anchorPixel = (design: Design, projector: Projector, nodeId: string, side: string) => {
    const positions = resolvePositions(design);
    const anchors = buildCandidatePorts((id) => {
      const position = positions.get(id);
      return position ? { position, component: REGISTRY.get("app-server") } : undefined;
    }, nodeId);
    const anchor = anchors.find((each) => each.side === side);
    if (!anchor) throw new Error(`${side} should be a candidate`);
    return projector.project(anchor.point);
  };

  it("offers an unaddressed card's anchor mid-drag", () => {
    const design = wired();
    const projector = projectorAt(1);
    const at = anchorPixel(design, projector, "middle", "top");

    expect(
      pickAt(design, REGISTRY, projector, at, {
        isHoldingSomething: true,
        candidateNodeId: "middle",
      }),
    ).toMatchObject({
      kind: "port",
      nodeId: "middle",
      side: "top",
    });
  });

  it("offers nothing there when no edge is in the air", () => {
    const design = wired();
    const projector = projectorAt(1);
    const at = anchorPixel(design, projector, "middle", "top");

    expect(pickAt(design, REGISTRY, projector, at, {})).not.toMatchObject({ kind: "port" });
  });

  it("keeps the anchor reachable on a board framed small", () => {
    // The dot floors at two pixels as the board zooms out; a world-sized target
    // does not, so it shrank past the mark it was under. Same class as the end
    // handle's reach, same fix.
    const design = wired();
    const projector = projectorAt(0.3);
    const at = anchorPixel(design, projector, "middle", "top");

    expect(
      pickAt(
        design,
        REGISTRY,
        projector,
        { x: at.x + 8, y: at.y },
        {
          isHoldingSomething: true,
          candidateNodeId: "middle",
        },
      ),
    ).toMatchObject({ kind: "port", side: "top" });
  });
});

/**
 * A dot's target reaches past its card's rim, so a pointer from outside meets the dot first. There
 * the card counts as hovered: the dot shows, and a press starts an edge. Handles still win first.
 */
describe("a dot reached from outside its card", () => {
  const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
  const atRest = { addressed: new Set<string>() };

  const rightAnchor = (design: Design, nodeId: string) => {
    const positions = resolvePositions(design);
    const right = buildCandidatePorts((id) => {
      const position = positions.get(id);
      return position ? { position, component: REGISTRY.get("app-server") } : undefined;
    }, nodeId).find((each) => each.side === "right");
    if (!right) throw new Error("right should be a candidate");
    return right.point;
  };

  const outside = (design: Design, gap: number) => {
    const point = rightAnchor(design, "middle");
    return projector.project({ x: point.x + gap, y: point.y });
  };

  it("takes the dot of a card that nothing addresses", () => {
    const design = board();

    expect(pickAt(design, REGISTRY, projector, outside(design, 6), atRest)).toMatchObject({
      kind: "port",
      nodeId: "middle",
      side: "right",
    });
  });

  it("takes nothing beyond the dot's target", () => {
    const design = board();

    expect(pickAt(design, REGISTRY, projector, outside(design, 40), atRest)).toBeUndefined();
  });

  it("offers no dot while a line is in the air", () => {
    const design = board();
    const showing = { ...atRest, isHoldingSomething: true };

    expect(pickAt(design, REGISTRY, projector, outside(design, 6), showing)).not.toMatchObject({
      kind: "port",
    });
  });

  it("starts an edge 14 px outside the dot, past the hit radius a drop has", () => {
    const design = board();
    const point = rightAnchor(design, "middle");
    const at = projector.project(point);

    expect(pickAt(design, REGISTRY, projector, { x: at.x + 14, y: at.y }, atRest)).toMatchObject({
      kind: "port",
      nodeId: "middle",
    });
  });

  it.each([
    ["nothing addresses the card", atRest],
    ["the card is hovered", { ...atRest, addressed: new Set(["middle"]) }],
  ])("moves the card 14 px inside the dot, on its face, when %s", (_, showing) => {
    const design = board();
    const at = projector.project(rightAnchor(design, "middle"));

    expect(pickAt(design, REGISTRY, projector, { x: at.x - 14, y: at.y }, showing)).toEqual({
      kind: "node",
      nodeId: "middle",
    });
  });

  it("gives a neighbour's face the press, where a hovered card's dot reaches over it", () => {
    // Two cards at the closest that N4 allows, on a board framed at half size: 16 px is 32 world
    // units there, so the left dot of `right` reaches 20 units over the face of `middle`.
    const design: Design = {
      ...board(),
      nodes: [node("middle"), node("right")],
      layout: { middle: { x: 0, y: 0 }, right: { x: CARD_SIZE.width + 24, y: 0 } },
    };
    const half = buildProjector({ ...DEFAULT_CAMERA, zoom: 0.5 }, SCREEN);
    const onMiddle = half.project({ x: CARD_SIZE.width / 2 - 4, y: 0 });

    expect(
      pickAt(design, REGISTRY, half, onMiddle, { ...atRest, addressed: new Set(["right"]) }),
    ).toEqual({ kind: "node", nodeId: "middle" });
  });

  it("gives way to the end of a selected edge on the same dot", () => {
    const design: Design = {
      ...board(),
      edges: [
        {
          id: "middle-right",
          from: { nodeId: "middle" },
          to: { nodeId: "right" },
          mode: "sync",
          fanout: 1,
        },
      ],
    };
    const end = projector.project(attachmentIn(design, "middle-right").from);

    expect(
      pickAt(design, REGISTRY, projector, end, {
        ...atRest,
        edgeIdsWithHandles: new Set(["middle-right"]),
      }),
    ).toEqual({ kind: "edgeEnd", edgeId: "middle-right", end: "from" });
  });
});

/**
 * Which card offers its ports mid-drag.
 *
 * Every card wearing every port is the state this exists to stop: a board of
 * forty dots says nothing about where the edge is going, and the marks compete
 * with the line that does. What matters for correctness is that the renderer and
 * the hit test agree — a card drawn without ports must not quietly keep them as
 * targets — so the hit radius is one exported function and this fixes its edges.
 */
describe("offering ports near the pointer", () => {
  const projector = buildProjector(DEFAULT_CAMERA, SCREEN);
  const at = { x: 0, y: 0 };
  const box = getCardBounds(at);

  it("offers a card the pointer is on", () => {
    expect(isWithinRevealDistance(at, at, projector)).toBe(true);
  });

  it("offers one the pointer is just outside", () => {
    expect(isWithinRevealDistance(at, { x: box.maxX + 40, y: 0 }, projector)).toBe(true);
  });

  it("declines one the pointer is nowhere near", () => {
    expect(isWithinRevealDistance(at, { x: box.maxX + 400, y: 0 }, projector)).toBe(false);
    expect(isWithinRevealDistance(at, { x: 0, y: box.maxY + 400 }, projector)).toBe(false);
  });

  it("reaches further in world units as the board zooms out", () => {
    // The hit radius is a SCREEN distance, so the same pixel gap has to keep working
    // however small the cards are drawn — which is when a board has most of them
    // on screen at once and the noise mattered.
    const far = { x: box.maxX + 200, y: 0 };

    expect(isWithinRevealDistance(at, far, projector)).toBe(false);
    expect(
      isWithinRevealDistance(at, far, buildProjector({ ...DEFAULT_CAMERA, zoom: 0.2 }, SCREEN)),
    ).toBe(true);
  });

  it("still offers the anchor the pointer is actually on", () => {
    /*
     * The gate cannot change a HIT — `pickAt`'s pointer is the hit location, so
     * a card under it is near by definition, and what the hit radius saves there is
     * work rather than outcomes. It can very much break one, which is what this
     * guards: the drop still lands after the drawing stopped offering eleven
     * other cards.
     */
    const design = board();
    const positions = resolvePositions(design);
    const anchors = buildCandidatePorts((id) => {
      const position = positions.get(id);
      return position ? { position, component: REGISTRY.get("app-server") } : undefined;
    }, "right");
    const top = anchors.find((each) => each.side === "top");
    if (!top) throw new Error("top should be a candidate");

    expect(
      pickAt(design, REGISTRY, projector, projector.project(top.point), {
        isHoldingSomething: true,
        candidateNodeId: "right",
      }),
    ).toMatchObject({ kind: "port", nodeId: "right", side: "top" });
  });
});

/**
 * Segment handles come with selection, the way the two ends do.
 *
 * They waited behind a route-editing mode once, and the field that gated them is
 * gone — so what matters is what always mattered: the hit test reads the same
 * selection the renderer draws on, since a bar the eye cannot see must never be
 * a target.
 */
describe("segment handles on a selected edge", () => {
  const wired = (): Design => ({
    ...board(),
    edges: [
      {
        id: "left-right",
        from: { nodeId: "left" },
        to: { nodeId: "right" },
        mode: "sync",
        fanout: 1,
      },
    ],
  });

  const projector = buildProjector(DEFAULT_CAMERA, SCREEN);

  const firstSegmentPixel = (design: Design) => {
    const attachment = attachmentIn(design, "left-right");
    const handle = getSegmentHandles(attachment, [], projector)[0];
    if (!handle) throw new Error("the fixture offered no segment");
    return projector.project(handle.at);
  };

  it("offers a segment on a selected edge", () => {
    const design = wired();

    expect(
      pickAt(design, REGISTRY, projector, firstSegmentPixel(design), {
        edgeIdsWithHandles: new Set(["left-right"]),
      }),
    ).toMatchObject({ kind: "edgeSegment", edgeId: "left-right" });
  });

  it("offers nothing on an edge nobody selected", () => {
    const design = wired();

    expect(
      pickAt(design, REGISTRY, projector, firstSegmentPixel(design), {
        edgeIdsWithHandles: new Set(["somebody-else"]),
      }),
    ).not.toMatchObject({ kind: "edgeSegment" });
  });

  it("names the edge the segment belongs to, not merely a selected one", () => {
    // The set is searched, so a selection holding an edge with no segment under the
    // pointer must fall through to the one that has it rather than answer for it.
    const design = wired();

    expect(
      pickAt(design, REGISTRY, projector, firstSegmentPixel(design), {
        edgeIdsWithHandles: new Set(["somebody-else", "left-right"]),
      }),
    ).toMatchObject({ kind: "edgeSegment", edgeId: "left-right" });
  });

  it("still offers the ends of a selected edge", () => {
    // Ends and segments are drawn by the same selection, so the segment handles landing
    // on the line must not take the pointer from the ends at the two anchors.
    const design = wired();
    const attachment = attachmentIn(design, "left-right");

    expect(
      pickAt(design, REGISTRY, projector, projector.project(attachment.to), {
        edgeIdsWithHandles: new Set(["left-right"]),
      }),
    ).toMatchObject({ kind: "edgeEnd", edgeId: "left-right", end: "to" });
  });
});

/**
 * Two zoom-out clicks from 1 give 0.64, the `shape` tier. The board still draws a selected card's
 * dots there, so a press on one must start an edge and not a marquee.
 */
describe("the dots at a tier that draws no figures", () => {
  const camera = { ...DEFAULT_CAMERA, zoom: 0.64 };
  const projector = buildProjector(camera, SCREEN);
  const tier = toDetailTier(camera.zoom);

  const showingWith = (selectedNodeIds: readonly string[]) =>
    buildBoardShowing(
      { nodes: new Set(selectedNodeIds), edges: new Set() },
      undefined,
      {},
      new Map(),
      new Set(),
      new Map(),
      tier,
    );

  const rightDot = (design: Design) => {
    const positions = resolvePositions(design);
    const right = buildCandidatePorts((id) => {
      const position = positions.get(id);
      return position ? { position, component: REGISTRY.get("app-server") } : undefined;
    }, "middle").find((each) => each.side === "right");
    if (!right) throw new Error("right should be a candidate");
    return right.point;
  };

  it("is the shape tier", () => {
    expect(tier).toBe("shape");
  });

  it("starts an edge from the selected card's dot", () => {
    const design = board();
    const at = projector.project(rightDot(design));

    expect(pickAt(design, REGISTRY, projector, at, showingWith(["middle"]))).toMatchObject({
      kind: "port",
      nodeId: "middle",
      side: "right",
    });
  });

  it("starts an edge from a dot reached from outside its card", () => {
    const design = board();
    const dot = rightDot(design);
    const at = projector.project({ x: dot.x + 6, y: dot.y });

    expect(pickAt(design, REGISTRY, projector, at, showingWith([]))).toMatchObject({
      kind: "port",
      nodeId: "middle",
      side: "right",
    });
  });

  // The open set decides, not the badges: a footer held open after its last badge went
  // still lowers the dot, and one not yet open leaves it where it is placed.
  it.each([
    { footer: "open with a badge", badges: true, isOpen: true },
    { footer: "held open after its badge went", badges: false, isOpen: true },
    { footer: "shut while its badge is new", badges: true, isOpen: false },
  ])("offers the bottom dot where the footer puts it: $footer", ({ badges, isOpen }) => {
    const design = board();
    const position = resolvePositions(design).get("middle");
    if (!position) throw new Error("middle should be placed");
    const bottom = buildCandidatePorts(
      () => ({ position, component: REGISTRY.get("app-server") }),
      "middle",
    ).find((each) => each.side === "bottom");
    if (!bottom) throw new Error("bottom should be a candidate");
    const drawn = { x: bottom.point.x, y: bottom.point.y - getFooterDrop(isOpen ? 1 : 0) };
    const showing = buildBoardShowing(
      { nodes: new Set(["middle"]), edges: new Set() },
      undefined,
      badges ? { middle: saturatedState } : {},
      new Map(),
      new Set(isOpen ? ["middle"] : []),
      new Map(),
      tier,
    );

    expect(pickAt(design, REGISTRY, projector, projector.project(drawn), showing)).toMatchObject({
      kind: "port",
      nodeId: "middle",
      side: "bottom",
      at: drawn,
    });
  });

  it("offers no stepper, which it does not draw", () => {
    const design = board();
    const position = resolvePositions(design).get("middle");
    if (!position) throw new Error("middle should be placed");
    const { plus } = buildStepperLayout(position);
    const at = projector.project({
      x: (plus.minX + plus.maxX) / 2,
      y: (plus.minY + plus.maxY) / 2,
    });

    expect(pickAt(design, REGISTRY, projector, at, showingWith(["middle"]))).not.toMatchObject({
      kind: "replicas",
    });
  });
});
