import { describe, expect, it } from "vitest";

import { clearEdgeRoute, releaseEdgeEnd } from "@/board/interaction/route-commands";

import type { Design, EdgeRoute } from "kzkt/design/design";

/**
 * What fixing an edge writes.
 *
 * The rule every assertion here is about: a route that has nothing left to say
 * must come OUT of the document rather than sit there empty. `routes` is a
 * sidecar bound by invariants 5 and 11, so a key holding `{}` is a difference
 * the diff reports against a document nobody meaningfully changed — and an edge
 * that was fixed and then floating has to land back exactly where it started.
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

describe("clearing an edge's route", () => {
  it("removes the whole entry, sides and bends together", () => {
    const before = { from: { side: "right" as const }, via: [{ x: 24, y: 48 }] };

    expect(clearEdgeRoute(design(before), "api-db")?.command).toEqual({
      op: "unsetEdgeRoute",
      edgeId: "api-db",
    });
  });

  it("clears an edge that only has a side fixed", () => {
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

  it("is ONE command, so the bend cannot come back with the fixed side", () => {
    // A release that rebuilt the route twice would put back what the first pass took
    // out; one command from one document cannot.
    const before: EdgeRoute = { from: { side: "top" }, via: bend };

    expect(releaseEdgeEnd(design(before), "api-db", "from")).toEqual({
      op: "unsetEdgeRoute",
      edgeId: "api-db",
    });
  });

  it("has nothing to do when that end was not fixed and there is no bend", () => {
    expect(releaseEdgeEnd(design({ to: { side: "left" } }), "api-db", "from")).toBeUndefined();
    expect(releaseEdgeEnd(design(), "api-db", "from")).toBeUndefined();
  });
});
