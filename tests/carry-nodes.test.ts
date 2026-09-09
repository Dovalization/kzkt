import { describe, expect, it } from "vitest";

import { GRID_STEP, SNAP_STEPS, snapPoint } from "@/board/grid";
import { carriedTo } from "@/board/interaction/carry-nodes";

import type { Point } from "@/board/projection";

/**
 * Where a carried selection lands.
 *
 * The property under test is that a selection keeps its SHAPE, which is what a
 * per-frame snapped delta destroyed: two cards at different phases converged,
 * half a card width at the coarsest step, from a gesture that said "move these
 * together".
 */

const COARSE = SNAP_STEPS[SNAP_STEPS.length - 1] ?? GRID_STEP;
const carry = (origins: Record<string, Point>, grabbed: string) => ({
  origins: new Map(Object.entries(origins)),
  grabbed,
});

/** The offset between two landed cards, or a failure that names itself. */
const offsetIn = (landed: ReadonlyMap<string, Point>, from: string, to: string): Point => {
  const [one, other] = [landed.get(from), landed.get(to)];
  if (!one || !other) throw new Error(`both ${from} and ${to} should have landed`);

  return { x: other.x - one.x, y: other.y - one.y };
};

describe("a carried selection keeps its shape", () => {
  it("preserves every relative offset, even off-phase and at the coarsest step", () => {
    /*
     * `b` sits at a position no snap step lands on. Under a per-frame snapped
     * delta it walks toward `a`; here the offset between them is whatever it was
     * once each is on the ladder, and it does not change again.
     */
    const held = carry({ a: { x: 0, y: 0 }, b: { x: 37, y: 53 } }, "a");
    const landed = carriedTo(held, { x: COARSE * 3, y: COARSE * 2 }, COARSE);

    expect(offsetIn(landed, "a", "b")).toEqual(snapPoint({ x: 37, y: 53 }, COARSE));
  });

  it("keeps the offset constant across every frame of one gesture", () => {
    const held = carry({ a: { x: 0, y: 0 }, b: { x: 37, y: 53 } }, "a");
    const offsets = [1, 4, 9, 17].map((steps) => {
      return offsetIn(carriedTo(held, { x: GRID_STEP * steps, y: 0 }, GRID_STEP), "a", "b").x;
    });

    expect(new Set(offsets).size).toBe(1);
  });

  it("puts every card on the ladder", () => {
    const held = carry({ a: { x: 7, y: 11 }, b: { x: 37, y: 53 } }, "a");
    const landed = carriedTo(held, { x: GRID_STEP * 5, y: GRID_STEP }, GRID_STEP);

    for (const point of landed.values()) {
      expect(point).toEqual(snapPoint(point, GRID_STEP));
    }
  });
});

describe("what a carry does not do", () => {
  it("lands nothing at all until the GRABBED card crosses a cell", () => {
    /*
     * The trap this rule leaves. At a zero snapped delta the formula still reads
     * `snapPoint(origin)`, so a nudge that crosses nothing would normalise a
     * selection without moving it — and the caller skips only cards already
     * where they are, so it would dispatch a move nobody asked for.
     *
     * "Crosses a cell" rather than "travels half a step", because the threshold
     * depends on where in its cell the grabbed card started. At x 7 the boundary
     * is 5 units away and at x 0 it is 12, which is the same arithmetic the
     * per-frame drag has always used — the change here is only that the travel
     * is measured from the grab.
     */
    const held = carry({ a: { x: 7, y: 11 }, b: { x: 37, y: 53 } }, "a");

    expect(carriedTo(held, { x: 0, y: 0 }, GRID_STEP).size).toBe(0);
    expect(carriedTo(held, { x: 4, y: 0 }, GRID_STEP).size).toBe(0);
    expect(carriedTo(held, { x: GRID_STEP, y: 0 }, GRID_STEP).size).toBe(2);
  });

  it("says nothing when the grabbed card is not among the carried", () => {
    expect(carriedTo(carry({ a: { x: 0, y: 0 } }, "ghost"), { x: 99, y: 0 }, GRID_STEP).size).toBe(
      0,
    );
  });

  it("measures travel from the GRAB, so re-asking the same travel is idempotent", () => {
    // The caller keeps its anchor at the grab rather than walking it forward,
    // which is what stops a slow drag losing steps to rounding.
    const held = carry({ a: { x: 0, y: 0 } }, "a");
    const once = carriedTo(held, { x: GRID_STEP * 2, y: 0 }, GRID_STEP);
    const again = carriedTo(held, { x: GRID_STEP * 2, y: 0 }, GRID_STEP);

    expect(once).toEqual(again);
  });
});
