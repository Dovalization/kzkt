/**
 * @vitest-environment jsdom
 *
 * The `dom` project matches `tests/components/**` only, and this is not a
 * component -- it is the seam where a theme token becomes a colour Pixi can
 * draw, which needs a document to read the cascade from.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { forgetThemeColours, themeColour } from "@/render/theme";

/**
 * The board's colours come from the stylesheet now, so this is the seam where a
 * theme token becomes something Pixi can draw. It replaces a second palette
 * written in integers and matched against the CSS by hand.
 */

const withTokens = (tokens: Record<string, string>) => {
  document.documentElement.style.cssText = "";
  Object.entries(tokens).forEach(([token, value]) => {
    document.documentElement.style.setProperty(`--${token}`, value);
  });
  forgetThemeColours();
};

beforeEach(() => {
  withTokens({ "canvas-label": "#dbeafe", "status-saturated": "#f87171" });
});

describe("a theme colour", () => {
  it("resolves to the integer Pixi wants", () => {
    expect(themeColour("canvas-label")).toBe(0xdbeafe);
    expect(themeColour("status-saturated")).toBe(0xf87171);
  });

  it("is read once and kept, because the draw path asks per node per frame", () => {
    expect(themeColour("canvas-label")).toBe(0xdbeafe);

    // Changed underneath a warm cache: the point is that it does NOT re-read.
    document.documentElement.style.setProperty("--canvas-label", "#000000");
    expect(themeColour("canvas-label")).toBe(0xdbeafe);

    forgetThemeColours();
    expect(themeColour("canvas-label")).toBe(0x000000);
  });

  /**
   * A token the stylesheet does not define is a theme error, not a colour. The
   * alternative is painting some default across the whole board and leaving the
   * reason three layers away — which is exactly how two palettes drifted for as
   * long as they did.
   */
  it("throws rather than guessing at a token that is not there", () => {
    expect(() => themeColour("canvas-nonesuch")).toThrow(/not defined/);
  });

  /**
   * Six digits only. Accepting `#rgb` or `rgb()` would let a value through that
   * resolves to a colour nobody chose.
   */
  it("refuses a form the theme does not use", () => {
    withTokens({ "canvas-short": "#abc", "canvas-fn": "rgb(1 2 3)" });

    expect(() => themeColour("canvas-short")).toThrow(/expected #rrggbb/);
    expect(() => themeColour("canvas-fn")).toThrow(/expected #rrggbb/);
  });
});
