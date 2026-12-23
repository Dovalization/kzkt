import { buildStarterDesign } from "kzkt/design/new-design";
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
  it("has a client and a rate above zero before anything is set (D1.2)", () => {
    const started = startingDesign({
      starter: undefined,
      isTaken: () => false,
      drawRandom: () => 0,
      newId: ids(),
    });

    expect(started.design.nodes.map((node) => node.componentId)).toEqual(["client"]);
    expect(started.workload.rps).toBeGreaterThan(0);
  });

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
  const start = (isTaken: (name: string) => boolean = () => false, drawRandom = () => 0) =>
    startingDesign({ starter, isTaken, drawRandom, newId: ids() });

  it("is named and titled by a drawn name, like a blank design, and never by the starter's title", () => {
    const started = start();

    expect(started.name).toMatch(/^[a-z]+-[a-z]+$/);
    expect(started.name).not.toBe(toFileName(starter.title));
    expect(started.design.title).not.toBe(starter.title);
    expect(toFileName(started.design.title)).toBe(started.name);
  });

  it("draws the same name for a starter as for a blank design from the same dice", () => {
    const blank = startingDesign({
      starter: undefined,
      isTaken: () => false,
      drawRandom: () => 0.3,
      newId: ids(),
    });

    expect(
      start(
        () => false,
        () => 0.3,
      ).name,
    ).toBe(blank.name);
  });

  it("holds the starter's title as its description, and nothing else of the brief", () => {
    const started = start();

    expect(started.design.meta).toEqual({ description: starter.title });
  });

  it("keeps the starter's workload and nodes, and has no scenario", () => {
    const started = start();

    expect(started.workload).toEqual(starter.workload);
    expect(started.design.nodes).toEqual(buildStarterDesign(starter).nodes);
    expect(started.design.scenarioId).toBeUndefined();
  });

  it("draws past a taken name, as a blank design does", () => {
    const first = start().name;
    const second = start((name) => name === first).name;

    expect(second).not.toBe(first);
    expect(second.startsWith(first)).toBe(true);
  });
});

describe("an imported design", () => {
  const imported = { ...buildStarterDesign(starter), title: "Checkout" };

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
