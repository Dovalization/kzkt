import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { resolveEdgeAttachments } from "@/board/edge-anchors";
import { getPreviewRoute, PENDING_EDGE, withPendingEnd } from "@/board/edge-preview";
import { resolvePositions } from "@/board/layout";
import { getCardBounds } from "@/board/node-geometry";
import { getRouteAfterRelease, getRouteForNewEdge } from "@/board/release-route";

import type { EndpointLookup } from "@/board/edge-anchors";
import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/**
 * The route a pending edge would take.
 *
 * Both assertions here are things a GUESSED preview got wrong on a real board,
 * and neither is visible from the code that draws the line: a second edge
 * arriving at an occupied side came into the same point as the first, and the
 * line crossed the card it was aiming at. Asking the router on a provisional
 * design is what fixes both, so these pin the two symptoms rather than the
 * mechanism.
 */

const REGISTRY = loadComponentRegistry();

const at: NonNullable<Design["layout"]> = {
  a: { x: 0, y: 0 },
  b: { x: 0, y: 300 },
  sink: { x: 600, y: 150 },
};

const design = (): Design => ({
  schema: "sdc/design@1",
  title: "Preview",
  nodes: [
    { id: "a", component: "compute.app_server", replicas: 1 },
    { id: "b", component: "compute.app_server", replicas: 1 },
    { id: "sink", component: "storage.sql", replicas: 1 },
  ],
  edges: [{ id: "a-sink", from: { node: "a" }, to: { node: "sink" }, mode: "sync", fanout: 1 }],
  layout: at,
});

const lookupIn = (document: Design): EndpointLookup => {
  const positions = resolvePositions(document);
  return (id) => {
    const position = positions.get(id);
    if (!position) return undefined;

    const node = document.nodes.find((each) => each.id === id);
    return { position, component: node ? REGISTRY.get(node.component) : undefined };
  };
};

/** A new edge from `b`, offered at the sink's left — the side `a` already uses. */
const ontoOccupiedSide = (document: Design) =>
  getPreviewRoute(document, REGISTRY, {
    edgeId: undefined,
    end: "to",
    anchor: { node: "b", port: undefined },
    onto: { node: "sink", side: "left" },
  });

describe("previewing where a pending edge would land", () => {
  it("gives it a slot of its own on a side that is already taken", () => {
    // The symptom: drawn to the side's existing anchor, the preview arrived at
    // the same point as the edge already there — showing one port where the
    // release would make two.
    const document = design();
    const path = ontoOccupiedSide(document);
    const taken = resolveEdgeAttachments(document, lookupIn(document)).get("a-sink")?.to;

    expect(path).toBeDefined();
    expect(taken).toBeDefined();
    expect(path?.[path.length - 1]?.y).not.toBe(taken?.y);
  });

  it("keeps the whole route off the card it is aiming at", () => {
    // The other symptom: an elbow drawn to a point on the card crosses the card,
    // because avoiding one is something only the router does.
    const document = design();
    const path = ontoOccupiedSide(document) ?? [];
    const box = getCardBounds(at.sink ?? { x: 0, y: 0 });

    const inside = (point: Point) =>
      point.x > box.minX && point.x < box.maxX && point.y > box.minY && point.y < box.maxY;

    expect(path.length).toBeGreaterThan(1);
    expect(path.filter(inside)).toEqual([]);
  });

  it("declines a self-loop rather than drawing one the release refuses", () => {
    const document = design();

    expect(
      getPreviewRoute(document, REGISTRY, {
        edgeId: "a-sink",
        end: "to",
        anchor: { node: "a", port: undefined },
        onto: { node: "a", side: "left" },
      }),
    ).toBeUndefined();
  });

  it("writes nothing into the design it previewed against", () => {
    // The provisional edge is a scratch copy. A preview that could change the
    // document it previews is a preview nobody can trust.
    const document = design();
    const before = JSON.stringify(document);
    ontoOccupiedSide(document);

    expect(JSON.stringify(document)).toBe(before);
  });
});

