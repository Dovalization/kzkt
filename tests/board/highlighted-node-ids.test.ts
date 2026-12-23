import { describe, expect, it } from "vitest";

import { collectHighlightedNodeIds } from "@/board/layout";

import type { Design, NodeInstance } from "kzkt/design/design";

/** Which nodes the board paints as selected, and the pointer addresses. */

const node = (id: string): NodeInstance => ({ id, componentId: "app-server", replicas: 1 });

const design = (): Design => ({
  title: "Highlights",
  nodes: [node("a"), node("b"), node("c")],
  edges: [],
  groups: [{ id: "zone", label: "Zone", tags: [], childIds: ["a", "b"] }],
});

describe("collectHighlightedNodeIds", () => {
  it("is exactly the node selection when no group is selected", () => {
    const selection = new Set(["c"]);
    expect(collectHighlightedNodeIds(design(), selection, new Set())).toBe(selection);
  });

  it("adds every member of a selected group", () => {
    const result = collectHighlightedNodeIds(design(), new Set(), new Set(["zone"]));
    expect([...result].sort()).toEqual(["a", "b"]);
  });

  it("unions group members with an already-selected node", () => {
    const result = collectHighlightedNodeIds(design(), new Set(["c"]), new Set(["zone"]));
    expect([...result].sort()).toEqual(["a", "b", "c"]);
  });

  it("falls back to the node selection for a stale group id", () => {
    const selection = new Set(["c"]);
    expect(collectHighlightedNodeIds(design(), selection, new Set(["ghost"]))).toBe(selection);
  });
});
