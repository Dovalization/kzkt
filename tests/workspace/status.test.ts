import { describe, expect, it } from "vitest";

import { changesFrom, hasChanges, type StatusRow } from "@/workspace/status";

/**
 * Reading `isomorphic-git`'s status matrix, which is the pure half of `status`.
 *
 * Each column names the oldest version the file is identical to: HEAD is 1, the
 * working directory 2, and 0 means it did not exist.
 */

const row = (path: string, head: 0 | 1, workdir: 0 | 1 | 2, stage = 0): StatusRow => [
  path,
  head,
  workdir,
  stage,
];

describe("what changed against HEAD", () => {
  it("calls a file HEAD never had `added`", () => {
    expect(changesFrom([row("a.design.yaml", 0, 2)])).toEqual([
      { path: "a.design.yaml", kind: "added" },
    ]);
  });

  it("calls a file gone from the tree `deleted`", () => {
    expect(changesFrom([row("a.design.yaml", 1, 0)])).toEqual([
      { path: "a.design.yaml", kind: "deleted" },
    ]);
  });

  it("calls a file that differs from HEAD `modified`", () => {
    expect(changesFrom([row("a.design.yaml", 1, 2)])).toEqual([
      { path: "a.design.yaml", kind: "modified" },
    ]);
  });

  it("says nothing about a file identical to HEAD", () => {
    expect(changesFrom([row("a.design.yaml", 1, 1)])).toEqual([]);
  });

  it("says nothing about a path that exists in neither", () => {
    // `statusMatrix` reports this for a path it was asked about explicitly.
    expect(changesFrom([row("gone.design.yaml", 0, 0)])).toEqual([]);
  });

  it("ignores the stage entirely, at every value it can take", () => {
    // Nothing stages selectively, so a half-done `git add` is a state this
    // product cannot produce and the column can only invent distinctions.
    const kinds = [0, 1, 2, 3].map(
      (stage) => changesFrom([row("a.design.yaml", 1, 2, stage)])[0]?.kind,
    );

    expect(kinds).toEqual(["modified", "modified", "modified", "modified"]);
  });

  it("sorts by path, so an unchanged tree lists the same way twice", () => {
    const changes = changesFrom([row("z.design.yaml", 1, 2), row("a.design.yaml", 0, 2)]);

    expect(changes.map((each) => each.path)).toEqual(["a.design.yaml", "z.design.yaml"]);
  });

  it("knows an empty list is a clean tree", () => {
    expect(hasChanges(changesFrom([row("a.design.yaml", 1, 1)]))).toBe(false);
    expect(hasChanges(changesFrom([row("a.design.yaml", 1, 2)]))).toBe(true);
  });
});
