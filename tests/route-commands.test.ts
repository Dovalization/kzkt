import { describe, expect, it } from "vitest";

import {
  AUTOMATIC,
  clearEdgeRoute,
  dropEdgeWaypoints,
  pinEdgeSide,
  releaseEdgeEnd,
} from "@/board/interaction/route-commands";

import type { Design, EdgeRoute } from "kzkt/design/design";

/**
 * What pinning an edge writes.
 *
 * The rule every assertion here is about: a route that has nothing left to say
 * must come OUT of the document rather than sit there empty. `routes` is a
 * sidecar bound by invariants 5 and 11, so a key holding `{}` is a difference
 * the diff reports against a document nobody meaningfully changed — and an edge
 * that was pinned and then unpinned has to land back exactly where it started.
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

describe("clearing an edge's route", () => {
  it("removes the whole entry, sides and bends together", () => {
    const before = { from: { side: "right" as const }, via: [{ x: 24, y: 48 }] };

    expect(clearEdgeRoute(design(before), "api-db")?.command).toEqual({
      op: "unsetEdgeRoute",
      edgeId: "api-db",
    });
  });

  it("clears an edge that only has a side pinned", () => {
    expect(clearEdgeRoute(design({ to: { side: "left" } }), "api-db")?.command).toEqual({
      op: "unsetEdgeRoute",
      edgeId: "api-db",
    });
  });

  it("has nothing to do on an edge the router already owns", () => {
    // Which is what keeps the item off an edge that is already automatic, rather
    // than offering a row that writes an identical document.
    expect(clearEdgeRoute(design(), "api-db")).toBeUndefined();
    expect(clearEdgeRoute(design({}), "api-db")).toBeUndefined();
    expect(clearEdgeRoute(design({ via: [] }), "api-db")).toBeUndefined();
  });
});

describe("dropping the waypoints a move invalidated", () => {
  it("keeps the sides the edge was pinned to", () => {
    const aimedAndBent = { from: { side: "right" as const }, via: [{ x: 24, y: 48 }] };

    expect(dropEdgeWaypoints(design(aimedAndBent), "api-db")).toEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: { from: { side: "right" } },
    });
  });

  it("removes the route entirely when the bend was all it held", () => {
    expect(dropEdgeWaypoints(design({ via: [{ x: 24, y: 48 }] }), "api-db")).toEqual({
      op: "unsetEdgeRoute",
      edgeId: "api-db",
    });
  });

  it("has nothing to do on an edge with no bend to invalidate", () => {
    // A move must not gain a command on the two cases that are the common ones:
    // an edge nobody pinned, and an edge pinned to a side a move leaves as true.
    expect(dropEdgeWaypoints(design(), "api-db")).toBeUndefined();
    expect(dropEdgeWaypoints(design({ to: { side: "left" } }), "api-db")).toBeUndefined();
    // Empty reads as nothing here for the same reason it does in `clearEdgeRoute`.
    expect(dropEdgeWaypoints(design({ via: [] }), "api-db")).toBeUndefined();
  });
});

describe("releasing one end of an edge", () => {
  const bend = [{ x: 24, y: 48 }];

  it("clears that end's pin and the bend, and keeps the other end", () => {
    const before: EdgeRoute = { from: { side: "top" }, to: { side: "left" }, via: bend };

    expect(releaseEdgeEnd(design(before), "api-db", "from")).toEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: { to: { side: "left" } },
    });
  });

  it("is ONE command, so the bend cannot come back with the pin", () => {
    /*
     * The composition it replaces. `pinEdgeSide` and `dropEdgeWaypoints` each
     * rebuild the route from the document, so applied one after the other the
     * second restores what the first removed — and there was no test that would
     * have said so, because each is right on its own.
     */
    const before: EdgeRoute = { from: { side: "top" }, via: bend };
    const twoSteps = dropEdgeWaypoints(design(before), "api-db");

    expect(twoSteps).toEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: { from: { side: "top" } },
    });
    expect(releaseEdgeEnd(design(before), "api-db", "from")).toEqual({
      op: "unsetEdgeRoute",
      edgeId: "api-db",
    });
  });

  it("has nothing to do when that end was not pinned and there is no bend", () => {
    expect(releaseEdgeEnd(design({ to: { side: "left" } }), "api-db", "from")).toBeUndefined();
    expect(releaseEdgeEnd(design(), "api-db", "from")).toBeUndefined();
  });
});
