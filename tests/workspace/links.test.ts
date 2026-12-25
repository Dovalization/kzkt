import "fake-indexeddb/auto";

import * as git from "isomorphic-git";
import { describe, expect, it } from "vitest";

import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit } from "@/workspace/storage/history";
import {
  initRepository,
  isPathTaken,
  listWorkingPaths,
  moveFile,
  readChanges,
  readFile,
  removeFile,
  writeFile,
} from "@/workspace/storage/working-tree";
import { readRepositories, removeRepository } from "@/workspace/storage/workspace";

/** A link stays the link that git has, and what it names is no file of the repository. */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const OURS = "designs";
const NEXT = "beside";
const PLAN = "systems/plan.design.yaml";

/** What each link of our repository names: a folder, a file, git's own files, and the top. */
const LINKS = {
  assets: `../${NEXT}/.git/objects`,
  borrowed: `../${NEXT}/systems`,
  "here.design.yaml": "shop.design.yaml",
  "linked.design.yaml": `/${NEXT}/${PLAN}`,
  top: "/",
};
const COMMITTED = [
  "100644 shop.design.yaml",
  "120000 assets",
  "120000 borrowed",
  "120000 here.design.yaml",
  "120000 linked.design.yaml",
  "120000 top",
];

const mount = async () => {
  const workspace = (expect.getState().currentTestName ?? "").replace(/[^a-z0-9]+/gi, "-");
  await initRepository(workspace, NEXT);
  await writeFile(workspace, NEXT, PLAN, "title: Plan\n");
  await commit(workspace, NEXT, "Add plan", AUTHOR);

  await initRepository(workspace, OURS);
  const disk = { fs: getWorkspaceFilesystem(workspace), dir: `/${OURS}` };
  const toEntry = async (path: string, text: string, mode: string) => {
    const oid = await git.writeBlob({ ...disk, blob: new TextEncoder().encode(text) });
    return { path, oid, mode, type: "blob" as const };
  };
  const tree = await git.writeTree({
    ...disk,
    tree: [
      await toEntry("shop.design.yaml", "title: Shop\n", "100644"),
      ...(await Promise.all(
        Object.entries(LINKS).map(([path, target]) => toEntry(path, target, "120000")),
      )),
    ],
  });
  await git.commit({ ...disk, message: "Add shop", author: AUTHOR, tree });
  await git.checkout({ ...disk, ref: "main", force: true });

  const listHead = async () => {
    const found = (await git.walk({
      ...disk,
      trees: [git.TREE({ ref: "HEAD" })],
      map: async (path, [entry]) =>
        (await entry?.type()) === "blob"
          ? `${(await entry?.mode())?.toString(8) ?? ""} ${path}`
          : undefined,
    })) as string[];
    return found.sort();
  };
  return { workspace, disk, listHead };
};

