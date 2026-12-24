import "fake-indexeddb/auto";

import * as git from "isomorphic-git";
import { describe, expect, it, vi } from "vitest";

import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit } from "@/workspace/storage/history";
import { applyRebase, planRebase } from "@/workspace/storage/rebase";
import { checkoutBranch, ensureOnBranch, readCurrentBranch } from "@/workspace/storage/refs";
import { readFilesAt, writeFolder } from "@/workspace/storage/tree-files";
import {
  initRepository,
  readChanges,
  readFile,
  removeFile,
  writeFile,
} from "@/workspace/storage/working-tree";
import { pullBranch } from "@/workspace/storage/workspace";

import type * as RemoteModule from "@/workspace/storage/remote";
import type { TreeFile } from "@/workspace/storage/tree-files";

vi.mock("@/workspace/storage/remote", async (importActual) => ({
  ...(await importActual<typeof RemoteModule>()),
  fetchRemote: async () => {},
}));

/** My commits on top of what somebody else pushed, by what is in the two histories. */

const REPOSITORY = "platform";
const AUTHOR = { name: "Ada", email: "ada@example.com" };
const BEA = { name: "Bea", email: "bea@example.com", timestamp: 1, timezoneOffset: 0 };

type Changes = Record<string, string | null>;

const LIB: TreeFile = { oid: "1".repeat(40), mode: "160000", type: "commit" };

const BASE: Changes = { "a.yaml": "A0\n", "x.yaml": "X0\n", "docs/y.yaml": "Y0\n" };

/** `isCloned` gives the base a submodule and a link to a folder, as a clone puts them on disk. */
const mount = async (
  mine: readonly Changes[],
  uncommitted: Changes = {},
  { isCloned = false, round = 0 } = {},
) => {
  const name = `${expect.getState().currentTestName ?? ""} ${round.toString()}`;
  const workspace = name.replace(/[^a-z0-9]+/gi, "-");
  const disk = { fs: getWorkspaceFilesystem(workspace), dir: `/${REPOSITORY}` };
  const apply = async (changes: Changes) => {
    for (const [path, text] of Object.entries(changes)) {
      if (text === null) await removeFile(workspace, REPOSITORY, path);
      else await writeFile(workspace, REPOSITORY, path, text);
    }
  };
  const toFile = async (text: string, mode = "100644"): Promise<TreeFile> => ({
    oid: await git.writeBlob({ ...disk, blob: new TextEncoder().encode(text) }),
    mode,
    type: "blob",
  });
  await initRepository(workspace, REPOSITORY);
  await apply(BASE);
  const plainBase = (await commit(workspace, REPOSITORY, "Base", AUTHOR)) ?? "";
  const clone = async (): Promise<string> => {
    const files = new Map(await readFilesAt(workspace, REPOSITORY, plainBase));
    files.set("lib", LIB).set("to-docs", await toFile("docs", "120000"));
    const tree = await writeFolder(workspace, REPOSITORY, [...files]);
    const cloned = { tree, parent: [], author: BEA, committer: BEA, message: "Base" };
    const value = await git.writeCommit({ ...disk, commit: cloned });
    await git.writeRef({ ...disk, ref: "refs/heads/main", value, force: true });
    await git.checkout({ ...disk, ref: "main", force: true });
    return value;
  };
  const base = isCloned ? await clone() : plainBase;
  const setTheirs = (value: string) =>
    git.writeRef({ ...disk, ref: "refs/remotes/origin/main", value, force: true });
  await setTheirs(base);
  for (const [index, changes] of mine.entries()) {
    await apply(changes);
    await commit(workspace, REPOSITORY, `Mine ${(index + 1).toString()}`, AUTHOR);
  }
  await apply(uncommitted);

  /** What Bea pushed on top of the base. */
  const pushTheirs = async (changes: Changes, extras: Record<string, TreeFile> = {}) => {
    const files = new Map(await readFilesAt(workspace, REPOSITORY, base));
    for (const [path, text] of Object.entries(changes)) {
      if (text === null) files.delete(path);
      else files.set(path, await toFile(text));
    }
    for (const [path, file] of Object.entries(extras)) files.set(path, file);
    const tree = await writeFolder(workspace, REPOSITORY, [...files]);
    const theirs = { tree, parent: [base], author: BEA, committer: BEA, message: "Theirs" };
    await setTheirs(await git.writeCommit({ ...disk, commit: theirs }));
  };
  const plan = (exceptPath?: string) => planRebase(workspace, REPOSITORY, "main", exceptPath);
  const rebase = async (exceptPath?: string) => {
    const outlook = await plan(exceptPath);
    if (outlook.kind !== "clean") throw new Error(`The plan is ${outlook.kind}.`);
    await applyRebase(workspace, REPOSITORY, outlook);
  };
  return {
    workspace,
    disk,
    toFile,
    pushTheirs,
    plan,
    rebase,
    apply,
    read: (path: string) => readFile(workspace, REPOSITORY, path),
    commitAll: () => commit(workspace, REPOSITORY, "Next", AUTHOR),
    commitOne: (path: string) => commit(workspace, REPOSITORY, "One", AUTHOR, path),
    listChanges: async () =>
      (await readChanges(workspace, REPOSITORY)).map(({ kind, path }) => `${kind} ${path}`),
    listHead: async () => {
      const head = await git.resolveRef({ ...disk, ref: "HEAD" });
      const files = await readFilesAt(workspace, REPOSITORY, head);
      return [...files].map(([path, { mode }]) => `${mode} ${path}`).sort();
    },
    readHead: async (filepath: string) => {
      const oid = await git.resolveRef({ ...disk, ref: "HEAD" });
      const { blob } = await git.readBlob({ ...disk, oid, filepath });
      return new TextDecoder().decode(blob);
    },
    log: () => git.log(disk),
  };
};

