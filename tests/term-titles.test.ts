import { describe, expect, it } from "vitest";

import { toTermTitle, toTitledEquation } from "@/components/canvas/inspector/term-titles";

describe("toTermTitle", () => {
  it("gives each label of the engine its words", () => {
    expect(toTermTitle("replicaCapacityRps")).toBe("Capacity per replica");
    expect(toTermTitle("poolWait")).toBe("Pool wait");
  });

  it("leaves a label that it does not know as it is", () => {
    expect(toTermTitle("conforming rate")).toBe("conforming rate");
  });
});

describe("toTitledEquation", () => {
  it("writes the labels of an equation in words and keeps its symbols", () => {
    expect(toTitledEquation("ceiling = threads ÷ (ownWork + callWait + poolWait)")).toBe(
      "ceiling = threads ÷ (own work + call wait + pool wait)",
    );
  });

  it("does not split a longer label that starts with a shorter one", () => {
    expect(toTitledEquation("min(replicas × replicaCapacityRps, hottestShardShare)")).toBe(
      "min(replicas × capacity per replica, hottest shard share)",
    );
  });
});
