import { describe, expect, it } from "vitest";

import {
  type BoardPose,
  buildHandBackMove,
  buildMove,
  buildReframedMove,
  buildRestingPose,
  getFrame,
  getRiseTrafficFactor,
  getStopTrafficFactor,
  type MoveTarget,
} from "@/components/landing/landing-director";
import { STOP } from "@/components/landing/landing-frames";

import type { BoardLight } from "@/board/light";

const DIM: BoardLight = { nodes: new Map([["orders", 0.2]]), edges: new Map(), lift: new Map() };
const LIT: BoardLight = { nodes: new Map([["orders", 1]]), edges: new Map(), lift: new Map() };
const HERO_CAMERA = { focusX: 0, focusY: 0, zoom: 0.5 };
const RUN_CAMERA = { focusX: 400, focusY: -200, zoom: 1 };

const atHero: BoardPose = buildRestingPose(HERO_CAMERA, DIM);
const toRun: MoveTarget = {
  toCamera: RUN_CAMERA,
  toLight: LIT,
  toTrafficFactor: 5,
  toBarOffsetUnits: 0,
  toHeaderShare: 1,
};
const buildRunMove = (overrides: Partial<Parameters<typeof buildMove>[0]> = {}) =>
  buildMove({
    stopIndex: STOP.run,
    fromStopIndex: STOP.hero,
    nowMs: 1000,
    from: atHero,
    target: toRun,
    isReduced: false,
    ...overrides,
  });

describe("a move to a stop", () => {
  it("lands at once on the first move of the page, so a reload shows the stop and not a flight", () => {
    const move = buildRunMove({ fromStopIndex: undefined });
    expect(getFrame(move, 1000).camera).toEqual(RUN_CAMERA);
  });

  it("lands at once with reduced motion", () => {
    const move = buildRunMove({ isReduced: true });
    const frame = getFrame(move, 1000);
    expect(frame.camera).toEqual(RUN_CAMERA);
    expect(frame.trafficFactor).toBe(5);
    expect(frame.isTextDue).toBe(true);
  });

  it("starts where the board stands and ends on the stop's camera", () => {
    const move = buildRunMove();
    expect(getFrame(move, 1000).camera).toEqual(HERO_CAMERA);
    expect(getFrame(move, 1000 + move.durationMs).camera).toEqual(RUN_CAMERA);
  });

  it("goes back quicker than it goes forward", () => {
    const forward = buildRunMove();
    const back = buildMove({
      stopIndex: STOP.hero,
      fromStopIndex: STOP.run,
      nowMs: 0,
      from: atHero,
      target: toRun,
      isReduced: false,
    });
    expect(back.isBack).toBe(true);
    expect(back.durationMs).toBeLessThan(forward.durationMs);
  });

  it("raises the traffic in half steps on the way, each one a solve", () => {
    const move = buildRunMove();
    const steps = Array.from({ length: 50 }, (_, index) =>
      getFrame(move, 1000 + (move.durationMs * index) / 49),
    ).map((frame) => frame.trafficFactor);
    steps.forEach((step) => expect((step * 2) % 1).toBe(0));
    expect(steps[0]).toBe(1);
    expect(steps.at(-1)).toBe(5);
  });

  it("brings the text after the camera is mostly there, and the third stop later still", () => {
    const run = buildRunMove();
    const fix = buildRunMove({ stopIndex: STOP.fix, fromStopIndex: STOP.close });
    const isDueAt = (move: typeof run, share: number) =>
      getFrame(move, move.startedAtMs + move.durationMs * share).isTextDue;
    expect(isDueAt(run, 0.4)).toBe(false);
    expect(isDueAt(run, 0.6)).toBe(true);
    expect(isDueAt(fix, 0.6)).toBe(false);
    expect(isDueAt(fix, 0.8)).toBe(true);
  });

  it("tells the board no light at the hero once it has landed, so every card is lit", () => {
    const toHero = buildMove({
      stopIndex: STOP.hero,
      fromStopIndex: STOP.run,
      nowMs: 0,
      from: atHero,
      target: { ...toRun, toLight: LIT },
      isReduced: false,
    });
    expect(getFrame(toHero, toHero.durationMs / 2).toldLight).toBeDefined();
    expect(getFrame(toHero, toHero.durationMs).toldLight).toBeUndefined();
  });

  it("darkens the board only at the end of the way out, and the ending's text waits for it", () => {
    const wayOut = buildRunMove({ stopIndex: STOP.end, fromStopIndex: STOP.fix });
    const at = (share: number) => getFrame(wayOut, wayOut.startedAtMs + wayOut.durationMs * share);
    expect(at(0.5).boardOpacityShare).toBe(1);
    expect(at(1).boardOpacityShare).toBe(0);
    expect(at(0.99).isTextDue).toBe(false);
    expect(at(1).isTextDue).toBe(true);
  });

  it("lights the board again on the way back from the ending", () => {
    const back = buildMove({
      stopIndex: STOP.fix,
      fromStopIndex: STOP.end,
      nowMs: 0,
      from: { ...atHero, boardOpacityShare: 0 },
      target: toRun,
      isReduced: false,
    });
    expect(getFrame(back, 0).boardOpacityShare).toBe(0);
    expect(getFrame(back, back.durationMs).boardOpacityShare).toBe(1);
  });
});