describe("my commits on top of theirs", () => {
  it("keep their message, their author and their time", async () => {
    const { pushTheirs, rebase, log } = await mount([{ "a.yaml": "A1\n" }, { "a.yaml": "A2\n" }]);
    const before = (await log()).slice(0, 2).map(({ commit: each }) => each);
    await pushTheirs({ "x.yaml": "X-theirs\n" });
    await rebase();

    const after = (await log()).map(({ commit: each }) => each);
    expect(after.map(({ message }) => message.trim())).toEqual([
      "Mine 2",
      "Mine 1",
      "Theirs",
      "Base",
    ]);
    expect(after.slice(0, 2).map(({ author, committer }) => ({ author, committer }))).toEqual(
      before.map(({ author, committer }) => ({ author, committer })),
    );
  });

  it("are on disk when it ends, for a page that is loaded in the next moment", async () => {
    const { pushTheirs, rebase, disk } = await mount([{ "a.yaml": "A1\n" }]);
    await pushTheirs({ "x.yaml": "X-theirs\n" });
    const flush = vi.spyOn(disk.fs.promises, "flush");
    const write = vi.spyOn(disk.fs.promises, "writeFile");
    await rebase();

    const lastWrite = Math.max(...write.mock.invocationCallOrder);
    expect(Math.max(...flush.mock.invocationCallOrder)).toBeGreaterThan(lastWrite);
  });

  it("leave a submodule, a link and a runnable file as they are, in my next commit too", async () => {
    const repository = await mount([{ "a.yaml": "A1\n" }]);
    await repository.pushTheirs(
      {},
      {
        lib: LIB,
        link: await repository.toFile("nowhere.yaml", "120000"),
        "run.sh": await repository.toFile("echo\n", "100755"),
      },
    );
    await repository.rebase();
    const files = [
      "100644 a.yaml",
      "100644 docs/y.yaml",
      "100644 x.yaml",
      "100755 run.sh",
      "120000 link",
      "160000 lib",
    ];
    expect(await repository.listHead()).toEqual(files);
    expect(await repository.listChanges()).toEqual([]);
    const link = await repository.disk.fs.promises.lstat(`/${REPOSITORY}/link`);
    expect(link.isSymbolicLink()).toBe(true);
    const run = await repository.disk.fs.promises.lstat(`/${REPOSITORY}/run.sh`);
    expect(run.mode & 0o111).not.toBe(0);

    await repository.apply({ "a.yaml": "A2\n" });
    await repository.commitAll();
    expect(await repository.listHead()).toEqual(files);
    await repository.apply({ "a.yaml": "A3\n" });
    await repository.commitOne("a.yaml");
    expect(await repository.listHead()).toEqual(files);
  });

  it("bring a file that only became runnable", async () => {
    const repository = await mount([{ "a.yaml": "A1\n" }]);
    await repository.pushTheirs({}, { "x.yaml": await repository.toFile("X0\n", "100755") });
    await repository.rebase();
    expect(await repository.listHead()).toContain("100755 x.yaml");
    await repository.apply({ "a.yaml": "A2\n" });
    await repository.commitAll();
    expect(await repository.listHead()).toContain("100755 x.yaml");
  });

  it("do not undo theirs with my next commit", async () => {
    const repository = await mount([{ "a.yaml": "A1\n" }]);
    await repository.pushTheirs({
      "x.yaml": "X-theirs\n",
      "docs/y.yaml": null,
      "n.yaml": "N-theirs\n",
    });
    await repository.rebase();
    await repository.apply({ "a.yaml": "A2\n" });
    await repository.commitAll();

    expect(await repository.listHead()).toEqual([
      "100644 a.yaml",
      "100644 n.yaml",
      "100644 x.yaml",
    ]);
    expect(await repository.readHead("x.yaml")).toBe("X-theirs\n");
    expect(await repository.readHead("a.yaml")).toBe("A2\n");
  });

  it("keep a file that I deleted away", async () => {
    const repository = await mount([{ "docs/y.yaml": null }]);
    await repository.pushTheirs({ "x.yaml": "X-theirs\n" });
    await repository.rebase();
    expect(await repository.listHead()).toEqual(["100644 a.yaml", "100644 x.yaml"]);
    expect(await repository.read("docs/y.yaml")).toBeUndefined();
  });

  it("take a folder that they made a file, and a file that they made a folder", async () => {
    const repository = await mount([{ "a.yaml": "A1\n" }]);
    await repository.pushTheirs({
      "docs/y.yaml": null,
      docs: "now a file\n",
      "x.yaml": null,
      "x.yaml/inside.yaml": "I\n",
    });
    await repository.rebase();
    expect(await repository.read("docs")).toBe("now a file\n");
    expect(await repository.read("x.yaml/inside.yaml")).toBe("I\n");
    expect(await repository.listChanges()).toEqual([]);
  });

  it("do not take away a file with no commit in a folder that they made a file", async () => {
    const { pushTheirs, plan } = await mount([], { "docs/new.yaml": "mine\n" });
    await pushTheirs({ "docs/y.yaml": null, docs: "now a file\n" });
    const paths = ["docs/new.yaml"];
    expect(await plan()).toEqual({ kind: "conflict", paths, comparablePaths: [] });
  });
});

