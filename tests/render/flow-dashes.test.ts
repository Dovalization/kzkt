import { describe, expect, it } from "vitest";

import { strokeFlowDashes } from "@/render/flow-dashes";

import type { Point } from "@/board/projection";
import type { Graphics } from "pixi.js";

interface RecordedCall {
  kind: "moveTo" | "lineTo" | "stroke";
  point?: Point;
}

const recordGraphics = () => {
  const calls: RecordedCall[] = [];
  const graphics = {
    moveTo: (x: number, y: number) => {
      calls.push({ kind: "moveTo", point: { x, y } });
      return graphics;
    },
    lineTo: (x: number, y: number) => {
      calls.push({ kind: "lineTo", point: { x, y } });
      return graphics;
    },
    stroke: () => {
      calls.push({ kind: "stroke" });
      return graphics;
    },
  };
  return { calls, graphics: graphics as unknown as Graphics };
};

const style = { dashOffsetPx: 0, colour: 0, widthPx: 1 };

const countDashes = (calls: readonly RecordedCall[]): number =>
  calls.filter((call) => call.kind === "stroke").length;

describe("strokeFlowDashes", () => {
  it("draws a dash on a straight path as one line from its head to its tail", () => {
    const { calls, graphics } = recordGraphics();

    strokeFlowDashes(
      graphics,
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      {
        ...style,
        pattern: { length: 10, gap: 90 },
      },
    );

    expect(calls).toEqual([
      { kind: "moveTo", point: { x: 0, y: 0 } },
      { kind: "lineTo", point: { x: 10, y: 0 } },
      { kind: "stroke" },
    ]);
  });

  it("carries a dash through a corner instead of cutting across it", () => {
    const { calls, graphics } = recordGraphics();

    strokeFlowDashes(
      graphics,
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      { ...style, pattern: { length: 14, gap: 100 } },
    );

    expect(calls).toEqual([
      { kind: "moveTo", point: { x: 0, y: 0 } },
      { kind: "lineTo", point: { x: 10, y: 0 } },
      { kind: "lineTo", point: { x: 10, y: 4 } },
      { kind: "stroke" },
    ]);
  });

  it("leaves a stub at the end of an open path and none at the join of a closed one", () => {
    const squareOfPerimeterOneHundredAndFour = [
      { x: 0, y: 0 },
      { x: 26, y: 0 },
      { x: 26, y: 26 },
      { x: 0, y: 26 },
      { x: 0, y: 0 },
    ];
    const pattern = { length: 6, gap: 4 };
    const open = recordGraphics();
    const closed = recordGraphics();

    strokeFlowDashes(open.graphics, squareOfPerimeterOneHundredAndFour, { ...style, pattern });
    strokeFlowDashes(closed.graphics, squareOfPerimeterOneHundredAndFour, {
      ...style,
      pattern,
      isClosed: true,
    });

    expect(countDashes(open.calls)).toBe(11);
    expect(countDashes(closed.calls)).toBe(10);
  });
});

describe("strokeFlowDashes on a wide line", () => {
  it("spaces its dashes wider with the line, so their round caps leave a gap", () => {
    const straightPath = [
      { x: 0, y: 50 },
      { x: 1200, y: 50 },
    ];
    const narrow = recordGraphics();
    const fourTimesTheSpacedWidth = recordGraphics();

    strokeFlowDashes(narrow.graphics, straightPath, style);
    strokeFlowDashes(fourTimesTheSpacedWidth.graphics, straightPath, { ...style, widthPx: 21.6 });

    expect(countDashes(narrow.calls)).toBe(100);
    expect(countDashes(fourTimesTheSpacedWidth.calls)).toBe(25);
  });
});
