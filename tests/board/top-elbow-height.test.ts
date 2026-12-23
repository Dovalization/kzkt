import { describe, expect, it } from "vitest";

import { getPlainStub, ORTHOGONAL_STUB, TOP_ELBOW_HEIGHT } from "@/board/edge-geometry";
import { buildCandidatePortPoints } from "@/board/edge-slots";
import { GRID_STEP } from "@/board/grid";
import { getFooterDrop } from "@/board/node-frame";
import { getCardBounds, getCrestRiseAt } from "@/board/node-geometry";

import type { Point } from "@/board/projection";

const position: Point = { x: 120, y: -48 };
const box = getCardBounds(position);

const topPorts = buildCandidatePortPoints(() => ({ position, component: undefined }), "card", {
  x: position.x,
  y: box.maxY + 10,
}).filter(({ side }) => side === "top");

describe("the elbow of a top end", () => {
  it("sits on the grid, above the card's top edge", () => {
    expect(TOP_ELBOW_HEIGHT % GRID_STEP).toBe(0);
    expect(TOP_ELBOW_HEIGHT).toBeGreaterThan(ORTHOGONAL_STUB);
  });

  it("is at one height for all five top slots, whatever the rise of the port", () => {
    const elbowHeights = topPorts.map(
      ({ point }) => point.y + getPlainStub("top", getCrestRiseAt(position, point.x)) - box.maxY,
    );

    expect(topPorts).toHaveLength(5);
    expect(elbowHeights.every((height) => height === TOP_ELBOW_HEIGHT)).toBe(true);
  });

  it("leaves the stubs of the other three sides as they were", () => {
    expect(getPlainStub("left")).toBe(ORTHOGONAL_STUB);
    expect(getPlainStub("right")).toBe(ORTHOGONAL_STUB);
    expect(getPlainStub("bottom")).toBe(ORTHOGONAL_STUB + getFooterDrop(1));
  });
});