describe("a path that is another kind of thing in their version", () => {
  const KINDS: [string, Changes, Record<string, TreeFile>, string, string | undefined][] = [
    ["a submodule goes", { lib: null }, {}, "lib", undefined],
    ["a submodule is a file now", { lib: "a file\n" }, {}, "lib", "a file\n"],
    [
      "a submodule is a folder now",
      { lib: null, "lib/inside.yaml": "I\n" },
      {},
      "lib/inside.yaml",
      "I\n",
    ],
    ["a link to a folder is a file now", { "to-docs": "a file\n" }, {}, "to-docs", "a file\n"],
    [
      "a link to a folder is a folder now",
      { "to-docs": null, "to-docs/y.yaml": "I\n" },
      {},
      "to-docs/y.yaml",
      "I\n",
    ],
    ["a file is a submodule now", {}, { "x.yaml": LIB }, "x.yaml", undefined],
  ];

  it.each([
    ...KINDS,
    [
      "a folder is a file now",
      { "docs/y.yaml": null, docs: "a file\n" },
      {},
      "docs",
      "a file\n",
    ] as (typeof KINDS)[number],
  ])("%s, with nothing of mine", async (_name, changes, extras, path, text) => {
    const repository = await mount([], {}, { isCloned: true });
    await repository.pushTheirs(changes, extras);
    expect(await pullBranch(repository.workspace, REPOSITORY)).toBe("updated");

    const { lstat } = repository.disk.fs.promises;
    const isThere = await lstat(`/${REPOSITORY}/${path}`).then(
      () => true,
      () => false,
    );
    expect(isThere).toBe(text !== undefined);
    if (isThere) expect(await repository.read(path)).toBe(text);
    expect(await repository.listChanges()).toEqual([]);
    expect((await repository.log()).map(({ commit: { message } }) => message.trim())).toEqual([
      "Theirs",
      "Base",
    ]);
    await repository.apply({ "a.yaml": "A1\n" });
    const before = await repository.listHead();
    await repository.commitAll();
    expect(await repository.listHead()).toEqual(before);
  });

  it.each(KINDS)("%s, under a commit of mine", async (_name, changes, extras, path, text) => {
    const repository = await mount([{ "a.yaml": "A1\n" }], {}, { isCloned: true });
    await repository.pushTheirs(changes, extras);
    await repository.rebase();

    const { lstat } = repository.disk.fs.promises;
    const isThere = await lstat(`/${REPOSITORY}/${path}`).then(
      () => true,
      () => false,
    );
    expect(isThere).toBe(text !== undefined);
    if (isThere) expect(await repository.read(path)).toBe(text);
    expect(await repository.read("docs/y.yaml")).toBe("Y0\n");
    expect(await repository.readHead("a.yaml")).toBe("A1\n");
    expect(await repository.listChanges()).toEqual([]);
    expect((await repository.log()).map(({ commit: { message } }) => message.trim())).toEqual([
      "Mine 1",
      "Theirs",
      "Base",
    ]);
  });

  it.each<[string, readonly Changes[], Changes, Changes, string]>([
    [
      "a commit of mine adds a file to a folder that is a file now",
      [{ "docs/new.yaml": "mine\n" }],
      {},
      { "docs/y.yaml": null, docs: "now a file\n" },
      "docs/new.yaml",
    ],
    [
      "a commit of mine changes a file that is a folder now",
      [{ "x.yaml": "X-mine\n" }],
      {},
      { "x.yaml": null, "x.yaml/inside.yaml": "I\n" },
      "x.yaml",
    ],
    [
      "a change of mine with no commit is in a file that is a folder now",
      [{ "a.yaml": "A1\n" }],
      { "x.yaml": "X-mine\n" },
      { "x.yaml": null, "x.yaml/inside.yaml": "I\n" },
      "x.yaml",
    ],
    [
      "a change of mine with no commit made a folder of a file that they changed",
      [{ "a.yaml": "A1\n" }, { "x.yaml": "X-mine\n" }],
      { "x.yaml": null, "x.yaml/inside.yaml": "mine\n" },
      { "x.yaml": "X-theirs\n" },
      "x.yaml/inside.yaml",
    ],
    [
      "a commit of mine adds a file there, and the next one takes it away",
      [{ "docs/new.yaml": "mine\n" }, { "docs/new.yaml": null }],
      {},
      { "docs/y.yaml": null, docs: "now a file\n" },
      "docs/new.yaml",
    ],
  ])("is a question where %s", async (_name, mine, uncommitted, theirs, path) => {
    const { pushTheirs, plan } = await mount(mine, uncommitted);
    await pushTheirs(theirs);
    expect(await plan()).toEqual({ kind: "conflict", paths: [path], comparablePaths: [] });
  });

  it("is no question where I made the same place another thing, and they left it", async () => {
    const repository = await mount([{ "x.yaml": null }, { "x.yaml/inside.yaml": "mine\n" }]);
    await repository.pushTheirs({ "docs/y.yaml": "Y-theirs\n" });
    await repository.rebase();
    expect(await repository.read("x.yaml/inside.yaml")).toBe("mine\n");
    expect(await repository.listChanges()).toEqual([]);
  });
});

