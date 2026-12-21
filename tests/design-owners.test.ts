import { getEffectiveOwners } from "kzkt/design/owners";
import { describe, expect, it } from "vitest";

import type { Group } from "kzkt/design/design";

const group = (overrides: Partial<Group> & Pick<Group, "id">): Group => ({
  label: overrides.id,
  tags: [],
  childIds: [],
  ...overrides,
});

describe("a node's effective owners", () => {
  it("are its own owners when it names some, whatever a group around it says", () => {
    const groups = [group({ id: "zone", childIds: ["api"], owners: ["payments"] })];

    expect(getEffectiveOwners("api", ["checkout"], groups)).toEqual({ owners: ["checkout"] });
  });

  it("come from the group around it when it names none", () => {
    const zone = group({ id: "zone", childIds: ["api"], owners: ["payments"] });

    expect(getEffectiveOwners("api", [], [zone])).toEqual({
      owners: ["payments"],
      inheritedFrom: zone,
    });
  });

  it("come from the nearest group that names some, through a nested group that names none", () => {
    const inner = group({ id: "inner", childIds: ["api"], parentId: "outer" });
    const outer = group({ id: "outer", childIds: ["inner"], owners: ["platform"] });

    expect(getEffectiveOwners("api", [], [inner, outer])).toEqual({
      owners: ["platform"],
      inheritedFrom: outer,
    });
  });

  it("prefer the inner group when both name owners", () => {
    const inner = group({
      id: "inner",
      childIds: ["api"],
      parentId: "outer",
      owners: ["payments"],
    });
    const outer = group({ id: "outer", childIds: ["inner"], owners: ["platform"] });

    expect(getEffectiveOwners("api", [], [outer, inner])).toEqual({
      owners: ["payments"],
      inheritedFrom: inner,
    });
  });

  it("are none when neither the node nor any group around it names some", () => {
    const groups = [group({ id: "zone", childIds: ["api"] })];

    expect(getEffectiveOwners("api", [], groups)).toEqual({ owners: [] });
  });
});
