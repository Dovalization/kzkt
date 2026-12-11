import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { getRouteAfterRelease } from "@/board/release-route";

import type { Design, Edge } from "kzkt/design/design";

/**
 * What a release writes, decided once.
 *
 * Every drop — a new edge, a re-pointed end, a splice — and the preview go through this
 * function, so the line a user watches while an end is in the air is the line the
 * release leaves. ADR-039's sentence: a dot makes the end yours, a face gives it to the
 * board, the other end is not touched, and a bend stays.
 */

const REGISTRY = loadComponentRegistry();

/** `a` on the left, `b` to its right, `c` below `a`. */
const board = (routes?: Design["routes"]): Design => ({
  schema: "sdc/design@1",
  title: "Release",
  nodes: [
    { id: "a", component: "compute.app_server", replicas: 1 },
    { id: "b", component: "compute.app_server", replicas: 1 },
    { id: "c", component: "compute.app_server", replicas: 1 },
  ],
  edges: [{ id: "e", from: { node: "a" }, to: { node: "b" }, mode: "sync", fanout: 1 }],
  layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, c: { x: 0, y: -400 } },
  ...(routes ? { routes } : {}),
});

const edge = (to = "b"): Edge => ({
  id: "e",
  from: { node: "a" },
  to: { node: to },
  mode: "sync",
  fanout: 1,
});

describe("the end that was withReleasedEnds", () => {
  it("is the user's when it landed on a dot", () => {
    const route = getRouteAfterRelease(board(), REGISTRY, {
      edge: edge(),
      end: "to",
      onto: { side: "top", slot: 4 },
    });

    expect(route?.to).toEqual({ side: "top", slot: 4 });
  });

  it("is the board's when it landed on a face, at the side that faces the other card", () => {
    const route = getRouteAfterRelease(board(), REGISTRY, { edge: edge(), end: "to", onto: {} });

    expect(route?.to).toEqual({ side: "left" });
  });

  it("is the board's at a stated side when the drop named a side and no port", () => {
    const route = getRouteAfterRelease(board(), REGISTRY, {
      edge: edge(),
      end: "to",
      onto: { side: "bottom" },
    });

    expect(route?.to).toEqual({ side: "bottom" });
  });

  it("forgets what was chosen for the old card when the end moves to a new one", () => {
    // `c` sits below `a`, so the board's pick for an end landing on its face is the top.
    const route = getRouteAfterRelease(
      board({ e: { from: { side: "right" }, to: { side: "left", slot: 0 } } }),
      REGISTRY,
      { edge: edge("c"), end: "to", onto: {} },
    );

    expect(route?.to).toEqual({ side: "top" });
  });
});

describe("everything else on the edge", () => {
  const pinnedAndBent: Design["routes"] = {
    e: { from: { side: "right", slot: 0 }, to: { side: "left" }, via: [{ x: 200, y: 150 }] },
  };

  it("keeps the other end's port exactly as the document has it", () => {
    const route = getRouteAfterRelease(board(pinnedAndBent), REGISTRY, {
      edge: edge(),
      end: "to",
      onto: { side: "top", slot: 2 },
    });

    expect(route?.from).toEqual({ side: "right", slot: 0 });
  });

  it("keeps the bend", () => {
    const route = getRouteAfterRelease(board(pinnedAndBent), REGISTRY, {
      edge: edge(),
      end: "to",
      onto: { side: "top", slot: 2 },
    });

    expect(route?.via).toEqual([{ x: 200, y: 150 }]);
  });
});

describe("a drop that changes nothing", () => {
  it("writes nothing when the end is put back on the port it came from", () => {
    const route = getRouteAfterRelease(
      board({ e: { from: { side: "right" }, to: { side: "left", slot: 1 } } }),
      REGISTRY,
      { edge: edge(), end: "to", onto: { side: "left", slot: 1 } },
    );

    expect(route).toBeUndefined();
  });

  it("writes nothing when a board's end is dropped on the face of its own card", () => {
    const route = getRouteAfterRelease(
      board({ e: { from: { side: "right" }, to: { side: "left" } } }),
      REGISTRY,
      { edge: edge(), end: "to", onto: {} },
    );

    expect(route).toBeUndefined();
  });

  it("hands a pinned end to the board when it is dropped on the face of its own card", () => {
    const route = getRouteAfterRelease(
      board({ e: { from: { side: "right" }, to: { side: "left", slot: 4 } } }),
      REGISTRY,
      { edge: edge(), end: "to", onto: {} },
    );

    expect(route?.to).toEqual({ side: "left" });
  });
});

describe("a new edge", () => {
  it("is routed with itself in the design, so its own end is chosen from the geometry", () => {
    const fresh: Edge = {
      id: "n",
      from: { node: "a" },
      to: { node: "c" },
      mode: "sync",
      fanout: 1,
    };
    const route = getRouteAfterRelease(board(), REGISTRY, { edge: fresh, end: "from", onto: {} });

    expect(route?.from).toEqual({ side: "bottom" });
  });
});