describe("a switch to a branch where a path is another kind of thing", () => {
  it.each<[string, Changes, Record<string, TreeFile>, string, string | undefined]>([
    ["a folder is a file", { "docs/y.yaml": null, docs: "a file\n" }, {}, "docs", "a file\n"],
    [
      "a file is a folder",
      { "x.yaml": null, "x.yaml/inside.yaml": "I\n" },
      {},
      "x.yaml/inside.yaml",
      "I\n",
    ],
    ["a submodule is a file", { lib: "a file\n" }, {}, "lib", "a file\n"],
    [
      "a submodule is a folder",
      { lib: null, "lib/inside.yaml": "I\n" },
      {},
      "lib/inside.yaml",
      "I\n",
    ],
    [
      "a link to a folder is a folder",
      { "to-docs": null, "to-docs/y.yaml": "I\n" },
      {},
      "to-docs/y.yaml",
      "I\n",
    ],
    ["a file is a submodule", {}, { "x.yaml": LIB }, "x.yaml", undefined],
  ])("%s there: it moves, and comes back", async (_name, changes, extras, path, text) => {
    const repository = await mount([{ "a.yaml": "A1\n" }], {}, { isCloned: true });
    const { workspace, disk } = repository;
    const files = await repository.listHead();
    await repository.pushTheirs(changes, extras);
    const value = await git.resolveRef({ ...disk, ref: "refs/remotes/origin/main" });
    await git.writeRef({ ...disk, ref: "refs/remotes/origin/sale", value });

    expect(await ensureOnBranch(workspace, REPOSITORY, "sale")).toBe("moved");
    if (text !== undefined) expect(await repository.read(path)).toBe(text);
    expect(await repository.listChanges()).toEqual([]);
    const there = await repository.listHead();
    await repository.apply({ "a.yaml": "A-sale\n" });
    await repository.commitAll();
    expect(await repository.listHead()).toEqual(there);

    expect(await ensureOnBranch(workspace, REPOSITORY, "main")).toBe("moved");
    expect(await repository.listHead()).toEqual(files);
    expect(await repository.listChanges()).toEqual([]);
    expect(await repository.read("a.yaml")).toBe("A1\n");
    expect(await repository.read("docs/y.yaml")).toBe("Y0\n");
    expect(await repository.read("x.yaml")).toBe("X0\n");
    const link = await disk.fs.promises.lstat(`/${REPOSITORY}/to-docs`);
    expect(link.isSymbolicLink()).toBe(true);
  });

  it("stays where it is after a write that the disk refused, with every file of mine", async () => {
    const repository = await mount([{ "a.yaml": "A1\n" }]);
    const { workspace, disk } = repository;
    await repository.pushTheirs({ "a.yaml": "A-sale\n", "x.yaml": "X-sale\n" });
    const value = await git.resolveRef({ ...disk, ref: "refs/remotes/origin/main" });
    await git.writeRef({ ...disk, ref: "refs/heads/sale", value });
    const write = disk.fs.promises.writeFile.bind(disk.fs.promises);
    const spy = vi.spyOn(disk.fs.promises, "writeFile").mockImplementation(async (...args) => {
      if (String(args[0]).endsWith("x.yaml")) throw new Error("There is no space.");
      await write(...(args as Parameters<typeof write>));
    });
    await expect(checkoutBranch(workspace, REPOSITORY, "sale")).rejects.toThrow("no space");
    spy.mockRestore();

    expect(await readCurrentBranch(workspace, REPOSITORY)).toBe("main");
    expect(await repository.readHead("a.yaml")).toBe("A1\n");
    await checkoutBranch(workspace, REPOSITORY, "sale");
    expect(await repository.read("x.yaml")).toBe("X-sale\n");
    expect(await repository.listChanges()).toEqual([]);
  });
});

