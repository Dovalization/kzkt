import { describe, expect, it } from "vitest";

import { sceneHref } from "@/app/scenes";

describe("the addresses of a design with no account", () => {
  it("starts a blank design at /designs/new", () => {
    expect(sceneHref.newDesign()).toBe("/designs/new");
  });

  it("names the starter in the query, encoded", () => {
    expect(sceneHref.newDesign("checkout.fan-out")).toBe("/designs/new?starter=checkout.fan-out");
    expect(sceneHref.newDesign("a b&c")).toBe("/designs/new?starter=a%20b%26c");
  });

  it("keeps a visitor's designs under /designs/unsaved", () => {
    expect(sceneHref.unsavedDesigns()).toBe("/designs/unsaved");
    expect(sceneHref.unsavedDesign("brave-otter")).toBe("/designs/unsaved/brave-otter");
  });
});
