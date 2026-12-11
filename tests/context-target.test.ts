import { describe, expect, it } from "vitest";

import {
  getRightClickSelection,
  isInsideSelectionBounds,
} from "@/board/interaction/context-target";
import {
  buildEdgeSelection,
  buildGroupSelection,
  buildNodeSelection,
  EMPTY_SELECTION,
} from "@/board/store";

import type { Hit } from "@/board/picking";
import type { Selection } from "@/board/store";
import type { Design, NodeInstance } from "kzkt/design/design";

/**
 * What a right-click addresses.
 *
 * The context menu varies by what you clicked and holds no hit test of its own,
 * so this is the whole of how a target reaches it: the right-click sets the
 * selection, the menu reads it. Pure, so every branch is answerable without a
 * pointer — including the two that only matter for the lock.
 */

/** Outside the bracket unless a case says otherwise, which is most of them. */
const rightClick = (hit: Hit | undefined, selection: Selection, inside = false) =>
  getRightClickSelection(hit, selection, inside);

describe("getRightClickSelection", () => {
  it("clears the selection over bare board", () => {
    // Which is also a RELEASE — the selection is the lock — so this is the same
    // thing a left-click on empty board has always done.
    expect(rightClick(undefined, buildNodeSelection(["held"]))).toEqual(EMPTY_SELECTION);
  });

  it("selects the node it lands on", () => {
    const hit: Hit = { kind: "node", nodeId: "api" };

    expect(rightClick(hit, EMPTY_SELECTION)).toEqual(buildNodeSelection(["api"]));
  });

  it("keeps a multi-selection when it lands inside one", () => {
    // The rule `buildSelectionAfterClick` already applies to a left-click, shared so
    // the two cannot disagree: right-clicking one of three selected nodes opens a
    // menu about all three rather than collapsing to the one under the pointer.
    const selection = buildNodeSelection(["api", "cache", "db"]);

    expect(rightClick({ kind: "node", nodeId: "cache" }, selection)).toBe(selection);
  });

  it("collapses to the node when it lands outside the selection", () => {
    const selection = buildNodeSelection(["api", "cache"]);

    expect(rightClick({ kind: "node", nodeId: "db" }, selection)).toEqual(
      buildNodeSelection(["db"]),
    );
  });

  it("selects the group it lands on", () => {
    const hit: Hit = { kind: "group", groupId: "zone" };

    expect(rightClick(hit, buildNodeSelection(["api"]))).toEqual(buildGroupSelection("zone"));
  });

  it("selects the edge it lands on", () => {
    const hit: Hit = { kind: "edge", edgeId: "api-db" };

    expect(rightClick(hit, EMPTY_SELECTION)).toEqual(buildEdgeSelection("api-db"));
  });

  it("selects an edge from its disc, which belongs to that edge", () => {
    const hit: Hit = { kind: "edgeBadge", edgeId: "api-db", mark: "finding" };

    expect(rightClick(hit, EMPTY_SELECTION)).toEqual(buildEdgeSelection("api-db"));
  });

  it("selects the node under a badge, a port and a stepper plate", () => {
    // All three are drawn ON a node and address it, which `getHitNodeId` already
    // reads them as. The plate is the one worth fixing: stepping the replica
    // count stays a LEFT-click action, so a right-click there must select the
    // node rather than quietly change a number on the way to opening a menu.
    const hits: Hit[] = [
      { kind: "badge", nodeId: "api", index: 0 },
      {
        kind: "port",
        nodeId: "api",
        portName: "out",
        side: "right",
        at: { x: 0, y: 0 },
      },
      { kind: "replicas", nodeId: "api", delta: 1 },
    ];

    hits.forEach((hit) => {
      expect(rightClick(hit, EMPTY_SELECTION)).toEqual(buildNodeSelection(["api"]));
    });
  });

  it("is never additive, whatever the selection already holds", () => {
    // Shift-right-click is not a way to build a selection. There is no shift
    // parameter at all, which is the strongest form of that.
    const selection = buildNodeSelection(["api"]);

    expect(rightClick({ kind: "node", nodeId: "db" }, selection)).toEqual(
      buildNodeSelection(["db"]),
    );
  });

  it("keeps the selection in the GAP inside its own bracket", () => {
    // The point of drawing the bracket: between two selected nodes there is
    // nothing to hit, so without this a right-click aimed at "these two" would
    // land on bare board and clear them.
    const selection = buildNodeSelection(["api", "db"]);

    expect(rightClick(undefined, selection, true)).toBe(selection);
  });

  it("still clears on bare board outside the bracket", () => {
    expect(rightClick(undefined, buildNodeSelection(["api", "db"]), false)).toEqual(
      EMPTY_SELECTION,
    );
  });
});

describe("isInsideSelectionBounds", () => {
  const node = (id: string): NodeInstance => ({
    id,
    component: "compute.app_server",
    replicas: 1,
  });

  const design: Design = {
    schema: "sdc/design@1",
    title: "Bracket",
    nodes: [node("left"), node("right")],
    edges: [],
    layout: { left: { x: 0, y: 0 }, right: { x: 600, y: 0 } },
  };

  it("is false for a point with no ground position", () => {
    expect(isInsideSelectionBounds(design, new Set(["left", "right"]), null)).toBe(false);
  });

  it("is false below two nodes, because there is no bracket to be inside", () => {
    // A box around one node is a second outline on a card that already has one,
    // so `getSelectionBounds` draws none — and a region nobody can see must not be
    // a region the pointer can hit.
    expect(isInsideSelectionBounds(design, new Set(["left"]), { x: 0, y: 0 })).toBe(false);
  });

  it("is true in the gap between two selected nodes", () => {
    // Midway between them, which is on no card at all.
    expect(isInsideSelectionBounds(design, new Set(["left", "right"]), { x: 300, y: 0 })).toBe(
      true,
    );
  });

  it("is false well outside them", () => {
    expect(isInsideSelectionBounds(design, new Set(["left", "right"]), { x: 3000, y: 0 })).toBe(
      false,
    );
  });
});