describe("a switch that the disk stops halfway", () => {
  /** Every write from the `first` on is refused, also those that would put the files back. */
  const switchOnFullDisk = async (first: number) => {
    const round = Number.isFinite(first) ? first : 0;
    const repository = await mount([], {}, { isCloned: true, round });
    const { disk, workspace } = repository;
    await repository.pushTheirs(
      { "a.yaml": "A-sale\n", "docs/y.yaml": null, "n.yaml": "N-sale\n" },
      {
        lib: { ...LIB, oid: "2".repeat(40) },
        "to-docs": await repository.toFile("a.yaml", "120000"),
        "x.yaml": await repository.toFile("a.yaml", "120000"),
      },
    );
    const value = await git.resolveRef({ ...disk, ref: "refs/remotes/origin/main" });
    await git.writeRef({ ...disk, ref: "refs/heads/sale", value });
    const writes = { count: 0 };
    // A link is in the list of files only, and a file has content that takes space.
    const write = disk.fs.promises.writeFile.bind(disk.fs.promises);
    const spy = vi.spyOn(disk.fs.promises, "writeFile").mockImplementation(async (...args) => {
      writes.count += 1;
      if (writes.count >= first) throw new Error("There is no space.");
      await write(...(args as Parameters<typeof write>));
    });
    const outcome = await checkoutBranch(workspace, REPOSITORY, "sale").then(
      () => "moved",
      () => "stopped",
    );
    spy.mockRestore();
    return { repository, outcome, count: writes.count };
  };

  it("goes on at the second try, from each write", async () => {
    const { count } = await switchOnFullDisk(Number.POSITIVE_INFINITY);
    expect(count).toBeGreaterThan(5);
    const outcomes: string[] = [];
    for (const first of Array.from({ length: count }, (_, index) => index + 1)) {
      const { repository, outcome } = await switchOnFullDisk(first);
      const { workspace } = repository;
      outcomes.push(outcome);
      expect(await ensureOnBranch(workspace, REPOSITORY, "sale"), `write ${first}`).toMatch(
        outcome === "moved" ? "already" : "moved",
      );
      expect(await repository.listChanges()).toEqual([]);
      expect(await repository.read("a.yaml")).toBe("A-sale\n");
      expect(await repository.readHead("to-docs")).toBe("a.yaml");
    }
    expect(outcomes).toContain("stopped");
  });

  it("is refused at the second try for work of mine, and keeps it", async () => {
    const { repository } = await switchOnFullDisk(2);
    await repository.apply({ "x2.yaml": "mine\n" });
    expect(await ensureOnBranch(repository.workspace, REPOSITORY, "sale")).toBe("uncommitted");
    expect(await repository.read("x2.yaml")).toBe("mine\n");
  });

  it("leaves every file as it was, where the disk takes writes again at once", async () => {
    const repository = await mount([{ "a.yaml": "A1\n" }]);
    const { disk, workspace } = repository;
    await repository.pushTheirs({ "a.yaml": "A-sale\n", "x.yaml": "X-sale\n", "n.yaml": "N\n" });
    const value = await git.resolveRef({ ...disk, ref: "refs/remotes/origin/main" });
    await git.writeRef({ ...disk, ref: "refs/heads/sale", value });
    const write = disk.fs.promises.writeFile.bind(disk.fs.promises);
    const refusal = { isGiven: false };
    const spy = vi.spyOn(disk.fs.promises, "writeFile").mockImplementation(async (...args) => {
      if (String(args[0]).endsWith("n.yaml") && !refusal.isGiven) {
        refusal.isGiven = true;
        throw new Error("There is no space.");
      }
      await write(...(args as Parameters<typeof write>));
    });
    await expect(checkoutBranch(workspace, REPOSITORY, "sale")).rejects.toThrow("no space");
    spy.mockRestore();
    expect(await repository.listChanges()).toEqual([]);
    expect(await repository.read("a.yaml")).toBe("A1\n");
  });
});

