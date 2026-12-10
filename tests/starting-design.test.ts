import { loadScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { startingDesign } from "@/components/designs/starting-design";
import { toFileName } from "@/git-provider/design-path";

const starter = loadScenarioRegistry().get("checkout.fan-out");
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
      random: () => 0,
      newId: ids(),
    });

    expect(started.name).toMatch(/^[a-z]+-[a-z]+$/);
    expect(toFileName(started.design.title)).toBe(started.name);
    expect(started.workload.segments.length).toBeGreaterThan(0);
  });
});

describe("a design from a starter", () => {
  const slug = toFileName(starter.title);

  it("keeps the starter's title and workload, is named by its slug, and has no scenario", () => {
    const started = startingDesign({
      starter,
      isTaken: () => false,
      random: () => 0,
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
      random: () => 0,
      newId: ids(),
    });

    expect(started.name).toBe(`${slug}-2`);
    expect(started.design.title).toBe(`${starter.title} 2`);
    expect(toFileName(started.design.title)).toBe(started.name);
  });
});
