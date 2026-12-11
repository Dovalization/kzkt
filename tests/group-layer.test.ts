import { describe, expect, it } from "vitest";

import { collectHighlightedNodeIds } from "@/render/group-layer";

import type { Design, NodeInstance } from "kzkt/design/design";

/**
 * Which nodes `renderNodes` paints as selected. Pure, so it is tested here even
 * though the rest of `render/` draws Pixi `Graphics` and has no unit tests of
 * its own — `tests/board-layer.test.ts` sets the same precedent for
 * `visibleRect`.
 */

const node = (id: string): NodeInstance => ({ id, component: "compute.app_server", replicas: 1 });

const design = (): Design => ({
  schema: "sdc/design@1",
  title: "Highlights",
  nodes: [node("a"), node("b"), node("c")],
  edges: [],
  groups: [{ id: "zone", label: "Zone", tags: [], children: ["a", "b"] }],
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
