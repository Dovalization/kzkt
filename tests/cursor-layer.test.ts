import { describe, expect, it } from "vitest";

import { interpolatedAt } from "@/render/cursor-layer";
import { CURSOR_COLOURS, cursorColourFor } from "@/shared/lib/colours";

/**
 * The smoothing, and the colour that has to agree with the roster.
 *
 * Both are pure and both are invisible in a screenshot: a tween that overshoots
 * or never settles looks like a rendering bug, and a colour function that is not
 * stable puts someone's avatar in one colour and their pointer in another.
 * `renderCursors` itself needs a WebGL context and is left to the two-session
 * verification in step 6.
 */

const tween = (fromX: number, toX: number, startedAt = 0) => ({
  // The `Text` is never touched by `interpolatedAt`, and building a real one
  // needs Pixi — so the shape is satisfied rather than constructed.
  label: undefined as never,
  from: { x: fromX, y: 0 },
  to: { x: toX, y: 0 },
  startedAt,
});

describe("interpolatedAt", () => {
  it("starts where it started and ends where it was going", () => {
    const cursor = tween(0, 100);

    expect(interpolatedAt(cursor, 0).x).toBe(0);
    expect(interpolatedAt(cursor, 200).x).toBe(100);
  });

  it("is halfway across at half the travel time", () => {
    expect(interpolatedAt(tween(0, 100), 100).x).toBe(50);
  });

  /**
   * The one that matters: a cursor whose owner stopped moving must SETTLE. An
   * unclamped tween keeps extrapolating, so the pointer sails past the last
   * known position and away across the board.
   */
  it("stops at its target rather than overshooting it", () => {
    const cursor = tween(0, 100);

    expect(interpolatedAt(cursor, 1_000).x).toBe(100);
    expect(interpolatedAt(cursor, 60_000).x).toBe(100);
  });

  /** A frame can be delivered with a timestamp before the tween was armed. */
  it("does not run backwards before it began", () => {
    expect(interpolatedAt(tween(0, 100, 500), 0).x).toBe(0);
  });

  it("carries both axes", () => {
    const cursor = { ...tween(0, 10), from: { x: 0, y: 40 }, to: { x: 10, y: 60 } };

    expect(interpolatedAt(cursor, 100)).toEqual({ x: 5, y: 50 });
  });
});

describe("cursorColourFor", () => {
  it("gives the same connection the same colour every time", () => {
    const first = cursorColourFor("connection-abc");

    expect(cursorColourFor("connection-abc")).toBe(first);
    expect(CURSOR_COLOURS).toContain(first);
  });

  /** Two tabs are two cursors, and telling them apart is the whole point. */
  it("can tell two connections apart", () => {
    const colours = new Set(
      ["conn-a", "conn-b", "conn-c", "conn-d", "conn-e"].map(cursorColourFor),
    );

    expect(colours.size).toBeGreaterThan(1);
  });

  it("always answers, including for the empty string", () => {
    expect(CURSOR_COLOURS).toContain(cursorColourFor(""));
  });

  /** Real input is a UUID, so the spread is what actually matters. */
  it("spreads real connection ids across the palette", () => {
    const ids = Array.from({ length: 40 }, (_, index) => `3f2504e0-4f89-11d3-9a0c-03${index}`);
    const used = new Set(ids.map(cursorColourFor));

    expect(used.size).toBe(CURSOR_COLOURS.length);
  });
});
