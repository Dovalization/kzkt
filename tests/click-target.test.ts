import { describe, expect, it } from "vitest";

import { clickOutcome } from "@/board/interaction/click-target";
import { EMPTY_SELECTION, selectGroup, selectNodes } from "@/board/store";

import type { Design, NodeInstance } from "@/design/design";

/**
 * What a pointer-down on a node or a group decides for selection and the
 * drag that follows. Pure, and exported for its own test on the same
 * reasoning `deleteSelection` gives — see `tests/keyboard-deletion.test.ts`.
 */

const node = (id: string): NodeInstance => ({ id, component: "compute.app_server", replicas: 1 });

const design = (): Design => ({
  schema: "sdc/design@1",
  id: "design-1",
  title: "Clicks",
  nodes: [node("left"), node("right"), node("other")],
  edges: [],
  groups: [{ id: "zone", label: "Zone", tags: [], children: ["left", "right"] }],
});

const WORLD = { x: 10, y: 20 };
const COALESCE_KEY = "gesture-1";
/** A board with no room, which is what every case below but the last group is. */
const NOBODY_HOLDS: ReadonlySet<string> = new Set();

describe("clickOutcome — node target", () => {
  it("selects a node not already selected and starts a drag on it alone", () => {
    const outcome = clickOutcome(
      { kind: "node", nodeId: "left" },
      design(),
      EMPTY_SELECTION,
      false,
      WORLD,
      COALESCE_KEY,
      NOBODY_HOLDS,
    );

    expect(outcome.selection).toEqual(selectNodes(["left"]));
    expect(outcome.gesture).toEqual({
      kind: "move",
      nodeIds: ["left"],
      lastWorld: WORLD,
      moved: false,
      coalesceKey: COALESCE_KEY,
    });
  });

  it("dragging a node already inside a multi-selection moves the whole selection", () => {
    const selection = selectNodes(["left", "right"]);
    const outcome = clickOutcome(
      { kind: "node", nodeId: "left" },
      design(),
      selection,
      false,
      WORLD,
      COALESCE_KEY,
      NOBODY_HOLDS,
    );

    expect(outcome.selection).toBe(selection);
    expect(outcome.gesture?.kind).toBe("move");
    expect(
      outcome.gesture && "nodeIds" in outcome.gesture ? [...outcome.gesture.nodeIds].sort() : [],
    ).toEqual(["left", "right"]);
  });

  it("shift-click adds a node to the selection and drags the result", () => {
    const outcome = clickOutcome(
      { kind: "node", nodeId: "right" },
      design(),
      selectNodes(["left"]),
      true,
      WORLD,
      COALESCE_KEY,
      NOBODY_HOLDS,
    );

    expect([...outcome.selection.nodes].sort()).toEqual(["left", "right"]);
    expect(outcome.gesture?.kind).toBe("move");
  });

  it("shift-click removing the node from the selection leaves nothing to drag", () => {
    const outcome = clickOutcome(
      { kind: "node", nodeId: "left" },
      design(),
      selectNodes(["left"]),
      true,
      WORLD,
      COALESCE_KEY,
      NOBODY_HOLDS,
    );

    expect(outcome.selection.nodes.has("left")).toBe(false);
    expect(outcome.gesture).toBeUndefined();
  });

  it("starts no gesture with no ground point to anchor it", () => {
    const outcome = clickOutcome(
      { kind: "node", nodeId: "left" },
      design(),
      EMPTY_SELECTION,
      false,
      null,
      COALESCE_KEY,
      NOBODY_HOLDS,
    );

    expect(outcome.gesture).toBeUndefined();
  });
});

describe("clickOutcome — group target", () => {
  it("selects the group and drags every member node under it", () => {
    const outcome = clickOutcome(
      { kind: "group", groupId: "zone" },
      design(),
      EMPTY_SELECTION,
      false,
      WORLD,
      COALESCE_KEY,
      NOBODY_HOLDS,
    );

    expect(outcome.selection).toEqual(selectGroup("zone"));
    expect(outcome.gesture?.kind).toBe("move");
    expect(
      outcome.gesture && "nodeIds" in outcome.gesture ? [...outcome.gesture.nodeIds].sort() : [],
    ).toEqual(["left", "right"]);
  });

  it("starts no gesture with no ground point to anchor it", () => {
    const outcome = clickOutcome(
      { kind: "group", groupId: "zone" },
      design(),
      EMPTY_SELECTION,
      false,
      null,
      COALESCE_KEY,
      NOBODY_HOLDS,
    );

    expect(outcome.selection).toEqual(selectGroup("zone"));
    expect(outcome.gesture).toBeUndefined();
  });

  it("still selects a group id the design no longer has, but starts no drag", () => {
    // A selection outlives what it names, the same reasoning `deleteSelection`
    // filters against — here there is nothing to filter against yet, so the
    // selection is set and the (empty) drag is simply skipped.
    const outcome = clickOutcome(
      { kind: "group", groupId: "ghost" },
      design(),
      EMPTY_SELECTION,
      false,
      WORLD,
      COALESCE_KEY,
      NOBODY_HOLDS,
    );

    expect(outcome.selection).toEqual(selectGroup("ghost"));
    expect(outcome.gesture).toBeUndefined();
  });

  /**
   * One held member and the whole group stays put — dragging the rest would
   * take the group's shape apart to honour a lock. Selecting it still works:
   * it is the NODES that are held, and renaming touches none of them.
   */
  it("selects a group whose member somebody else holds, but starts no drag", () => {
    const outcome = clickOutcome(
      { kind: "group", groupId: "zone" },
      design(),
      EMPTY_SELECTION,
      false,
      WORLD,
      COALESCE_KEY,
      new Set(["right"]),
    );

    expect(outcome.selection).toEqual(selectGroup("zone"));
    expect(outcome.gesture).toBeUndefined();
  });
});

/**
 * The lock is the selection (`docs/MILESTONE-17.md`, step 5), so a held node is
 * one you cannot pick up. The SELECTION returned is deliberately ungated —
 * dropping the node is the store's job, and dropping it there is what raises
 * the sentence naming who has it. What must not survive is the GESTURE: a drag
 * over a node that cannot move would dispatch a refusal per frame.
 */
describe("clickOutcome — a node somebody else is holding", () => {
  it("starts no drag on it", () => {
    const outcome = clickOutcome(
      { kind: "node", nodeId: "left" },
      design(),
      EMPTY_SELECTION,
      false,
      WORLD,
      COALESCE_KEY,
      new Set(["left"]),
    );

    expect(outcome.selection).toEqual(selectNodes(["left"]));
    expect(outcome.gesture).toBeUndefined();
  });

  it("leaves it behind when a multi-selection is dragged by one of the others", () => {
    const outcome = clickOutcome(
      { kind: "node", nodeId: "left" },
      design(),
      selectNodes(["left", "right"]),
      false,
      WORLD,
      COALESCE_KEY,
      new Set(["right"]),
    );

    expect(outcome.gesture && "nodeIds" in outcome.gesture ? outcome.gesture.nodeIds : []).toEqual([
      "left",
    ]);
  });
});
