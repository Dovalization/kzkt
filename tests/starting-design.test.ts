import { createStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { buildImportedDesign, startingDesign } from "@/components/designs/starting-design";
import { toFileName } from "@/git-provider/design-path";

const starter = buildScenarioRegistry().get("checkout.fan-out");
if (starter === undefined) throw new Error("the corpus should have checkout.fan-out");

const ids = (): (() => string) => {
  const state = { next: 0 };
  return () => {
    state.next += 1;
    return `node-${state.next}`;
  };
};

describe("a blank design", () => {
  it("is titled by the name it drew", () => {
    const started = startingDesign({
      starter: undefined,
      isTaken: () => false,
      drawRandom: () => 0,
      newId: ids(),
    });

    expect(started.name).toMatch(/^[a-z]+-[a-z]+$/);
    expect(toFileName(started.design.title)).toBe(started.name);
    expect(started.workload.requestClasses.length).toBeGreaterThan(0);
  });
});

describe("a design from a starter", () => {
  const slug = toFileName(starter.title);

  it("keeps the starter's title and workload, is named by its slug, and has no scenario", () => {
    const started = startingDesign({
      starter,
      isTaken: () => false,
      drawRandom: () => 0,
      newId: ids(),
    });

    expect(started.name).toBe(slug);
    expect(started.design.title).toBe(starter.title);
    expect(started.workload).toEqual(starter.workload);
    expect(started.design.scenarioId).toBeUndefined();
  });

  it("takes a number on a clash, in its name and its title alike", () => {
    const started = startingDesign({
      starter,
      isTaken: (name) => name === slug,
      drawRandom: () => 0,
      newId: ids(),
    });

    expect(started.name).toBe(`${slug}-2`);
    expect(started.design.title).toBe(`${starter.title} 2`);
    expect(toFileName(started.design.title)).toBe(started.name);
  });
});

describe("an imported design", () => {
  const imported = { ...createStarterDesign(starter), title: "Checkout" };

  it("keeps a design file's title, and is named by its slug", () => {
    const named = buildImportedDesign({
      design: imported,
      hasOwnTitle: true,
      isTaken: () => false,
      drawRandom: () => 0,
    });

    expect(named).toMatchObject({ name: "checkout", design: { title: "Checkout" } });
  });

  it("numbers a design file's name and title on a clash", () => {
    const named = buildImportedDesign({
      design: imported,
      hasOwnTitle: true,
      isTaken: (name) => name === "checkout",
      drawRandom: () => 0,
    });

    expect(named).toMatchObject({ name: "checkout-2", design: { title: "Checkout 2" } });
  });

  it.each([
    ["a manifest set", { ...imported, title: "Imported design" }, false],
    ["a design file with no title", { ...imported, title: "  " }, true],
  ])("draws a name for %s, and is titled by it", (_, design, hasOwnTitle) => {
    const named = buildImportedDesign({
      design,
      hasOwnTitle,
      isTaken: () => false,
      drawRandom: () => 0,
    });

    expect(named.name).toMatch(/^[a-z]+-[a-z]+$/);
    expect(toFileName(named.design.title)).toBe(named.name);
    expect(named.design.nodes).toBe(design.nodes);
  });
});
