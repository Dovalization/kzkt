import { describe, expect, it } from "vitest";

import {
  type FlickAnswer,
  type FlickState,
  QUIET_FLICK,
  readFlick,
  type WheelReading,
} from "@/components/landing/landing-flick";

const AT_HERO: Omit<WheelReading, "atMs" | "deltaUnits"> = {
  sidewaysUnits: 0,
  stopIndex: 0,
  lastStopIndex: 4,
  isSettling: false,
};

/** Wheel events at the given times and sizes, from a quiet page; every answer in order. */
const playWheels = (
  wheels: readonly { atMs: number; deltaUnits: number }[],
  reading: Partial<WheelReading> = {},
): FlickAnswer[] => {
  const heard = { state: QUIET_FLICK as FlickState, answers: [] as FlickAnswer[] };
  wheels.forEach((wheel) => {
    const { state, answer } = readFlick(heard.state, { ...AT_HERO, ...reading, ...wheel });
    heard.state = state;
    heard.answers.push(answer);
  });
  return heard.answers;
};

/** A trackpad swipe: a few strong events, then inertia that fades, 16 ms apart. */
const buildSwipe = (startMs: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    atMs: startMs + index * 16,
    deltaUnits: Math.max(1, 60 * 0.9 ** index),
  }));

const countMoves = (answers: readonly FlickAnswer[]) =>
  answers.filter((answer) => answer.kind === "move").length;

describe("one flick is one stop", () => {
  it("moves once for a whole swipe and its inertia", () => {
    const answers = playWheels(buildSwipe(0, 90));

    expect(answers[0]).toEqual({ kind: "move", stopIndex: 1 });
    expect(countMoves(answers)).toBe(1);
  });

  it("waits until the wheel has travelled far enough", () => {
    const answers = playWheels([
      { atMs: 0, deltaUnits: 8 },
      { atMs: 16, deltaUnits: 8 },
      { atMs: 32, deltaUnits: 8 },
    ]);

    expect(answers.map((answer) => answer.kind)).toEqual(["spend", "spend", "move"]);
  });

  it("starts its sum again after a pause, so two nudges far apart do not add up", () => {
    const answers = playWheels([
      { atMs: 0, deltaUnits: 12 },
      { atMs: 1000, deltaUnits: 12 },
    ]);

    expect(countMoves(answers)).toBe(0);
  });

  it("moves again for a second swipe inside the first one's inertia, once the lock is over", () => {
    const first = buildSwipe(0, 44);
    const second = buildSwipe(704, 30);
    const answers = playWheels([...first, ...second]);

    expect(countMoves(answers)).toBe(2);
  });

  it("does not move a second stop inside the lock, even for a strong wheel", () => {
    const answers = playWheels([
      { atMs: 0, deltaUnits: 40 },
      { atMs: 300, deltaUnits: 2 },
      { atMs: 316, deltaUnits: 40 },
    ]);

    expect(countMoves(answers)).toBe(1);
  });

  it("goes back one stop for a wheel upwards", () => {
    const answers = playWheels([{ atMs: 0, deltaUnits: -40 }], { stopIndex: 2 });

    expect(answers).toEqual([{ kind: "move", stopIndex: 1 }]);
  });
});

describe("what the page leaves to the browser", () => {
  it("passes a sideways wheel, so a two-finger swipe still goes back a page", () => {
    const answers = playWheels([{ atMs: 0, deltaUnits: 3 }], { sidewaysUnits: -40 });

    expect(answers).toEqual([{ kind: "pass" }]);
  });

  it("passes a wheel down at the last stop, so the page's foot can scroll", () => {
    const answers = playWheels([{ atMs: 0, deltaUnits: 40 }], { stopIndex: 4 });

    expect(answers).toEqual([{ kind: "pass" }]);
  });
});
