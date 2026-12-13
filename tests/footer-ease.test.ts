import { describe, expect, it } from "vitest";

import { getFooterDrop } from "@/board/node-frame";
import { createFooterEase } from "@/render/animation/footer-ease";

const FRAME_MS = 20;

/** Steps one node's footer frame by frame, and gives back each frame's opening. */
const runFrames = (
  ease: ReturnType<typeof createFooterEase>,
  hasBadges: boolean,
  frames: number,
): number[] =>
  Array.from({ length: frames }, () =>
    ease
      .step({
        deltaMs: FRAME_MS,
        withBadges: new Set(hasBadges ? ["api"] : []),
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

  it("opens over 180 ms when a badge appears", () => {
    const ease = createFooterEase();
    runFrames(ease, false, 1);

    const openings = runFrames(ease, true, 9);

    expect(openings[3]).toBeGreaterThan(0);
    expect(openings[3]).toBeLessThan(1);
    expect(openings[8]).toBe(1);
  });

  it("holds open for 300 ms after the last badge goes, then closes over 180 ms", () => {
    const ease = createFooterEase();
    runFrames(ease, true, 1);

    const openings = runFrames(ease, false, 30);

    expect(openings.slice(0, 14).every((opening) => opening === 1)).toBe(true);
    expect(openings[20]).toBeGreaterThan(0);
    expect(openings[20]).toBeLessThan(1);
    expect(openings[29]).toBe(0);
  });

  it("does not close when a badge comes back within the hold", () => {
    const ease = createFooterEase();
    runFrames(ease, true, 1);
    runFrames(ease, false, 10);

    expect(runFrames(ease, true, 1)).toEqual([1]);
  });

  it("asks for frames while it moves or holds, and none once settled", () => {
    const ease = createFooterEase();
    const step = (hasBadges: boolean) =>
      ease.step({
        deltaMs: FRAME_MS,
        withBadges: new Set(hasBadges ? ["api"] : []),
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
    const frame = ease.step({ deltaMs: 90, withBadges: new Set(["api"]), present: ["api"] });

    expect(frame.getOpening("api")).toBeCloseTo(0.5, 9);
    expect(frame.getDrop("api")).toBeGreaterThan(getFooterDrop(0.5));
    expect(frame.getDrop("api")).toBeLessThan(getFooterDrop(1));
  });
});
