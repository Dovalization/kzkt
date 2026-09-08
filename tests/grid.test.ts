import { describe, expect, it } from "vitest";

import { SNAP_STEPS, snapTo, snapUp } from "@/board/grid";

/**
 * A distance on the ladder is not a coordinate on it.
 *
 * `snapTo` goes to the nearest line, which is right for where a thing sits and
 * wrong for how far apart two things must be: 223 to the nearest 96 is 192, and a
 * card put 192 from another draws over it by seven. `snapUp` only ever lengthens.
 */
describe("snapUp", () => {
  it("leaves a distance already on the ladder alone", () => {
    expect(snapUp(240, 24)).toBe(240);
    expect(snapUp(288, 96)).toBe(288);
  });

  it("only ever lengthens, onto the step", () => {
    SNAP_STEPS.forEach((step) => {
      const on = snapUp(223, step);

      expect(on).toBeGreaterThanOrEqual(223);
      expect(on % step).toBe(0);
    });
  });

  it("is not snapTo: the nearest line can be the wrong side", () => {
    expect(snapTo(223, 96)).toBe(192);
    expect(snapUp(223, 96)).toBe(288);
  });

  it("has no negative zero", () => {
    // `Math.ceil(-0.4) * 12` is -0, which YAML emits as `-0`.
    expect(Object.is(snapUp(-0.4, 12), 0)).toBe(true);
  });
});
