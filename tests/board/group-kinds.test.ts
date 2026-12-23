import { type Group, SUGGESTED_GROUP_TAGS } from "kzkt/design/design";
import { describe, expect, it } from "vitest";

import {
  getGroupKindsById,
  getGroupOutline,
  GROUP_BOUNDARIES_IN_PRECEDENCE,
  GROUP_BOUNDARY_OUTLINE,
  GROUP_KIND_LOOK,
  GROUP_KINDS_IN_PRECEDENCE,
} from "@/board/group-kinds";

const group = (id: string, tags: string[], overrides: Partial<Group> = {}): Group => ({
  id,
  label: id,
  tags,
  childIds: [],
  ...overrides,
});

describe("getGroupKindsById", () => {
  it("gives a trust-zone group the trust-zone kind", () => {
    const kinds = getGroupKindsById({ groups: [group("zone", ["trust-zone"])] });

    expect(kinds.get("zone")).toEqual(["trust-zone"]);
  });

  it("gives a deployment group the deployment kind", () => {
    const kinds = getGroupKindsById({ groups: [group("fleet", ["deployment"])] });

    expect(kinds.get("fleet")).toEqual(["deployment"]);
  });

  it("gives an external group the external kind", () => {
    const kinds = getGroupKindsById({ groups: [group("payments", ["external"])] });

    expect(kinds.get("payments")).toEqual(["external"]);
  });

  it("lists every kind in precedence order, whatever order the tags are in", () => {
    const kinds = getGroupKindsById({
      groups: [group("all", ["logical", "deployment", "external", "trust-zone"])],
    });

    expect(kinds.get("all")).toEqual(["trust-zone", "external", "deployment", "logical"]);
  });

  it("lists both kinds strongest first, whatever order the tags are in", () => {
    const kinds = getGroupKindsById({
      groups: [
        group("both", ["deployment", "trust-zone"]),
        group("both-reversed", ["trust-zone", "deployment"]),
      ],
    });

    expect(kinds.get("both")).toEqual(["trust-zone", "deployment"]);
    expect(kinds.get("both-reversed")).toEqual(["trust-zone", "deployment"]);
  });

  it("leaves a group with no tags out", () => {
    const kinds = getGroupKindsById({ groups: [group("plain", [])] });

    expect(kinds.has("plain")).toBe(false);
  });

  it("gives a logical group the logical kind, which draws as a plain one", () => {
    const kinds = getGroupKindsById({ groups: [group("tidy", ["logical"])] });

    expect(kinds.get("tidy")).toEqual(["logical"]);
  });

  it("puts a stronger kind before logical, whatever order the tags are in", () => {
    const kinds = getGroupKindsById({ groups: [group("mixed", ["logical", "deployment"])] });

    expect(kinds.get("mixed")).toEqual(["deployment", "logical"]);
  });

  it("ignores a tag that is not a kind and keeps the one that is", () => {
    const kinds = getGroupKindsById({ groups: [group("team", ["payments-team", "trust-zone"])] });

    expect(kinds.get("team")).toEqual(["trust-zone"]);
  });

  it("does not pass a kind down to a group nested in a tagged one", () => {
    const kinds = getGroupKindsById({
      groups: [
        group("outer", ["trust-zone"], { childIds: ["inner"] }),
        group("inner", [], { parentId: "outer" }),
      ],
    });

    expect(kinds.get("outer")).toEqual(["trust-zone"]);
    expect(kinds.has("inner")).toBe(false);
  });

  it("gives a design with no groups an empty map", () => {
    expect(getGroupKindsById({}).size).toBe(0);
  });
});

describe("the kinds, their looks and their precedence", () => {
  it("holds every suggested tag once in the precedence list", () => {
    expect([...GROUP_KINDS_IN_PRECEDENCE].sort()).toEqual([...SUGGESTED_GROUP_TAGS].sort());
  });

  it("gives every suggested tag a row in the table, and no other", () => {
    expect(Object.keys(GROUP_KIND_LOOK).sort()).toEqual([...SUGGESTED_GROUP_TAGS].sort());
  });
});

describe("the boundaries and the outline", () => {
  const boundariesOfKinds = Object.values(GROUP_KIND_LOOK).map((look) => look.boundary);

  it("holds every boundary once in the precedence list, and gives each an outline", () => {
    expect([...GROUP_BOUNDARIES_IN_PRECEDENCE].sort()).toEqual(
      Object.keys(GROUP_BOUNDARY_OUTLINE).sort(),
    );
  });

  it("names a boundary for each kind that the precedence list holds", () => {
    boundariesOfKinds.forEach((boundary) => {
      expect(GROUP_BOUNDARIES_IN_PRECEDENCE).toContain(boundary);
    });
  });

  it("draws a group with no kind, or only logical, as solid", () => {
    expect(getGroupOutline(undefined)).toBe("solid");
    expect(getGroupOutline(["logical"])).toBe("solid");
  });

  it("draws a network boundary as dashed and a failure domain as doubled", () => {
    expect(getGroupOutline(["trust-zone"])).toBe("dashed");
    expect(getGroupOutline(["external"])).toBe("dashed");
    expect(getGroupOutline(["deployment"])).toBe("double");
  });

  it("takes the outline of the strongest boundary when a group has several", () => {
    expect(getGroupOutline(["trust-zone", "deployment"])).toBe("dashed");
    expect(getGroupOutline(["deployment", "trust-zone"])).toBe("dashed");
    expect(getGroupOutline(["deployment", "external"])).toBe("dashed");
    expect(getGroupOutline(["logical", "deployment"])).toBe("double");
  });
});
