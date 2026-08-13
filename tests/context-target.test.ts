import { describe, expect, it } from "vitest";

import { selectionAfterRightClick } from "@/board/interaction/context-target";
import { EMPTY_SELECTION, selectEdge, selectGroup, selectNodes } from "@/board/store";

import type { Hit } from "@/board/picking";

/**
 * What a right-click addresses.
 *
 * The context menu varies by what you clicked and holds no hit test of its own,
 * so this is the whole of how a target reaches it: the right-click sets the
 * selection, the menu reads it. Pure, so every branch is answerable without a
 * pointer — including the two that only matter for the lock.
 */

describe("selectionAfterRightClick", () => {
  it("clears the selection over bare board", () => {
    // Which is also a RELEASE — the selection is the lock — so this is the same
    // thing a left-click on empty board has always done.
    expect(selectionAfterRightClick(undefined, selectNodes(["held"]))).toEqual(EMPTY_SELECTION);
  });

  it("selects the node it lands on", () => {
    const hit: Hit = { kind: "node", nodeId: "api" };

    expect(selectionAfterRightClick(hit, EMPTY_SELECTION)).toEqual(selectNodes(["api"]));
  });

  it("keeps a multi-selection when it lands inside one", () => {
    // The rule `selectionAfterClick` already applies to a left-click, shared so
    // the two cannot disagree: right-clicking one of three selected nodes opens a
    // menu about all three rather than collapsing to the one under the pointer.
    const selection = selectNodes(["api", "cache", "db"]);

    expect(selectionAfterRightClick({ kind: "node", nodeId: "cache" }, selection)).toBe(selection);
  });

  it("collapses to the node when it lands outside the selection", () => {
    const selection = selectNodes(["api", "cache"]);

    expect(selectionAfterRightClick({ kind: "node", nodeId: "db" }, selection)).toEqual(
      selectNodes(["db"]),
    );
  });

  it("selects the group it lands on", () => {
    const hit: Hit = { kind: "group", groupId: "zone" };

    expect(selectionAfterRightClick(hit, selectNodes(["api"]))).toEqual(selectGroup("zone"));
  });

  it("selects the edge it lands on", () => {
    const hit: Hit = { kind: "edge", edgeId: "api-db" };

    expect(selectionAfterRightClick(hit, EMPTY_SELECTION)).toEqual(selectEdge("api-db"));
  });

  it("selects an edge from its disc, which belongs to that edge", () => {
    const hit: Hit = { kind: "edgeBadge", edgeId: "api-db", mark: "finding" };

    expect(selectionAfterRightClick(hit, EMPTY_SELECTION)).toEqual(selectEdge("api-db"));
  });

  it("selects the node under a badge, a port and a stepper plate", () => {
    // All three are drawn ON a node and address it, which `hitNodeId` already
    // reads them as. The plate is the one worth pinning: stepping the replica
    // count stays a LEFT-click action, so a right-click there must select the
    // node rather than quietly change a number on the way to opening a menu.
    const hits: Hit[] = [
      { kind: "badge", nodeId: "api", index: 0 },
      { kind: "port", nodeId: "api", port: "out", side: "out" },
      { kind: "replicas", nodeId: "api", delta: 1 },
    ];

    hits.forEach((hit) => {
      expect(selectionAfterRightClick(hit, EMPTY_SELECTION)).toEqual(selectNodes(["api"]));
    });
  });

  it("is never additive, whatever the selection already holds", () => {
    // Shift-right-click is not a way to build a selection. There is no shift
    // parameter at all, which is the strongest form of that.
    const selection = selectNodes(["api"]);

    expect(selectionAfterRightClick({ kind: "node", nodeId: "db" }, selection)).toEqual(
      selectNodes(["db"]),
    );
  });
});
