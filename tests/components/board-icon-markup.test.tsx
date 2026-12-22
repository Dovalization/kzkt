import { describe, expect, it } from "vitest";

import { buildSvg, TYPE_ICON_GEOMETRY } from "@/render/type-icons";

/**
 * The board draws a component's mark from SVG markup, and Pixi refuses markup that does not
 * parse: the crest is then empty, and nothing else says so. A lucide dot that sets its own
 * `fill` once got a second one here, which is the case this guards.
 */
describe("the board's component marks", () => {
  it.each(Object.entries(TYPE_ICON_GEOMETRY))("draws %s from markup that parses", (name, node) => {
    const markup = buildSvg(name, node, 0xffffff, 2);
    const parsed = new DOMParser().parseFromString(markup, "image/svg+xml");

    expect(parsed.getElementsByTagName("parsererror")).toHaveLength(0);
  });
});