describe("folders with nothing in them, where they have a file of that name", () => {
  const leaveFolders = async (repository: Awaited<ReturnType<typeof mount>>) => {
    const { mkdir } = repository.disk.fs.promises;
    for (const path of ["old", "old/empty", "old/one", "old/one/two"]) {
      await mkdir(`/${REPOSITORY}/${path}`);
    }
  };

  it.each([
    ["nothing of mine", []],
    ["a commit of mine", [{ "a.yaml": "A1\n" }]],
  ])("go, with %s", async (_name, mine: Changes[]) => {
    const repository = await mount(mine);
    await leaveFolders(repository);
    await repository.pushTheirs({ old: "now a file\n" });

    expect(await pullBranch(repository.workspace, REPOSITORY)).toBe(
      mine.length === 0 ? "updated" : "kept",
    );
    if (mine.length > 0) await repository.rebase();
    expect(await repository.read("old")).toBe("now a file\n");
    expect(await repository.listChanges()).toEqual([]);
  });

  it("stay where one of them holds a file that is in no commit", async () => {
    const repository = await mount([{ "a.yaml": "A1\n" }]);
    await leaveFolders(repository);
    await repository.apply({ "old/one/two/mine.txt": "mine\n" });
    await repository.pushTheirs({ old: "now a file\n" });

    const paths = ["old/one/two/mine.txt"];
    expect(await repository.plan()).toMatchObject({ kind: "conflict", paths });
    expect(await repository.read("old/one/two/mine.txt")).toBe("mine\n");
  });

  it("stay, all of them, where the file came after the question", async () => {
    const repository = await mount([{ "a.yaml": "A1\n" }]);
    await leaveFolders(repository);
    await repository.pushTheirs({ old: "now a file\n" });
    const outlook = await repository.plan();
    if (outlook.kind !== "clean") throw new Error(`The plan is ${outlook.kind}.`);
    await repository.apply({ "old/one/two/mine.txt": "mine\n" });

    await expect(applyRebase(repository.workspace, REPOSITORY, outlook)).rejects.toThrow();
    expect(await repository.read("old/one/two/mine.txt")).toBe("mine\n");
    const { readdir } = repository.disk.fs.promises;
    expect(await readdir(`/${REPOSITORY}/old`)).toEqual(["empty", "one"]);
  });
});

