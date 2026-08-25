import { describe, expect, it } from "vitest";

import { changesFrom, type FileVersions, hasChanges } from "@/workspace/status";

/**
 * Reading a repository's two sides against each other.
 *
 * A blob oid on each side, and `undefined` where the file is not there. That is
 * this context's own shape — it used to be `isomorphic-git`'s `StatusRow`
 * tuple, restated locally so the fence would allow it, which put a library's
 * shape in the domain layer and then outlived the call it was imitating.
 */

const versions = (
  path: string,
  committed: string | undefined,
  working: string | undefined,
): FileVersions => ({ path, committed, working });

const A = "a".repeat(40);
const B = "b".repeat(40);

describe("what changed against the last commit", () => {
  it("calls a file the last commit never had `added`", () => {
    expect(changesFrom([versions("a.design.yaml", undefined, A)])).toEqual([
      { path: "a.design.yaml", kind: "added" },
    ]);
  });

  it("calls a file gone from the working tree `deleted`", () => {
    expect(changesFrom([versions("a.design.yaml", A, undefined)])).toEqual([
      { path: "a.design.yaml", kind: "deleted" },
    ]);
  });

  it("calls a file whose contents hash differently `modified`", () => {
    expect(changesFrom([versions("a.design.yaml", A, B)])).toEqual([
      { path: "a.design.yaml", kind: "modified" },
    ]);
  });

  it("says nothing about a file identical on both sides", () => {
    expect(changesFrom([versions("a.design.yaml", A, A)])).toEqual([]);
  });

  it("says nothing about a path present on neither side", () => {
    expect(changesFrom([versions("gone.design.yaml", undefined, undefined)])).toEqual([]);
  });

  it("sorts by path, so an unchanged tree lists the same way twice", () => {
    const changes = changesFrom([
      versions("z.design.yaml", A, B),
      versions("a.design.yaml", undefined, A),
    ]);

    expect(changes.map((each) => each.path)).toEqual(["a.design.yaml", "z.design.yaml"]);
  });

  it("knows an empty list is a clean tree", () => {
    expect(hasChanges(changesFrom([versions("a.design.yaml", A, A)]))).toBe(false);
    expect(hasChanges(changesFrom([versions("a.design.yaml", A, B)]))).toBe(true);
  });
});
