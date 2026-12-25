import { describe, expect, it } from "vitest";

import {
  createFlowPhases,
  FLOW_DASH,
  FLOW_DASH_WIDTH_RATIO,
  FLOW_SPEED_PX_PER_S,
  getFlowPeriodPx,
  PLAIN_EDGE_WIDTH_UNITS,
  strokeFlowDashes,
} from "@/render/flow-dashes";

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

const style = { colour: 0, widthPx: 1 };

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

  it("draws only the dashes that reach the screen, when it knows the screen", () => {
    const pathAcrossAndPast = [
      { x: -1000, y: 50 },
      { x: 1100, y: 50 },
    ];
    const pattern = { length: 10, gap: 90 };
    const everywhere = recordGraphics();
    const onScreen = recordGraphics();

    strokeFlowDashes(everywhere.graphics, pathAcrossAndPast, { ...style, pattern });
    strokeFlowDashes(onScreen.graphics, pathAcrossAndPast, {
      ...style,
      pattern,
      visibleArea: { width: 50, height: 100 },
    });

    expect(countDashes(everywhere.calls)).toBe(21);
    expect(countDashes(onScreen.calls)).toBe(1);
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

describe("the flow while the camera zooms", () => {
  const PATH_LENGTH_WORLD = 600;
  const WIDTH_WORLD = 8;
  const FRAME_SECONDS = 1 / 60;

  /** Where each dash of the frame starts, in world units, so that the zoom itself moves nothing. */
  const getDashHeads = (zoom: number, phaseShare: number): number[] => {
    const { calls, graphics } = recordGraphics();
    const path = [
      { x: 0, y: 0 },
      { x: PATH_LENGTH_WORLD * zoom, y: 0 },
    ];
    strokeFlowDashes(graphics, path, { colour: 0, widthPx: WIDTH_WORLD * zoom, phaseShare });
    return calls
      .filter((call) => call.kind === "moveTo")
      .map((call) => (call.point?.x ?? 0) / zoom);
  };

  it.each([
    ["in", 1.02],
    ["out", 1 / 1.02],
  ])("moves each dash with the flow, on a page that is 20 s old, zooming %s", (_, zoomStep) => {
    const phases = createFlowPhases();
    const frames = Array.from({ length: 30 }, (_value, frame) => {
      const zoom = 1.5 * zoomStep ** frame;
      const periodPx = getFlowPeriodPx(WIDTH_WORLD * zoom);
      const phase = phases.advance("edge", 20 + frame * FRAME_SECONDS, periodPx);
      return { zoom, heads: getDashHeads(zoom, phase) };
    });

    frames.slice(1).forEach(({ zoom, heads }, index) => {
      // The dash at the start is cut there, and the last one may leave the path.
      const before = (frames[index]?.heads ?? []).filter(
        (head) => head > 0 && head < PATH_LENGTH_WORLD - 50,
      );
      const steps = before.map((head) =>
        heads
          .map((next) => next - head)
          .reduce((nearest, step) => (Math.abs(step) < Math.abs(nearest) ? step : nearest)),
      );

      expect(steps.length).toBeGreaterThan(5);
      steps.forEach((step) => {
        expect(step).toBeCloseTo((FLOW_SPEED_PX_PER_S * FRAME_SECONDS) / zoom);
      });
    });
  });

  it("draws an edge of the plain width with the pattern of the legend", () => {
    expect(getFlowPeriodPx(PLAIN_EDGE_WIDTH_UNITS * FLOW_DASH_WIDTH_RATIO)).toBe(
      FLOW_DASH.length + FLOW_DASH.gap,
    );
  });
});