describe("a link on disk to another repository", () => {
  const NEXT = "beside";

  /** Another repository in the same browser, and one of ours whose folder `docs` is a link to it. */
  const mountBeside = async (mine: readonly Changes[], isLinkedNow: boolean) => {
    const repository = await mount(mine);
    const { workspace, disk } = repository;
    await initRepository(workspace, NEXT);
    await writeFile(workspace, NEXT, "y.yaml", "not ours\n");
    const link = async () => {
      await disk.fs.promises.unlink(`/${REPOSITORY}/docs/y.yaml`);
      await disk.fs.promises.rmdir(`/${REPOSITORY}/docs`);
      await disk.fs.promises.symlink(`../${NEXT}`, `/${REPOSITORY}/docs`);
    };
    if (isLinkedNow) await link();
    const readNext = () => readFile(workspace, NEXT, "y.yaml");
    return { ...repository, link, readNext };
  };

  it("does not lead to the file that they deleted", async () => {
    const repository = await mountBeside([{ "a.yaml": "A1\n" }], true);
    await repository.pushTheirs({ "docs/y.yaml": null });
    await repository.rebase();
    expect(await repository.readNext()).toBe("not ours\n");
  });

  it("is a question where they have a file in that folder", async () => {
    const repository = await mountBeside([{ "a.yaml": "A1\n" }], true);
    await repository.pushTheirs({ "docs/y.yaml": "Y-theirs\n" });
    expect(await repository.plan()).toMatchObject({ kind: "conflict", paths: ["docs"] });
  });

  it("stops the step where it came after the question", async () => {
    const repository = await mountBeside([{ "a.yaml": "A1\n" }], false);
    await repository.pushTheirs({ "docs/y.yaml": "Y-theirs\n" });
    const outlook = await repository.plan();
    if (outlook.kind !== "clean") throw new Error(`The plan is ${outlook.kind}.`);
    await repository.link();

    const applying = applyRebase(repository.workspace, REPOSITORY, outlook);
    await expect(applying).rejects.toThrow(/not followed/);
    expect(await repository.readNext()).toBe("not ours\n");
  });

  it("is kept where they add a file of its name", async () => {
    const repository = await mount([{ "a.yaml": "A1\n" }]);
    const { fs } = repository.disk;
    await fs.promises.symlink("a.yaml", `/${REPOSITORY}/new.yaml`);
    await repository.pushTheirs({ "new.yaml": "A1\n" });
    expect(await repository.plan()).toMatchObject({ kind: "conflict", paths: ["new.yaml"] });
  });
});

describe("a clone of a repository that had no commit", () => {
  it("takes the first commits of somebody else", async () => {
    const { disk, workspace } = await mount([]);
    const theirs = await git.resolveRef({ ...disk, ref: "HEAD" });
    await git.deleteRef({ ...disk, ref: "refs/heads/main" });
    for (const path of Object.keys(BASE)) await disk.fs.promises.unlink(`/${REPOSITORY}/${path}`);

    expect(await pullBranch(workspace, REPOSITORY)).toBe("updated");
    expect(await git.resolveRef({ ...disk, ref: "HEAD" })).toBe(theirs);
    expect(await readFile(workspace, REPOSITORY, "docs/y.yaml")).toBe("Y0\n");
    expect(await readChanges(workspace, REPOSITORY)).toEqual([]);
  });
});

describe("one side deleted what the other changed", () => {
  it("their change comes back, where I deleted the file in a commit", async () => {
    const repository = await mount([{ "x.yaml": null }, { "a.yaml": "A1\n" }]);
    await repository.pushTheirs({ "x.yaml": "X-theirs\n" });
    await repository.rebase();
    expect(await repository.read("x.yaml")).toBe("X-theirs\n");
    expect(await repository.readHead("a.yaml")).toBe("A1\n");
    expect(await repository.listChanges()).toEqual([]);
  });

  it("their change comes back, where I deleted the file with no commit", async () => {
    const repository = await mount([], { "x.yaml": null });
    await repository.pushTheirs({ "x.yaml": "X-theirs\n" });
    await repository.rebase();
    expect(await repository.read("x.yaml")).toBe("X-theirs\n");
    expect(await repository.listChanges()).toEqual([]);
  });

  it("my change stays, in a commit", async () => {
    const repository = await mount([{ "x.yaml": "X-mine\n" }]);
    await repository.pushTheirs({ "x.yaml": null });
    await repository.rebase();
    expect(await repository.readHead("x.yaml")).toBe("X-mine\n");
    expect(await repository.read("x.yaml")).toBe("X-mine\n");
  });

  it("my change stays on disk, where it is in no commit", async () => {
    const repository = await mount([], { "x.yaml": "X-mine\n" });
    await repository.pushTheirs({ "x.yaml": null });
    await repository.rebase();
    expect(await repository.read("x.yaml")).toBe("X-mine\n");
    expect(await repository.listChanges()).toEqual(["added x.yaml"]);
  });
});

