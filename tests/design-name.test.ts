import { describe, expect, it } from "vitest";

import { DESIGN_NAME_WORDS, drawDesignName, titleFromName } from "@/design/design-name";
import { toFileName } from "@/git-provider/design-path";

const { adjectives, nouns } = DESIGN_NAME_WORDS;
const everyPair = adjectives.flatMap((adjective) => nouns.map((noun) => `${adjective}-${noun}`));

/** The same sequence every run, so a draw is reproducible. */
const sequence = (...values: number[]): (() => number) => {
  const state = { index: 0 };
  return () => {
    const value = values[state.index % values.length] ?? 0;
    state.index += 1;
    return value;
  };
};

describe("the words", () => {
  it.each([
    ["adjective", adjectives],
    ["noun", nouns],
  ])("each %s is one lower-case word of 3 to 12 letters, listed once", (_, words) => {
    for (const word of words) expect(word).toMatch(/^[a-z]{3,12}$/);
    expect(new Set(words).size).toBe(words.length);
  });

  it("has no word that is both an adjective and a noun", () => {
    const shared = adjectives.filter((adjective) =>
      (nouns as readonly string[]).includes(adjective),
    );
    expect(shared).toEqual([]);
  });

  it("keeps the longest name to 24 characters, which the header was checked at", () => {
    const longest = Math.max(...everyPair.map((pair) => pair.length));
    expect(longest).toBeLessThanOrEqual(24);
  });
});

describe("a name and its title", () => {
  it("titles a name in sentence case", () => {
    expect(titleFromName("frosty-mitten")).toBe("Frosty mitten");
    expect(titleFromName("frosty-mitten-2")).toBe("Frosty mitten 2");
  });

  it("gives back the same name from the title, for every pair, with and without a number", () => {
    const disagree = everyPair.filter(
      (pair) =>
        toFileName(titleFromName(pair)) !== pair ||
        toFileName(titleFromName(`${pair}-2`)) !== `${pair}-2`,
    );
    expect(disagree).toEqual([]);
  });
});

describe("drawing a name", () => {
  it("draws an adjective and a noun from the lists", () => {
    expect(drawDesignName(sequence(0, 0), () => false)).toBe(`${adjectives[0]}-${nouns[0]}`);
    expect(drawDesignName(sequence(0.9999, 0.9999), () => false)).toBe(
      `${adjectives.at(-1)}-${nouns.at(-1)}`,
    );
  });

  it("draws again when a name is taken", () => {
    const first = `${adjectives[0]}-${nouns[0]}`;
    const name = drawDesignName(sequence(0, 0, 0.5, 0.5), (candidate) => candidate === first);

    expect(name).not.toBe(first);
    expect(everyPair).toContain(name);
  });

  it("takes a number when every draw is taken", () => {
    const only = `${adjectives[0]}-${nouns[0]}`;
    const taken = new Set([only, `${only}-2`]);

    expect(drawDesignName(sequence(0), (candidate) => taken.has(candidate))).toBe(`${only}-3`);
  });
});
