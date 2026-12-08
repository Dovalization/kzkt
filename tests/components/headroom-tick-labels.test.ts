import { describe, expect, it } from "vitest";

import { shownTickLabels } from "@/components/canvas/headroom";

/** Each tick on the traffic slider says its multiplier, unless its label would cover another (A78). */
describe("the labels of the headroom ticks", () => {
  it("labels each tick that has room, from left to right", () => {
    expect(shownTickLabels([4, 1.5, 9], 16)).toEqual([1.5, 4, 9]);
  });

  it("drops a label that would cover the one before it", () => {
    expect(shownTickLabels([1.5, 2, 3.25, 3.5], 16)).toEqual([1.5, 3.25]);
  });

  it("gives two ticks at one multiplier one label", () => {
    expect(shownTickLabels([2, 2, 6], 16)).toEqual([2, 6]);
  });
});