/**
 * The preview and the release are one answer.
 *
 * Both came from `withPendingEnd` fixing the anchored end at the side the drag
 * started from, which the release never did. A new edge pulled from a card's TOP dot was
 * previewed leaving by the top and landed leaving by the facing side; and picking up one
 * end re-derived the OTHER end's port for the whole drag. P2 and P10 in
 * `scope-edge-model.md`; the route comes from `getRouteAfterRelease` now, on both paths.
 */
describe("what the preview shows is what the release writes", () => {
  const sideBySide = (): Design => ({
    schema: "sdc/design@1",
    title: "Side by side",
    nodes: [
      { id: "a", component: "compute.app_server", replicas: 1 },
      { id: "b", component: "compute.app_server", replicas: 1 },
      { id: "c", component: "compute.app_server", replicas: 1 },
    ],
    edges: [],
    layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, c: { x: 400, y: -300 } },
  });

  it("leaves a new edge by the facing side whichever dot it was pulled from", () => {
    // The pull came from `a`'s top dot; `b` is to the right, so the line leaves by the right.
    const document = sideBySide();
    const provisional = withPendingEnd(document, REGISTRY, {
      edgeId: undefined,
      end: "to",
      anchor: { node: "a", port: undefined },
      onto: { node: "b", side: "left" },
    });

    expect(provisional.routes?.__kzkt_pending__?.from).toEqual({ side: "right" });
  });

  it("previews a new edge dropped on a face as the route the release writes", () => {
    // A face names no side, so the board chooses, and the preview asks the same function.
    const document = sideBySide();
    const provisional = withPendingEnd(document, REGISTRY, {
      edgeId: undefined,
      end: "to",
      anchor: { node: "a", port: undefined },
      onto: { node: "b" },
    });
    const withReleasedEnds = getRouteForNewEdge(
      document,
      REGISTRY,
      { id: PENDING_EDGE, from: { node: "a" }, to: { node: "b" }, mode: "sync", fanout: 1 },
      {},
    );

    expect(provisional.routes?.[PENDING_EDGE]).toEqual(withReleasedEnds);
  });

  it("previews a re-pointed end dropped on a face as the route the release writes", () => {
    const edge: Design["edges"][number] = {
      id: "e",
      from: { node: "a" },
      to: { node: "b" },
      mode: "sync",
      fanout: 1,
    };
    // `c` directly below `a`, so the board's pick for the new card is not the old `left`.
    const document: Design = {
      ...sideBySide(),
      layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, c: { x: 0, y: -400 } },
      edges: [edge],
      routes: { e: { from: { side: "right" }, to: { side: "left" } } },
    };
    const provisional = withPendingEnd(document, REGISTRY, {
      edgeId: "e",
      end: "to",
      anchor: { node: "a", port: undefined },
      onto: { node: "c" },
    });
    const withReleasedEnds = getRouteAfterRelease(document, REGISTRY, {
      edge: { ...edge, to: { node: "c" } },
      end: "to",
      onto: {},
    });

    expect(withReleasedEnds?.to).not.toEqual({ side: "left" });
    expect(provisional.routes?.e).toEqual(withReleasedEnds);
  });

  it("leaves the far end's pinned port exactly where the document has it", () => {
    const document: Design = {
      ...sideBySide(),
      edges: [{ id: "e", from: { node: "a" }, to: { node: "b" }, mode: "sync", fanout: 1 }],
      routes: { e: { from: { side: "right", slot: 0 }, to: { side: "left" } } },
    };
    const provisional = withPendingEnd(document, REGISTRY, {
      edgeId: "e",
      end: "to",
      anchor: { node: "a", port: undefined },
      onto: { node: "c", side: "left" },
    });
    const before = resolveEdgeAttachments(document, lookupIn(document)).get("e");
    const during = resolveEdgeAttachments(provisional, lookupIn(provisional)).get("e");

    expect(provisional.routes?.e?.from).toEqual({ side: "right", slot: 0 });
    expect(during?.from).toEqual(before?.from);
  });
});
