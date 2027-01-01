import { findNearest } from "kzkt/cli/mistakes";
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

  it("offers nothing for a word that is far from each one", () => {
    expect(findNearest("deploy", COMMANDS)).toBeUndefined();
  });
});
