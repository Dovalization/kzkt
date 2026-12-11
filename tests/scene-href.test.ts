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

  it("addresses a design in this browser by its store and its name, which can nest", () => {
    expect(sceneHref.localStore("public")).toBe("/designs/local/public");
    expect(sceneHref.localDesign("ada", "systems/checkout")).toBe(
      "/designs/local/ada/systems/checkout",
    );
    expect(sceneHref.localDesign("~public", "a b")).toBe("/designs/local/~public/a%20b");
  });
});
