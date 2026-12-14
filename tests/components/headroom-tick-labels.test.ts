import { describe, expect, it } from "vitest";

import { shownTickLabels } from "@/components/canvas/headroom";

/** Each tick on the traffic slider says its multiplier, unless its label would cover another (A78). */
describe("the labels of the headroom ticks", () => {
  it("labels each tick that has room, from left to right", () => {
    expect(shownTickLabels([4, 1.5, 9], 16)).toEqual([1.5, 4, 9]);
  });

  it("drops a label that would cover the one before it", () => {
    expect(shownTickLabels([1.5, 2, 3.25, 3.5], 16)).toEqual([1.5, 3.5]);
  });

  it("gives two ticks at one multiplier one label", () => {
    expect(shownTickLabels([2, 2, 6], 16)).toEqual([2, 6]);
  });

  it("keeps a gap between the edges of two wide labels", () => {
    expect(shownTickLabels([6.75, 8.5], 16)).toEqual([6.75]);
  });

  it("keeps two wide labels when the track gives them room", () => {
    expect(shownTickLabels([6.75, 8.5], 8)).toEqual([6.75, 8.5]);
  });

  it("never shows two labels closer than their widths and a gap", () => {
    const factors = Array.from({ length: 60 }, (_, index) => 1 + index * 0.25);
    const shown = shownTickLabels(factors, 16);
    const gapsPx = shown.slice(1).map((factor, index) => {
      const previous = shown[index] ?? factor;
      const halfWidthsPx = ((`${previous}×`.length + `${factor}×`.length) * 7.2) / 2;
      return ((factor - previous) / 16) * 352 - halfWidthsPx;
    });

    expect(Math.min(...gapsPx)).toBeGreaterThan(7.99);
  });
});
