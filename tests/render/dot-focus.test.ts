import { describe, expect, it } from "vitest";

import { createDotFocus } from "@/render/animation/dot-focus";

import type { EdgeSide } from "kzkt/design/design";

const candidates: readonly { side: EdgeSide; point: { x: number; y: number } }[] = [
  { side: "top", point: { x: 0, y: 0 } },
  { side: "right", point: { x: 1, y: 0 } },
  { side: "bottom", point: { x: 2, y: 0 } },
];

const FRAME_MS = 16;

const hoverFor = (
  dotFocus: ReturnType<typeof createDotFocus>,
  side: EdgeSide | undefined,
  frames: number,
): void => {
  Array.from({ length: frames }).forEach(() => {
    dotFocus.step({
      deltaMs: FRAME_MS,
      hoveredPort: side ? { nodeId: "card", side } : undefined,
      toCandidates: () => candidates,
      offering: new Set(["card"]),
      present: ["card"],
    });
  });
};

describe("the dot the glyph rides", () => {
  it("is the dot the pointer addresses once it starts to come forward", () => {
    const dotFocus = createDotFocus();
    hoverFor(dotFocus, "top", 10);
    expect(dotFocus.getFocusedSlot()?.slot).toBe(0);

    hoverFor(dotFocus, "bottom", 1);

    expect(dotFocus.getFocusedSlot()?.slot).toBe(2);
  });

  it("does not stay on a lower index that is still receding while the next dot rises", () => {
    const dotFocus = createDotFocus();
    hoverFor(dotFocus, "right", 10);
    hoverFor(dotFocus, "bottom", 2);

    const focusedSlot = dotFocus.getFocusedSlot();

    expect(focusedSlot?.slot).toBe(2);
    expect(focusedSlot?.focus).toBeGreaterThan(0.01);
  });

  it("follows the dot that is still receding once the pointer has left", () => {
    const dotFocus = createDotFocus();
    hoverFor(dotFocus, "right", 10);
    hoverFor(dotFocus, undefined, 2);

    expect(dotFocus.getFocusedSlot()?.slot).toBe(1);
  });

  it("is nothing once every dot is home", () => {
    const dotFocus = createDotFocus();
    hoverFor(dotFocus, "right", 10);
    hoverFor(dotFocus, undefined, 20);

    expect(dotFocus.getFocusedSlot()).toBeUndefined();
  });
});
