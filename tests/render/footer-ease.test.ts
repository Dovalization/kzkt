import { describe, expect, it } from "vitest";

import { getFooterDrop } from "@/board/node-frame";
import { createFooterEase } from "@/render/animation/footer-ease";

const FRAME_MS = 20;

/** Steps one node's footer frame by frame, and gives back each frame's opening. */
const runFrames = (
  ease: ReturnType<typeof createFooterEase>,
  isOpen: boolean,
  frames: number,
): number[] =>
  Array.from({ length: frames }, () =>
    ease
      .step({
        deltaMs: FRAME_MS,
        open: new Set(isOpen ? ["api"] : []),
        present: ["api"],
      })
      .getOpening("api"),
  );

describe("the footer ease", () => {
  it("starts settled, so a board that loads does not animate every card", () => {
    const shut = createFooterEase();
    const open = createFooterEase();

    expect(runFrames(shut, false, 1)).toEqual([0]);
    expect(runFrames(open, true, 1)).toEqual([1]);
  });

  it("opens over 180 ms when its footer opens", () => {
    const ease = createFooterEase();
    runFrames(ease, false, 1);

    const openings = runFrames(ease, true, 9);

    expect(openings[3]).toBeGreaterThan(0);
    expect(openings[3]).toBeLessThan(1);
    expect(openings[8]).toBe(1);
  });

  it("closes over 180 ms the moment its footer shuts, with no hold of its own", () => {
    // The hold is upstream, in the set the pointer reads too — `createFooterHold`.
    const ease = createFooterEase();
    runFrames(ease, true, 1);

    const openings = runFrames(ease, false, 9);

    expect(openings[0]).toBeLessThan(1);
    expect(openings[8]).toBe(0);
  });

  it("asks for frames while it moves, and none once settled", () => {
    const ease = createFooterEase();
    const step = (isOpen: boolean) =>
      ease.step({
        deltaMs: FRAME_MS,
        open: new Set(isOpen ? ["api"] : []),
        present: ["api"],
      });

    expect(step(false).isMoving).toBe(false);
    expect(step(true).isMoving).toBe(true);
    runFrames(ease, true, 10);
    expect(step(true).isMoving).toBe(false);
    expect(step(false).isMoving).toBe(true);
  });

  it("drops the bottom by the whole footer once open, eased on the way", () => {
    const ease = createFooterEase();
    runFrames(ease, false, 1);
    const frame = ease.step({ deltaMs: 90, open: new Set(["api"]), present: ["api"] });

    expect(frame.getOpening("api")).toBeCloseTo(0.5, 9);
    expect(frame.getDrop("api")).toBeGreaterThan(getFooterDrop(0.5));
    expect(frame.getDrop("api")).toBeLessThan(getFooterDrop(1));
  });
});