describe("the logo's way to the header", () => {
  it("goes on the camera's clock and easing, so the two arrive together", () => {
    const move = buildRunMove();
    [0, 0.25, 0.5, 0.75, 1].forEach((share) => {
      const frame = getFrame(move, move.startedAtMs + move.durationMs * share);
      const cameraShare =
        (frame.camera.focusX - HERO_CAMERA.focusX) / (RUN_CAMERA.focusX - HERO_CAMERA.focusX);
      expect(frame.headerShare).toBeCloseTo(cameraShare, 9);
    });
  });

  it("turns back from wherever it is when the page goes back to the hero mid-move", () => {
    const forward = buildRunMove();
    const midway = getFrame(forward, forward.startedAtMs + forward.durationMs * 0.4);
    const back = buildMove({
      stopIndex: STOP.hero,
      fromStopIndex: STOP.run,
      nowMs: 2000,
      from: { ...midway, boardOpacityShare: 1 },
      target: { ...toRun, toCamera: HERO_CAMERA, toHeaderShare: 0 },
      isReduced: false,
    });
    expect(getFrame(back, 2000).headerShare).toBeCloseTo(midway.headerShare, 9);
    expect(getFrame(back, 2000 + back.durationMs).headerShare).toBe(0);
  });

  it("jumps with reduced motion, so the header is there from the first stop on", () => {
    const move = buildRunMove({ isReduced: true });
    expect(getFrame(move, move.startedAtMs).headerShare).toBe(1);
  });
});

describe("the same stop, framed again", () => {
  it("cuts to the new frame on a resize", () => {
    const move = buildRunMove();
    const resized = buildReframedMove({
      move,
      target: { ...toRun, toCamera: { ...RUN_CAMERA, zoom: 0.8 } },
      isNewStory: false,
      nowMs: 1100,
      from: atHero,
    });
    expect(getFrame(resized, 1100).camera.zoom).toBe(0.8);
  });

  it("moves on from where the board stands when the story's answer comes", () => {
    const move = buildRunMove();
    const standing = { ...atHero, camera: { ...HERO_CAMERA, focusX: 120 } };
    const answered = buildReframedMove({
      move,
      target: { ...toRun, toTrafficFactor: 4 },
      isNewStory: true,
      nowMs: 1300,
      from: standing,
    });
    expect(getFrame(answered, 1300).camera.focusX).toBe(120);
    expect(getFrame(answered, 1300 + answered.durationMs).trafficFactor).toBe(4);
  });
});

describe("the board taken over from the opening", () => {
  it("mixes from the opening's last light and traffic to the hero's own", () => {
    const atRest = buildMove({
      stopIndex: STOP.hero,
      fromStopIndex: undefined,
      nowMs: 0,
      from: atHero,
      target: { ...toRun, toCamera: HERO_CAMERA, toTrafficFactor: 1 },
      isReduced: false,
    });
    const handed = buildHandBackMove(atRest, { light: DIM, trafficFactor: 3 }, 5000);
    expect(getFrame(handed, 5000).trafficFactor).toBe(3);
    expect(getFrame(handed, 5000).camera).toEqual(HERO_CAMERA);
    expect(getFrame(handed, 5000 + handed.durationMs).trafficFactor).toBe(1);
  });

  it("keeps a move under way and only changes where its light and traffic start", () => {
    const move = buildRunMove();
    const handed = buildHandBackMove(move, { light: DIM, trafficFactor: 3 }, 1100);
    expect(handed.startedAtMs).toBe(move.startedAtMs);
    expect(handed.fromTrafficFactor).toBe(3);
  });
});

describe("the traffic", () => {
  it("is calm at the hero and the story's at every other stop", () => {
    expect(getStopTrafficFactor(STOP.hero, 5)).toBe(1);
    expect(getStopTrafficFactor(STOP.close, 5)).toBe(5);
    expect(getStopTrafficFactor(STOP.close, undefined)).toBe(1);
  });

  it("rises once to the story's traffic and comes back after the opening", () => {
    const at = (nowMs: number) => getRiseTrafficFactor(0, nowMs, 5);
    expect(at(0).trafficFactor).toBe(1);
    expect(at(2500).trafficFactor).toBe(5);
    expect(at(5000)).toEqual({ trafficFactor: 1, isDone: true });
    expect(at(4000).isDone).toBe(false);
  });
});
