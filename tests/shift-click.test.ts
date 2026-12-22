import { describe, expect, it } from "vitest";

import { buildClickOutcome, buildSelectionAfterEdgeClick } from "@/board/interaction/click-target";
import { buildEdgeSelection, buildNodeSelection } from "@/board/store";

import type { Design } from "kzkt/design/design";

const design: Design = {
  title: "Shift",
  nodes: [
    { id: "api", componentId: "app-server", replicas: 1 },
    { id: "db", componentId: "sql-store", replicas: 1 },
  ],
  edges: [
    { id: "api->db", from: { nodeId: "api" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 },
  ],
  groups: [{ id: "tier", label: "Tier", tags: [], childIds: ["db"] }],
  layout: { api: { x: 0, y: 0 }, db: { x: 400, y: 0 } },
};

describe("a shift-click", () => {
  it("adds an edge to the selection and keeps what was there", () => {
    const selection = buildSelectionAfterEdgeClick("api->db", buildNodeSelection(["api"]), true);

    expect([...selection.nodes]).toEqual(["api"]);
    expect([...selection.edges]).toEqual(["api->db"]);
  });

  it("takes a selected edge back out", () => {
    const selection = buildSelectionAfterEdgeClick("api->db", buildEdgeSelection("api->db"), true);

    expect(selection.edges.size).toBe(0);
  });

  it("adds a group to the selection and keeps what was there", () => {
    const outcome = buildClickOutcome(
      { kind: "group", groupId: "tier" },
      design,
      buildNodeSelection(["api"]),
      true,
      { x: 400, y: 0 },
    );

    expect([...outcome.selection.nodes]).toEqual(["api"]);
    expect([...outcome.selection.groups]).toEqual(["tier"]);
  });

  it("takes a selected group back out, and drags nothing", () => {
    const first = buildClickOutcome(
      { kind: "group", groupId: "tier" },
      design,
      buildNodeSelection([]),
      false,
      null,
    );
    const outcome = buildClickOutcome(
      { kind: "group", groupId: "tier" },
      design,
      first.selection,
      true,
      { x: 400, y: 0 },
    );

    expect(outcome.selection.groups.size).toBe(0);
    expect(outcome.gesture).toBeUndefined();
  });
});

describe("a plain click", () => {
  it("still replaces the selection with the edge", () => {
    const selection = buildSelectionAfterEdgeClick("api->db", buildNodeSelection(["api"]), false);

    expect(selection.nodes.size).toBe(0);
    expect([...selection.edges]).toEqual(["api->db"]);
  });
});
