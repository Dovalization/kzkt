import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { initRepository, moveFile, readFile, writeFile } from "@/workspace/storage/working-tree";

/** A path in a repository stays in it, whatever the caller hands the working tree. */

const WORKSPACE = "paths-stay-inside";
const REPOSITORY = "github-github-com-acme-designs";
const LEAVING = [
  "../other/plan.design.yaml",
  "a/../../b.design.yaml",
  "./plan.design.yaml",
  "a\\b.design.yaml",
];

describe("a path that leaves its repository", () => {
  it("is an error for a read, a write and a move", async () => {
    await initRepository(WORKSPACE, REPOSITORY);
    await writeFile(WORKSPACE, REPOSITORY, "plan.design.yaml", "title: Plan\n");

    for (const path of LEAVING) {
      await expect(readFile(WORKSPACE, REPOSITORY, path)).rejects.toThrow(/stays in it/);
      await expect(writeFile(WORKSPACE, REPOSITORY, path, "x")).rejects.toThrow(/stays in it/);
      await expect(
        moveFile(WORKSPACE, REPOSITORY, { from: "plan.design.yaml", to: path, text: "x" }),
      ).rejects.toThrow(/stays in it/);
    }
    expect(await readFile(WORKSPACE, REPOSITORY, "plan.design.yaml")).toBe("title: Plan\n");
  });
});

describe("the names that designs have", () => {
  it("write and read back: spaces, inner dots, accents, folders and a percent", async () => {
    await initRepository(WORKSPACE, `${REPOSITORY}-names`);
    const paths = [
      "Black Friday.design.yaml",
      "v1.2 plan.design.yaml",
      "Café orders.design.yaml",
      "50% off.design.yaml",
      "team/checkout.design.yaml",
      "...draft.design.yaml",
    ];

    for (const path of paths) {
      await writeFile(WORKSPACE, `${REPOSITORY}-names`, path, `title: ${path}\n`);
      expect(await readFile(WORKSPACE, `${REPOSITORY}-names`, path)).toBe(`title: ${path}\n`);
    }
  });
});
