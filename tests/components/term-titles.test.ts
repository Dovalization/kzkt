import { describe, expect, it } from "vitest";

import {
  toTermTitle,
  toTermWords,
  toWrappableEquation,
} from "@/components/canvas/inspector/term-titles";

describe("toTermTitle", () => {
  it("gives each label of the engine its words", () => {
    expect(toTermTitle("replicaCapacityRps")).toBe("Capacity per replica");
    expect(toTermTitle("poolWait")).toBe("Mean pool wait");
  });

  it("leaves a label that it does not know as it is", () => {
    expect(toTermTitle("conforming rate")).toBe("conforming rate");
  });
});

describe("toTermWords", () => {
  it("writes a term in lower case, for inside a sentence", () => {
    expect(toTermWords("replicaCapacityRps")).toBe("capacity per replica");
    expect(toTermWords("ownWork")).toBe("mean own work");
  });
});

describe("toWrappableEquation", () => {
  const BREAKABLE = / /g;

  it("breaks a line only after an operator", () => {
    const wrapped = toWrappableEquation(
      "utilisation = offered / (replicas × capacity per replica)",
    );

    expect(wrapped.split(BREAKABLE)).toEqual([
      "utilisation\u00a0=",
      "offered\u00a0/",
      "(replicas\u00a0×",
      "capacity\u00a0per\u00a0replica)",
    ]);
  });

  it("breaks after a comma, and reads the same as the equation it was given", () => {
    const equation = "min(replicas × capacity per replica, hottest shard share)";
    const wrapped = toWrappableEquation(equation);

    expect(wrapped.split(BREAKABLE)).toEqual([
      "min(replicas\u00a0×",
      "capacity\u00a0per\u00a0replica,",
      "hottest\u00a0shard\u00a0share)",
    ]);
    expect(wrapped.replaceAll("\u00a0", " ")).toBe(equation);
  });

  it("leaves an equation with no operator as one piece", () => {
    expect(toWrappableEquation("offered")).toBe("offered");
  });
});
