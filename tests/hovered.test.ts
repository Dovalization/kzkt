import { describe, expect, it } from "vitest";

import { type Hovered, isSameHovered } from "@/board/hovered";

const SCREEN = { minX: 0, maxX: 10, minY: 0, maxY: 10 };

describe("two hovers are the same", () => {
  it("when they are the same kind and name the same node", () => {
    expect(isSameHovered({ kind: "node", nodeId: "api" }, { kind: "node", nodeId: "api" })).toBe(
      true,
    );
  });

  it("when they are the same kind and name the same edge", () => {
    const left: Hovered = { kind: "edge", edgeId: "a-b", screen: SCREEN, panelSide: "top" };
    const right: Hovered = { kind: "edge", edgeId: "a-b", screen: SCREEN, panelSide: "top" };
    expect(isSameHovered(left, right)).toBe(true);
  });

  it("not when a node and an edge share an id string", () => {
    const node: Hovered = { kind: "node", nodeId: "api" };
    const edge: Hovered = { kind: "edge", edgeId: "api", screen: SCREEN, panelSide: "top" };
    expect(isSameHovered(node, edge)).toBe(false);
  });

  it("not when they are the same kind and name different edges", () => {
    const left: Hovered = { kind: "edge", edgeId: "a-b", screen: SCREEN, panelSide: "top" };
    const right: Hovered = { kind: "edge", edgeId: "a-c", screen: SCREEN, panelSide: "top" };
    expect(isSameHovered(left, right)).toBe(false);
  });

  it("not when one of them is nothing", () => {
    expect(isSameHovered({ kind: "node", nodeId: "api" }, undefined)).toBe(false);
    expect(isSameHovered(undefined, undefined)).toBe(true);
  });
});