describe("a link in a repository", () => {
  it("is not read, and neither is what is behind it", async () => {
    const { workspace, disk } = await mount();
    const link = await disk.fs.promises.lstat(`/${OURS}/linked.design.yaml`);
    expect(link.isSymbolicLink()).toBe(true);

    for (const path of [
      "linked.design.yaml",
      "here.design.yaml",
      "borrowed/plan.design.yaml",
      `top/${NEXT}/${PLAN}`,
    ]) {
      expect(await readFile(workspace, OURS, path)).toBeUndefined();
    }
    expect(await readFile(workspace, OURS, "shop.design.yaml")).toBe("title: Shop\n");
  });

  it("is in no list of files or designs, and is no change", async () => {
    const { workspace } = await mount();
    expect(await listWorkingPaths(workspace, OURS)).toEqual(["shop.design.yaml"]);
    expect(await readChanges(workspace, OURS)).toEqual([]);
    const listed = (await readRepositories(workspace)).find(
      ({ repository }) => repository.id === OURS,
    );
    expect(listed).toMatchObject({ designs: ["shop"], changedFileCount: 0 });
  });

  it("is the same link in the next commit, with nothing from behind it", async () => {
    const { workspace, disk, listHead } = await mount();
    expect(await listHead()).toEqual(COMMITTED);
    await writeFile(workspace, OURS, "shop.design.yaml", "title: Shop two\n");
    expect(await readChanges(workspace, OURS)).toEqual([
      { path: "shop.design.yaml", kind: "modified" },
    ]);

    const oid = (await commit(workspace, OURS, "Change shop", AUTHOR)) ?? "";
    expect(await listHead()).toEqual(COMMITTED);
    const { blob } = await git.readBlob({ ...disk, oid, filepath: "borrowed" });
    expect(new TextDecoder().decode(blob)).toBe(LINKS.borrowed);
    expect(await readChanges(workspace, OURS)).toEqual([]);
  });

  it("is not in a commit of its own path either", async () => {
    const { workspace, listHead } = await mount();
    for (const path of ["linked.design.yaml", "borrowed/plan.design.yaml"]) {
      expect(await commit(workspace, OURS, "One", AUTHOR, path)).toBeUndefined();
    }
    expect(await listHead()).toEqual(COMMITTED);
  });

  it.each(["linked.design.yaml", "borrowed/plan.design.yaml", "borrowed/new.design.yaml"])(
    "takes no write, no move and no removal: %s",
    async (path) => {
      const { workspace } = await mount();
      expect(await isPathTaken(workspace, OURS, path)).toBe(true);
      await expect(writeFile(workspace, OURS, path, "title: X\n")).rejects.toThrow(/not followed/);
      await expect(removeFile(workspace, OURS, path)).rejects.toThrow(/not followed/);
      const move = { from: "shop.design.yaml", to: path, text: "title: X\n" };
      await expect(moveFile(workspace, OURS, move)).rejects.toThrow(/exists/);

      expect(await listWorkingPaths(workspace, NEXT)).toEqual([PLAN]);
      expect(await readFile(workspace, NEXT, PLAN)).toBe("title: Plan\n");
      expect(await readFile(workspace, OURS, "shop.design.yaml")).toBe("title: Shop\n");
    },
  );

  it.each(["/", "..", "../..", "."])(
    "in a folder, and up to %s, ends each step",
    async (target) => {
      const { workspace, disk } = await mount();
      const toBlob = async (path: string, text: string, mode: string) => {
        const oid = await git.writeBlob({ ...disk, blob: new TextEncoder().encode(text) });
        return { path, oid, mode, type: "blob" as const };
      };
      const inside = [
        await toBlob("in.design.yaml", "title: In\n", "100644"),
        await toBlob("up", target, "120000"),
      ];
      const folder = await git.writeTree({ ...disk, tree: inside });
      const top = await toBlob("shop.design.yaml", "title: Shop\n", "100644");
      const tree = await git.writeTree({
        ...disk,
        tree: [top, { path: "folder", oid: folder, mode: "040000", type: "tree" }],
      });
      await git.commit({ ...disk, message: "Move", author: AUTHOR, tree });
      await git.checkout({ ...disk, ref: "main", force: true });
      const up = await disk.fs.promises.lstat(`/${OURS}/folder/up`);
      expect(up.isSymbolicLink()).toBe(true);

      const files = ["folder/in.design.yaml", "shop.design.yaml"];
      expect((await listWorkingPaths(workspace, OURS)).sort()).toEqual(files);
      expect(await readChanges(workspace, OURS)).toEqual([]);
      await writeFile(workspace, OURS, "shop.design.yaml", "title: Two\n");
      const ref = (await commit(workspace, OURS, "Change", AUTHOR)) ?? "";
      expect((await git.listFiles({ ...disk, ref })).sort()).toEqual([
        "folder/in.design.yaml",
        "folder/up",
        "shop.design.yaml",
      ]);
      expect(await removeRepository(workspace, OURS)).toBe(true);
      expect(await readFile(workspace, NEXT, PLAN)).toBe("title: Plan\n");
      expect(await readChanges(workspace, NEXT)).toEqual([]);
    },
  );

  it("goes with its repository, and what it names stays", async () => {
    const { workspace } = await mount();
    expect(await removeRepository(workspace, OURS)).toBe(true);
    expect(await readFile(workspace, NEXT, PLAN)).toBe("title: Plan\n");
    expect(await readChanges(workspace, NEXT)).toEqual([]);
    expect(await commit(workspace, NEXT, "Nothing", AUTHOR)).toBeUndefined();
  });
});
