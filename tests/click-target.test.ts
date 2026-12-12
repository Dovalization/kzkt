import { describe, expect, it } from "vitest";

import { buildClickOutcome } from "@/board/interaction/click-target";
import { buildGroupSelection, buildNodeSelection, EMPTY_SELECTION } from "@/board/store";

import type { Design, NodeInstance } from "kzkt/design/design";

/**
 * What a pointer-down on a node or a group decides for selection and the
 * drag that follows. Pure, and exported for its own test on the same
 * reasoning `planRemoveSelection` gives — see `tests/keyboard-deletion.test.ts`.
 */

const node = (id: string): NodeInstance => ({ id, component: "compute.app_server", replicas: 1 });

const design = (): Design => ({
  schema: "sdc/design@1",
  title: "Clicks",
  nodes: [node("left"), node("right"), node("other")],
  edges: [],
  groups: [{ id: "zone", label: "Zone", tags: [], children: ["left", "right"] }],
});

const WORLD = { x: 10, y: 20 };
/** A board with no room, which is what every case below but the last group is. */

describe("buildClickOutcome — node target", () => {
  it("selects a node not already selected and starts a drag on it alone", () => {
    const outcome = buildClickOutcome(
      { kind: "node", nodeId: "left" },
      design(),
      EMPTY_SELECTION,
      false,
      WORLD,
    );

    expect(outcome.selection).toEqual(buildNodeSelection(["left"]));
    /*
     * `origins` and `grabbed` rather than a running anchor, as of 2026-09-08:
     * a carry measures its travel from the GRAB so the selection stays rigid.
     * `carry-nodes.ts` has why a per-frame delta converged two cards.
     */
    expect(outcome.gesture).toEqual({
      kind: "move",
      nodeIds: ["left"],
      origins: new Map([["left", { x: 0, y: 0 }]]),
      grabbed: "left",
      grabbedPoint: WORLD,
      travel: { x: 0, y: 0 },
    });
  });

  it("dragging a node already inside a multi-selection moves the whole selection", () => {
    const selection = buildNodeSelection(["left", "right"]);
    const outcome = buildClickOutcome(
      { kind: "node", nodeId: "left" },
      design(),
      selection,
      false,
      WORLD,
    );

    expect(outcome.selection).toBe(selection);
    expect(outcome.gesture?.kind).toBe("move");
    expect(
      outcome.gesture && "nodeIds" in outcome.gesture ? [...outcome.gesture.nodeIds].sort() : [],
    ).toEqual(["left", "right"]);
  });

  it("shift-click adds a node to the selection and drags the result", () => {
    const outcome = buildClickOutcome(
      { kind: "node", nodeId: "right" },
      design(),
      buildNodeSelection(["left"]),
      true,
      WORLD,
    );

    expect([...outcome.selection.nodes].sort()).toEqual(["left", "right"]);
    expect(outcome.gesture?.kind).toBe("move");
  });

  it("shift-click removing the node from the selection leaves nothing to drag", () => {
    const outcome = buildClickOutcome(
      { kind: "node", nodeId: "left" },
      design(),
      buildNodeSelection(["left"]),
      true,
      WORLD,
    );

    expect(outcome.selection.nodes.has("left")).toBe(false);
    expect(outcome.gesture).toBeUndefined();
  });

  it("starts no gesture with no ground point to anchor it", () => {
    const outcome = buildClickOutcome(
      { kind: "node", nodeId: "left" },
      design(),
      EMPTY_SELECTION,
      false,
      null,
    );

    expect(outcome.gesture).toBeUndefined();
  });
});

describe("buildClickOutcome — group target", () => {
  it("selects the group and drags every member node under it", () => {
    const outcome = buildClickOutcome(
      { kind: "group", groupId: "zone" },
      design(),
      EMPTY_SELECTION,
      false,
      WORLD,
    );

    expect(outcome.selection).toEqual(buildGroupSelection("zone"));
    expect(outcome.gesture?.kind).toBe("move");
    expect(
      outcome.gesture && "nodeIds" in outcome.gesture ? [...outcome.gesture.nodeIds].sort() : [],
    ).toEqual(["left", "right"]);
  });

  it("starts no gesture with no ground point to anchor it", () => {
    const outcome = buildClickOutcome(
      { kind: "group", groupId: "zone" },
      design(),
      EMPTY_SELECTION,
      false,
      null,
    );

    expect(outcome.selection).toEqual(buildGroupSelection("zone"));
    expect(outcome.gesture).toBeUndefined();
  });

  it("still selects a group id the design no longer has, but starts no drag", () => {
    // A selection outlives what it names, the same reasoning `planRemoveSelection`
    // filters against — here there is nothing to filter against yet, so the
    // selection is set and the (empty) drag is simply skipped.
    const outcome = buildClickOutcome(
      { kind: "group", groupId: "ghost" },
      design(),
      EMPTY_SELECTION,
      false,
      WORLD,
    );

    expect(outcome.selection).toEqual(buildGroupSelection("ghost"));
    expect(outcome.gesture).toBeUndefined();
  });

  it("still selects a group id the design no longer has, but starts no drag", () => {
    // A selection outlives what it names, the same reasoning `planRemoveSelection`
    // filters against — here there is nothing to filter against yet, so the
    // selection is set and the (empty) drag is simply skipped.
    const outcome = buildClickOutcome(
      { kind: "group", groupId: "ghost" },
      design(),
      EMPTY_SELECTION,
      false,
      WORLD,
    );

    expect(outcome.selection).toEqual(buildGroupSelection("ghost"));
    expect(outcome.gesture).toBeUndefined();
  });
});