describe("a step that the disk refused halfway", () => {
  it("does not bring a commit back that the person left out", async () => {
    const repository = await mount([{ "a.yaml": "A-mine\n" }]);
    await repository.pushTheirs({ "a.yaml": "A-theirs\n" });
    const outlook = await repository.plan("a.yaml");
    if (outlook.kind !== "clean") throw new Error("There is nothing else that differs.");

    const { promises } = repository.disk.fs;
    const write = promises.writeFile.bind(promises);
    const spy = vi.spyOn(promises, "writeFile").mockImplementation(async (...args) => {
      if (args[0].includes("refs/heads")) throw new Error("There is no space.");
      await write(...(args as Parameters<typeof write>));
    });
    await expect(applyRebase(repository.workspace, REPOSITORY, outlook)).rejects.toThrow(
      "no space",
    );
    spy.mockRestore();

    expect(await repository.read("a.yaml")).toBe("A-theirs\n");
    expect(await repository.plan()).toMatchObject({ kind: "conflict", paths: ["a.yaml"] });
    await repository.rebase("a.yaml");
    expect(await repository.readHead("a.yaml")).toBe("A-theirs\n");
    expect(await repository.listChanges()).toEqual([]);
  });
});

describe("a commit, beside git's own index", () => {
  const CASES: [string, Changes][] = [
    ["a change", { "a.yaml": "A1\n" }],
    ["a change in a folder", { "docs/y.yaml": "Y1\n" }],
    ["a new file in new folders", { "one/two/new.yaml": "N\n" }],
    ["a rename", { "x.yaml": null, "docs/renamed.yaml": "X0\n" }],
    ["a deletion", { "x.yaml": null }],
    ["the last file of a folder that goes", { "docs/y.yaml": null }],
    ["a runnable file that changes", { "run.sh": "echo two\n" }],
    ["a text with accents and no last line break", { "a.yaml": "título: café ☕" }],
  ];

  it.each(CASES)("has the same tree for %s", async (_name, changes) => {
    const repository = await mount([], {}, { isCloned: true });
    const { disk } = repository;
    await repository.pushTheirs({}, { "run.sh": await repository.toFile("echo\n", "100755") });
    await pullBranch(repository.workspace, REPOSITORY);
    await repository.apply(changes);
    const oid = (await repository.commitAll()) ?? "";
    expect(await repository.listChanges()).toEqual([]);
    expect(await repository.listHead()).toEqual(
      expect.arrayContaining(["160000 lib", "120000 to-docs"]),
    );

    // The commit staged the same changes, so git's own commit of the index is the one of before.
    const who = { name: "Ada", email: "ada@example.com" };
    const ofIndex = await git.commit({ ...disk, message: "x", author: who, noUpdateBranch: true });
    const readTreeOid = async (each: string) =>
      (await git.readCommit({ ...disk, oid: each })).commit.tree;
    expect(await readTreeOid(oid)).toBe(await readTreeOid(ofIndex));
  });

  it("has nothing that the list of changes does not show", async () => {
    const repository = await mount([], {}, { isCloned: true });
    const { disk } = repository;
    const before = await repository.listHead();
    await git.updateIndex({ ...disk, filepath: "lib", oid: "2".repeat(40), mode: 0o160000 });
    await git.updateIndex({ ...disk, filepath: "x.yaml", remove: true, force: true });
    await repository.apply({ "a.yaml": "A1\n" });
    expect(await repository.listChanges()).toEqual(["modified a.yaml"]);

    await repository.commitAll();
    expect(await repository.listHead()).toEqual(before);
    const { oid } = (await repository.log())[0] ?? { oid: "" };
    expect((await readFilesAt(repository.workspace, REPOSITORY, oid)).get("lib")).toEqual(LIB);
  });

  it("shows a link in place of a file, and takes it as a link", async () => {
    const repository = await mount([]);
    const { promises } = repository.disk.fs;
    await promises.unlink(`/${REPOSITORY}/x.yaml`);
    await promises.symlink("a.yaml", `/${REPOSITORY}/x.yaml`);
    expect(await repository.listChanges()).toEqual(["modified x.yaml"]);

    await repository.commitAll();
    expect(await repository.listHead()).toContain("120000 x.yaml");
    expect(await repository.readHead("x.yaml")).toBe("a.yaml");
    expect(await repository.listChanges()).toEqual([]);
  });
});

describe("a commit of one file", () => {
  it("leaves out what is staged for another one", async () => {
    const repository = await mount([], { "x.yaml": null, "a.yaml": "A1\n" });
    await repository.commitOne("a.yaml");
    expect(await repository.listHead()).toEqual([
      "100644 a.yaml",
      "100644 docs/y.yaml",
      "100644 x.yaml",
    ]);
    expect(await repository.readHead("a.yaml")).toBe("A1\n");
    expect(await repository.listChanges()).toEqual(["deleted x.yaml"]);
  });
});
