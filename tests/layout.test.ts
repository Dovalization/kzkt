import { describe, expect, it } from "vitest";

import {
  collectGroupMemberNodeIds,
  getDesignExtentBounds,
  getGroupBounds,
  getSelectionBounds,
} from "@/board/layout";
import { getExtentBounds } from "@/board/node-frame";
import { CARD_SIZE, getCardBounds } from "@/board/node-geometry";

import type { Design, Group, NodeInstance } from "kzkt/design/design";

/**
 * `getGroupBounds` and `collectGroupMemberNodeIds` share the same recursion — a group's
 * `children` can name another group, not only a node — and the same cycle
 * guard, since `setGroup` validates a named `parent` exists but never that
 * `children` is acyclic. Both are exercised here together for that reason.
 */

const node = (id: string): NodeInstance => ({ id, component: "compute.app_server", replicas: 1 });

const design = (nodes: NodeInstance[], groups: Group[]): Design => ({
  schema: "sdc/design@1",
  title: "Design",
  nodes,
  edges: [],
  layout: Object.fromEntries(nodes.map((each, index) => [each.id, { x: index * 400, y: 0 }])),
  groups,
});

describe("getGroupBounds", () => {
  it("is null for a group with no resolvable children", () => {
    const empty: Group = { id: "empty", label: "Empty", tags: [], children: [] };
    expect(getGroupBounds(design([], []), empty)).toBeNull();
  });

  it("is the union of its member nodes' footprints, padded", () => {
    const twoNodes = design(
      [node("left"), node("right")],
      [{ id: "zone", label: "Zone", tags: [], children: ["left", "right"] }],
    );
    const zone = twoNodes.groups?.[0];
    if (!zone) throw new Error("the fixture lost its group");

    const bounds = getGroupBounds(twoNodes, zone);
    if (!bounds) throw new Error("expected bounds");

    // left at x=0, right at x=400, each CARD_SIZE.width (192) wide.
    const half = CARD_SIZE.width / 2;
    expect(bounds.minX).toBeLessThan(0 - half);
    expect(bounds.maxX).toBeGreaterThan(400 + half);
    // Padding is positive on every side, not just the ends the nodes stretch.
    expect(bounds.minY).toBeLessThan(0 - CARD_SIZE.height / 2);
    expect(bounds.maxY).toBeGreaterThan(0 + CARD_SIZE.height / 2);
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

    const innerBounds = getGroupBounds(nested, inner);
    const outerBounds = getGroupBounds(nested, outer);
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

    expect(getGroupBounds(cyclic, groupA)).toBeNull();
  });
});

describe("collectGroupMemberNodeIds", () => {
  it("is a group's direct node children", () => {
    const flat = design(
      [node("a"), node("b"), node("c")],
      [{ id: "zone", label: "Zone", tags: [], children: ["a", "b"] }],
    );
    const zone = flat.groups?.[0];
    if (!zone) throw new Error("the fixture lost its group");

    expect(collectGroupMemberNodeIds(flat, zone).sort()).toEqual(["a", "b"]);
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

    expect(collectGroupMemberNodeIds(nested, outer).sort()).toEqual(["a", "b"]);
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

    expect(collectGroupMemberNodeIds(cyclic, groupA)).toEqual([]);
  });
});

/**
 * The bracket round a multi-selection — what the board draws, and what a
 * right-click tests against so the gap between two selected nodes is still
 * about the selection. One function, so those two cannot come apart.
 */
describe("getSelectionBounds", () => {
  const twoNodes = design([node("left"), node("right")], []);

  it("is null for nothing selected", () => {
    expect(getSelectionBounds(twoNodes, new Set())).toBeNull();
  });

  it("is null for ONE node, which already has an outline of its own", () => {
    expect(getSelectionBounds(twoNodes, new Set(["left"]))).toBeNull();
  });

  it("is null when the selection names ids the design does not have", () => {
    // A selection outlives what it names, the same way `planRemoveSelection` filters.
    expect(getSelectionBounds(twoNodes, new Set(["ghost", "phantom"]))).toBeNull();
  });

  it("spans both nodes with room around them", () => {
    const bounds = getSelectionBounds(twoNodes, new Set(["left", "right"]));
    if (!bounds) throw new Error("expected bounds");

    const left = getCardBounds({ x: 0, y: 0 });
    const right = getCardBounds({ x: 400, y: 0 });

    expect(bounds.minX).toBeLessThan(left.minX);
    expect(bounds.maxX).toBeGreaterThan(right.maxX);
    expect(bounds.minY).toBeLessThan(left.minY);
    expect(bounds.maxY).toBeGreaterThan(left.maxY);
  });

  it("sits tighter than a group's panel round the same nodes", () => {
    // A group is a thing in the document with room of its own; a selection is a
    // bracket round what you happen to be holding, and the two must not read
    // as the same object.
    const grouped = design(
      [node("left"), node("right")],
      [{ id: "zone", label: "Zone", tags: [], children: ["left", "right"] }],
    );
    const zone = grouped.groups?.[0];
    if (!zone) throw new Error("the fixture lost its group");

    const panel = getGroupBounds(grouped, zone);
    const bracket = getSelectionBounds(grouped, new Set(["left", "right"]));
    if (!panel || !bracket) throw new Error("expected both");

    expect(bracket.minX).toBeGreaterThan(panel.minX);
    expect(bracket.maxX).toBeLessThan(panel.maxX);
  });
});

/**
 * What a design occupies, which is what the opening camera has to fit.
 *
 * A private `labelledBounds` answered this and had the label on the wrong side:
 * world y grows UP and the name sits at `maxY`, so it reserved room below the
 * card — where the badges are — and none above, where the label is. Nothing
 * tested it, and the only thing it fed was the one camera the user never
 * chose, so it was invisible in both directions.
 */
describe("getDesignExtentBounds", () => {
  const one = design([node("solo")], []);
  const at = { x: 0, y: 0 };

  it("is null for a design with no nodes", () => {
    expect(getDesignExtentBounds(design([], []))).toBeNull();
  });

  it("reserves room ABOVE the card, where the name is", () => {
    // The witness for the bug: this was equal, because nothing was reserved there.
    expect(getDesignExtentBounds(one)?.maxY).toBeGreaterThan(getCardBounds(at).maxY);
  });

  it("reserves room BELOW the card, where the marks are", () => {
    expect(getDesignExtentBounds(one)?.minY).toBeLessThan(getCardBounds(at).minY);
  });

  it("reserves exactly what a node draws, on both sides", () => {
    // Not a number of its own: the frame and the pointer read one extent, so a
    // change to what a node occupies moves both or neither.
    expect(getDesignExtentBounds(one)).toEqual(getExtentBounds(at));
  });

  it("unions every node, so an off-centre one is still framed", () => {
    const two = design([node("left"), node("right")], []);
    const bounds = getDesignExtentBounds(two);

    expect(bounds?.minX).toBe(getExtentBounds(at).minX);
    expect(bounds?.maxX).toBe(getExtentBounds({ x: 400, y: 0 }).maxX);
  });
});
