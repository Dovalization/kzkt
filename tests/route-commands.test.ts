import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { planResetEdgeRoute, planRoute } from "@/board/interaction/route-commands";

import type { Design, EdgeRoute } from "kzkt/design/design";

/**
 * What a reset writes, and what a route with nothing left becomes.
 *
 * A reset hands the edge back to the board, whole: the board's own sides for both ends,
 * as a new edge gets them, and no pin or bend. It writes them rather than removing the
 * entry, because an edge with no entry floats. F8 in the Phase 52 record.
 */

const design = (route?: EdgeRoute): Design => ({
  schema: "sdc/design@1",
  title: "Routes",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "db", component: "storage.sql", replicas: 1 },
  ],
  edges: [{ id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 }],
  layout: { api: { x: 0, y: 0 }, db: { x: 480, y: 0 } },
  ...(route ? { routes: { "api-db": route } } : {}),
});

const boardsSides: EdgeRoute = { from: { side: "right" }, to: { side: "left" } };

describe("resetting an edge's route", () => {
  it("writes the board's sides, and the pins and the bend go", () => {
    const before: EdgeRoute = {
      from: { side: "top", slot: 0 },
      to: { side: "bottom", slot: 4 },
      via: [{ x: 240, y: 240 }],
    };

    expect(planResetEdgeRoute(design(before), "api-db", COMPONENT_REGISTRY)?.command).toEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: boardsSides,
    });
  });

  it("writes the sides for an edge that had no entry, as a new edge gets them", () => {
    expect(planResetEdgeRoute(design(), "api-db", COMPONENT_REGISTRY)?.command).toEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: boardsSides,
    });
  });

  it("has nothing to do on an edge that already carries the board's sides", () => {
    expect(planResetEdgeRoute(design(boardsSides), "api-db", COMPONENT_REGISTRY)).toBeUndefined();
  });
});

describe("what is left of a route", () => {
  it("comes out of the document once nothing is left", () => {
    // A key holding `{}` is a difference the diff reports against a document nobody
    // meaningfully changed.
    expect(planRoute("api-db", {})).toEqual({ op: "unsetEdgeRoute", edgeId: "api-db" });
  });

  it("stays in the document while it says anything", () => {
    expect(planRoute("api-db", { to: { side: "left" } })).toEqual({
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: { to: { side: "left" } },
    });
  });
});
