import { describe, expect, it } from "vitest";

import { groupBounds, groupMemberNodeIds } from "@/board/layout";
import { NODE_FOOTPRINT } from "@/board/node-geometry";

import type { Design, Group, NodeInstance } from "@/design/design";

/**
 * `groupBounds` and `groupMemberNodeIds` share the same recursion — a group's
 * `children` can name another group, not only a node — and the same cycle
 * guard, since `setGroup` validates a named `parent` exists but never that
 * `children` is acyclic. Both are exercised here together for that reason.
 */

const node = (id: string): NodeInstance => ({ id, component: "compute.app_server", replicas: 1 });

const design = (nodes: NodeInstance[], groups: Group[]): Design => ({
  schema: "sdc/design@1",
  id: "design-1",
  title: "Design",
  nodes,
  edges: [],
  layout: Object.fromEntries(nodes.map((each, index) => [each.id, { x: index * 400, y: 0 }])),
  groups,
});

describe("groupBounds", () => {
  it("is null for a group with no resolvable children", () => {
    const empty: Group = { id: "empty", label: "Empty", tags: [], children: [] };
    expect(groupBounds(design([], []), empty)).toBeNull();
  });

  it("is the union of its member nodes' footprints, padded", () => {
    const twoNodes = design(
      [node("left"), node("right")],
      [{ id: "zone", label: "Zone", tags: [], children: ["left", "right"] }],
    );
    const zone = twoNodes.groups?.[0];
    if (!zone) throw new Error("the fixture lost its group");

    const bounds = groupBounds(twoNodes, zone);
    if (!bounds) throw new Error("expected bounds");

    // left at x=0, right at x=400, each NODE_FOOTPRINT.width (192) wide.
    const half = NODE_FOOTPRINT.width / 2;
    expect(bounds.minX).toBeLessThan(0 - half);
    expect(bounds.maxX).toBeGreaterThan(400 + half);
    // Padding is positive on every side, not just the ends the nodes stretch.
    expect(bounds.minY).toBeLessThan(0 - NODE_FOOTPRINT.height / 2);
    expect(bounds.maxY).toBeGreaterThan(0 + NODE_FOOTPRINT.height / 2);
  });

  it("encloses a nested group's whole padded region, not just its raw nodes", () => {
    const nested = design(
      [node("a"), node("b")],
      [
        { id: "inner", label: "Inner", tags: [], children: ["b"] },
        { id: "outer", label: "Outer", tags: [], children: ["a", "inner"] },
      ],
    );
    const inner = nested.groups?.find((each) => each.id === "inner");
    const outer = nested.groups?.find((each) => each.id === "outer");
    if (!inner || !outer) throw new Error("the fixture lost a group");

    const innerBounds = groupBounds(nested, inner);
    const outerBounds = groupBounds(nested, outer);
    if (!innerBounds || !outerBounds) throw new Error("expected bounds");

    // A nested group is drawn as its own panel, padding and all — the parent
    // has to contain that whole panel, not just the node underneath it.
    expect(outerBounds.minX).toBeLessThanOrEqual(innerBounds.minX);
    expect(outerBounds.maxX).toBeGreaterThanOrEqual(innerBounds.maxX);
    expect(outerBounds.minY).toBeLessThanOrEqual(innerBounds.minY);
    expect(outerBounds.maxY).toBeGreaterThanOrEqual(innerBounds.maxY);
  });

  it("does not loop forever on a children-based cycle", () => {
    const cyclic = design(
      [],
      [
        { id: "a", label: "A", tags: [], children: ["b"] },
        { id: "b", label: "B", tags: [], children: ["a"] },
      ],
    );
    const groupA = cyclic.groups?.[0];
    if (!groupA) throw new Error("the fixture lost group `a`");

    expect(groupBounds(cyclic, groupA)).toBeNull();
  });
});

describe("groupMemberNodeIds", () => {
  it("is a group's direct node children", () => {
    const flat = design(
      [node("a"), node("b"), node("c")],
      [{ id: "zone", label: "Zone", tags: [], children: ["a", "b"] }],
    );
    const zone = flat.groups?.[0];
    if (!zone) throw new Error("the fixture lost its group");

    expect(groupMemberNodeIds(flat, zone).sort()).toEqual(["a", "b"]);
  });

  it("flattens a nested group into its own node ids", () => {
    const nested = design(
      [node("a"), node("b")],
      [
        { id: "inner", label: "Inner", tags: [], children: ["b"] },
        { id: "outer", label: "Outer", tags: [], children: ["a", "inner"] },
      ],
    );
    const outer = nested.groups?.find((each) => each.id === "outer");
    if (!outer) throw new Error("the fixture lost `outer`");

    expect(groupMemberNodeIds(nested, outer).sort()).toEqual(["a", "b"]);
  });

  it("does not loop forever on a children-based cycle", () => {
    const cyclic = design(
      [],
      [
        { id: "a", label: "A", tags: [], children: ["b"] },
        { id: "b", label: "B", tags: [], children: ["a"] },
      ],
    );
    const groupA = cyclic.groups?.[0];
    if (!groupA) throw new Error("the fixture lost group `a`");

    expect(groupMemberNodeIds(cyclic, groupA)).toEqual([]);
  });
});
