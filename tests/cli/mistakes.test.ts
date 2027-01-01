import { findNearest, findNearestPart } from "kzkt/cli/mistakes";
import { describe, expect, it } from "vitest";

const COMMANDS = ["check", "diff", "solve", "explain", "fmt", "version", "help"];

describe("the word that was meant", () => {
  it.each([
    ["chek", "check"],
    ["chekc", "check"],
    ["sovle", "solve"],
    ["expalin", "explain"],
    ["hlep", "help"],
  ])("reads `%s` as `%s`", (typed, meant) => {
    expect(findNearest(typed, COMMANDS)).toBe(meant);
  });

  it("takes two changes of a character, and no more", () => {
    expect(findNearest("vers", ["version"])).toBeUndefined();
    expect(findNearest("versi", ["version"])).toBe("version");
  });

  it("takes the nearer of two words", () => {
    expect(findNearest("sarif", ["serial", "sarif"])).toBe("sarif");
  });

  it("finds a name by a part of it that was typed wrong", () => {
    expect(findNearestPart("at its limits", ["retry storm", "node at its limit"])).toBe(
      "node at its limit",
    );
    expect(findNearestPart("stor", ["retry storm"])).toBeUndefined();
  });

  it("offers nothing for a word that is far from each one", () => {
    expect(findNearest("deploy", COMMANDS)).toBeUndefined();
  });
});
