import "fake-indexeddb/auto";

import * as git from "isomorphic-git";
import { describe, expect, it } from "vitest";

import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit } from "@/workspace/storage/history";
import { readListedDesigns } from "@/workspace/storage/listed-designs";
import { createBranch } from "@/workspace/storage/refs";
import { listWorkingPaths, readFile, writeFile } from "@/workspace/storage/working-tree";

import { asCloned } from "./as-cloned";

/** What a list of a repository says, by what the provider has and what is only in this copy. */

const ID = "designs";
const AUTHOR = { name: "Ada", email: "ada@example.com" };
const BEA = { name: "Bea", email: "bea@example.com", timestamp: 1, timezoneOffset: 0 };
const PLAN = "plan.design.yaml";
const SHOP = "shop.design.yaml";

type Files = Record<string, string>;

const mount = async () => {
  const workspace = (expect.getState().currentTestName ?? "").replace(/[^a-z0-9]+/gi, "-");
  const disk = { fs: getWorkspaceFilesystem(workspace), dir: `/${ID}` };
  const base = { [PLAN]: "Plan", [SHOP]: "Shop" };
  const files = Object.entries(base).map(([path, text]) => ({ path, text }));
  const baseOid = await asCloned(workspace, ID, "main", files);

  /** What the last fetch brought for a branch: a commit on the first one, with these files. */
  const fetched = async (branch: string, content: Files, mode = "100644") => {
    const tree = await git.writeTree({
      ...disk,
      tree: await Promise.all(
        Object.entries(content).map(async ([path, text]) => ({
          path,
          mode,
          type: "blob" as const,
          oid: await git.writeBlob({ ...disk, blob: new TextEncoder().encode(text) }),
        })),
      ),
    });
    const theirs = { tree, parent: [baseOid], author: BEA, committer: BEA, message: "Theirs" };
    const value = await git.writeCommit({ ...disk, commit: theirs });
    await git.writeRef({ ...disk, ref: `refs/remotes/origin/${branch}`, value, force: true });
  };
  const list = async () => {
    const designs = await readListedDesigns(workspace, ID, "main");
    return Object.fromEntries(
      designs.map(({ path, text, work, place, branch, openOn }) => [
        path,
        [text, work, place, branch, openOn].filter((each) => each !== undefined).join(" | "),
      ]),
    );
  };
  return {
    workspace,
    fetched,
    list,
    write: (path: string, text: string) => writeFile(workspace, ID, path, text),
    commitAll: () => commit(workspace, ID, "Mine", AUTHOR),
    startBranch: (name: string) => createBranch(workspace, ID, name),
  };
};

describe("the list of a repository, on the default branch", () => {
  it("has what the provider has now, and not what this copy has from before", async () => {
    const { workspace, fetched, list } = await mount();
    await fetched("main", { [PLAN]: "Plan by Bea", "new.design.yaml": "New by Bea" });

    expect(await list()).toEqual({
      [PLAN]: "Plan by Bea | at-provider",
      "new.design.yaml": "New by Bea | at-provider",
    });
    // It moves no file: a board can be open on one.
    expect(await listWorkingPaths(workspace, ID)).toEqual([PLAN, SHOP]);
    expect(await readFile(workspace, ID, PLAN)).toBe("Plan");
  });

  it("has my version of a design that I changed, and says what is missing", async () => {
    const { fetched, list, write, commitAll } = await mount();
    await fetched("main", { [PLAN]: "Plan by Bea", [SHOP]: "Shop by Bea" });
    await write(PLAN, "Plan by me");
    expect(await list()).toEqual({
      [PLAN]: "Plan by me | uncommitted | at-provider",
      [SHOP]: "Shop by Bea | at-provider",
    });
    await commitAll();
    expect(await list()).toMatchObject({ [PLAN]: "Plan by me | not-pushed | at-provider" });
    await write(PLAN, "Plan by me again");
    expect(await list()).toMatchObject({ [PLAN]: "Plan by me again | uncommitted | at-provider" });
  });

  it("has a design that is only here, in a commit or in none", async () => {
    const { list, write, commitAll } = await mount();
    await write("mine.design.yaml", "Mine");
    expect(await list()).toMatchObject({ "mine.design.yaml": "Mine | uncommitted | only-here" });
    await commitAll();
    expect(await list()).toMatchObject({ "mine.design.yaml": "Mine | not-pushed | only-here" });
  });

  it("leaves out a design that somebody deleted, and keeps one with work of mine", async () => {
    const { fetched, list, write } = await mount();
    await write(SHOP, "Shop by me");
    await fetched("main", {});
    expect(await list()).toEqual({ [SHOP]: "Shop by me | uncommitted | deleted-at-provider" });
  });

  it("does not follow a link that the provider has", async () => {
    const { fetched, list } = await mount();
    await fetched("main", { "linked.design.yaml": PLAN }, "120000");
    expect(await list()).toEqual({});
  });
});

describe("the list of a repository, where this copy is on another branch", () => {
  it("names the branch of a design that the provider has there, and never says only here", async () => {
    const { fetched, list, write, commitAll, startBranch } = await mount();
    await startBranch("sale");
    await write("sale.design.yaml", "Sale");
    await commitAll();
    expect(await list()).toEqual({
      [PLAN]: "Plan | at-provider",
      [SHOP]: "Shop | at-provider",
      "sale.design.yaml": "Sale | not-pushed | only-here | sale | sale",
    });

    await fetched("sale", { [PLAN]: "Plan", [SHOP]: "Shop", "sale.design.yaml": "Sale" });
    expect(await list()).toMatchObject({
      "sale.design.yaml": expect.stringMatching(/at-provider \| sale \| sale$/) as string,
    });
  });

  it("names the branch where my work on a design is", async () => {
    const { list, write, startBranch } = await mount();
    await startBranch("sale");
    await write(PLAN, "Plan for the sale");
    expect(await list()).toEqual({
      [PLAN]: "Plan for the sale | uncommitted | at-provider | sale | sale",
      [SHOP]: "Shop | at-provider",
    });
  });

  it("names a branch of somebody else that has the design, for work of mine", async () => {
    const { fetched, list, write } = await mount();
    await fetched("trial", { "trial.design.yaml": "Trial by Bea" });
    expect(Object.keys(await list())).toEqual([PLAN, SHOP]);
    await write("trial.design.yaml", "Trial by me");
    expect(await list()).toMatchObject({
      "trial.design.yaml": "Trial by me | uncommitted | at-provider | trial",
    });
  });
});
