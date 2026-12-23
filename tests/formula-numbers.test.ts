import { describe, expect, it } from "vitest";

import { buildNumbersLine, toEquationSide } from "@/components/canvas/inspector/formula-numbers";

import type { Derivation } from "kzkt/simulation/output";

const ceiling = (ownWorkMs: number, callWaitMs: number, result: number): Derivation => ({
  equation: "ceiling = threads / (ownWork + callWait)",
  terms: [
    { label: "threads", value: 512, unit: "count" },
    { label: "ownWork", value: ownWorkMs, unit: "ms" },
    { label: "callWait", value: callWaitMs, unit: "ms" },
  ],
  result,
});

describe("the numbers line of a formula", () => {
  it("is the side after the name", () => {
    expect(toEquationSide("utilisation = offered / (replicas × replicaCapacityRps)")).toBe(
      "offered / (replicas × replicaCapacityRps)",
    );
  });

  it("puts the figures in place of the names, and ends on the printed result", () => {
    const derivation: Derivation = {
      equation: "utilisation = offered / (replicas × replicaCapacityRps)",
      terms: [
        { label: "offered", value: 3000, unit: "rps" },
        { label: "replicas", value: 4, unit: "count" },
        { label: "replicaCapacityRps", value: 3000, unit: "rps" },
      ],
      result: 0.25,
    };

    expect(buildNumbersLine(derivation, "percent")).toBe("3.0k / (4 × 3.0k) = 25%");
  });

  it("works a pool's ceiling out in seconds", () => {
    const result = 512 / ((14.1 + 211) / 1000);

    expect(buildNumbersLine(ceiling(14.1, 211, result), "rps")).toBe(
      "512 / (14.1ms + 211ms) = 2.3k rps",
    );
  });

  it("gives the figures one more digit where the app's rounding gives another result", () => {
    const derivation: Derivation = {
      equation: "utilisation = offered / (replicas × replicaCapacityRps)",
      terms: [
        { label: "offered", value: 1049, unit: "rps" },
        { label: "replicas", value: 1, unit: "count" },
        { label: "replicaCapacityRps", value: 1000, unit: "rps" },
      ],
      result: 1.049,
    };

    expect(buildNumbersLine(derivation, "percent")).toBe("1.05k / (1 × 1k) = 105%");
  });

  it("shows no numbers for an equation it does not read", () => {
    const derivation: Derivation = {
      equation: "callerWait = computed numerically from the terms",
      terms: [],
      result: 12,
    };

    expect(buildNumbersLine(derivation, "rps")).toBeUndefined();
  });
});
