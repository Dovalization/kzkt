import { describe, expect, it } from "vitest";

import { AUTOMATIC, clearEdgeBends, pinEdgeSide } from "@/board/interaction/route-commands";

import type { Design, EdgeRoute } from "kzkt/design/design";

/**
 * What aiming an edge writes.
 *
 * The rule every assertion here is about: a route that has nothing left to say
 * must come OUT of the document rather than sit there empty. `routes` is a
 * sidecar bound by invariants 5 and 11, so a key holding `{}` is a difference
 * the diff reports against a document nobody meaningfully changed — and an edge
 * that was aimed and then un-aimed has to land back exactly where it started.
 */

const design = (route?: EdgeRoute): Design => ({
  schema: "sdc/design@1",
  title: "Routes",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "db", component: "storage.sql", replicas: 1 },
  ],
  edges: [{ id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 }],
  ...(route ? { routes: { "api-db": route } } : {}),
});

describe("pinning an edge's side", () => {
  it("writes the side on the end it was asked about", () => {
    expect(pinEdgeSide(design(), "api-db", "from", "top")?.command).toEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: { from: { side: "top" } },
    });
  });

  it("leaves the other end and the bends alone", () => {
    const before: EdgeRoute = { to: { side: "left" }, via: [{ x: 24, y: 48 }] };

    expect(pinEdgeSide(design(before), "api-db", "from", "right")?.command).toEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: { from: { side: "right" }, to: { side: "left" }, via: [{ x: 24, y: 48 }] },
    });
  });

  it("clears the key for Automatic rather than writing a fifth side", () => {
    const command = pinEdgeSide(
      design({ from: { side: "top" }, to: { side: "left" } }),
      "api-db",
      "from",
      AUTOMATIC,
    )?.command;

    expect(command).toEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: { to: { side: "left" } },
    });
  });

  it("removes the route entirely once the last thing in it goes", () => {
    expect(
      pinEdgeSide(design({ from: { side: "top" } }), "api-db", "from", AUTOMATIC)?.command,
    ).toEqual({ op: "unsetEdgeRoute", edgeId: "api-db" });
  });

  it("names an edge that is not there as nothing to do", () => {
    expect(pinEdgeSide(design(), "gone", "from", "top")).toBeUndefined();
  });
});

describe("clearing an edge's bends", () => {
  it("drops the waypoints and keeps the sides", () => {
    const before: EdgeRoute = { from: { side: "right" }, via: [{ x: 24, y: 48 }] };

    expect(clearEdgeBends(design(before), "api-db")?.command).toEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: { from: { side: "right" } },
    });
  });

  it("removes the route entirely when the bends were all of it", () => {
    expect(clearEdgeBends(design({ via: [{ x: 24, y: 48 }] }), "api-db")?.command).toEqual({
      op: "unsetEdgeRoute",
      edgeId: "api-db",
    });
  });

  it("has nothing to do on an edge with no bends", () => {
    // Which is what keeps the menu item off an edge that is already automatic,
    // rather than offering a row that writes an identical document.
    expect(clearEdgeBends(design(), "api-db")).toBeUndefined();
    expect(clearEdgeBends(design({ from: { side: "top" } }), "api-db")).toBeUndefined();
    expect(clearEdgeBends(design({ via: [] }), "api-db")).toBeUndefined();
  });
});
