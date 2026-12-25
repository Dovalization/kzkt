import "fake-indexeddb/auto";

import { checkout, writeRef } from "isomorphic-git";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toOldRepositoryId, toRepositoryId } from "@/workspace/repository";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit, readHeadOid, readLog } from "@/workspace/storage/history";
import { createDesignInRepository } from "@/workspace/storage/new-design";
import { checkoutBranch, createBranch, readCurrentBranch } from "@/workspace/storage/refs";
import { readChanges, readFile, readFileAt, writeFile } from "@/workspace/storage/working-tree";

import { asCloned, ORIGIN } from "./as-cloned";

import type * as RemoteModule from "@/workspace/storage/remote";

/** A new design in a repository that this browser holds already, which is where work can be lost. */

const pushBranch = vi.fn();
const fetchRemote = vi.fn();
vi.mock("@/workspace/storage/remote", async (importActual) => ({
  ...(await importActual<typeof RemoteModule>()),
  pushBranch: (...args: unknown[]) => pushBranch(...args),
  fetchRemote: (...args: unknown[]) => fetchRemote(...args),
}));

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const ID = toRepositoryId(ORIGIN);
const TAKEN = "checkout.design.yaml";
const OTHER = "search.design.yaml";

const freshWorkspace = (): string =>
  (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");

const seed = async (): Promise<string> => {
  const workspace = freshWorkspace();
  await asCloned(workspace, ID, "main", [
    { path: TAKEN, text: "title: Ours\n" },
    { path: OTHER, text: "title: Search\n" },
  ]);
  return workspace;
};

const create = (workspaceId: string, designPath: string) =>
  createDesignInRepository({
    workspaceId,
    origin: ORIGIN,
    branch: "main",
    designPath,
    title: "New one",
    author: AUTHOR,
  });

/** Somebody pushes a file, and this copy hears about it at its next fetch. */
const remoteGets = async (workspace: string, path: string, text: string): Promise<void> => {
  const git = { fs: getWorkspaceFilesystem(workspace), dir: `/${ID}` };
  const before = await readHeadOid(workspace, ID);
  await writeFile(workspace, ID, path, text);
  const theirs = await commit(workspace, ID, `Their ${path}`, AUTHOR);
  await writeRef({ ...git, ref: "refs/heads/main", value: before ?? "", force: true });
  await checkout({ ...git, ref: "main", force: true });
  fetchRemote.mockImplementation(async () => {
    await writeRef({ ...git, ref: "refs/remotes/origin/main", value: theirs ?? "", force: true });
  });
};

beforeEach(() => {
  pushBranch.mockReset();
  fetchRemote.mockReset();
});

describe("a new design in a repository", () => {
  it("does not take the name of a link", async () => {
    const workspace = await seed();
    const fs = getWorkspaceFilesystem(workspace).promises;
    await fs.symlink(TAKEN, `/${ID}/linked.design.yaml`);

    await expect(create(workspace, "linked.design.yaml")).rejects.toMatchObject({
      code: "name-taken",
    });
    expect(await readFile(workspace, ID, TAKEN)).toBe("title: Ours\n");
  });

  it("goes into the clone that is here, also where its folder is an older one", async () => {
    const workspace = freshWorkspace();
    const oldId = toOldRepositoryId(ORIGIN);
    await asCloned(workspace, oldId, "main", [{ path: TAKEN, text: "title: Ours\n" }]);

    await create(workspace, "new.design.yaml");

    expect(await readFile(workspace, oldId, "new.design.yaml")).toContain("title: New one");
    expect(pushBranch).toHaveBeenCalledWith(workspace, oldId, "main");
  });

  it("is committed and pushed on the branch it is asked for", async () => {
    const workspace = await seed();

    expect(await create(workspace, "new-one.design.yaml")).toEqual({ design: "new-one" });

    expect(pushBranch).toHaveBeenCalledWith(workspace, ID, "main");
    const head = (await readHeadOid(workspace, ID)) ?? "";
    expect(await readFileAt(workspace, ID, head, "new-one.design.yaml")).toContain("New one");
  });

  it("refuses the name of a design that is there, and leaves that design alone", async () => {
    const workspace = await seed();

    await expect(create(workspace, TAKEN)).rejects.toThrow(
      "There is a design called checkout already. Give this one another name.",
    );
    expect(await readFile(workspace, ID, TAKEN)).toBe("title: Ours\n");
    expect(pushBranch).not.toHaveBeenCalled();
  });

  it("refuses a name that somebody pushed since this browser last looked", async () => {
    const workspace = await seed();
    await remoteGets(workspace, "new-one.design.yaml", "title: Theirs\n");

    await expect(create(workspace, "new-one.design.yaml")).rejects.toThrow(
      "There is a design called new-one already.",
    );
    expect(await readFile(workspace, ID, "new-one.design.yaml")).toBe("title: Theirs\n");
  });

  it("starts from what the repository holds now, so the push is not refused", async () => {
    const workspace = await seed();
    await remoteGets(workspace, "theirs.design.yaml", "title: Theirs\n");

    await create(workspace, "new-one.design.yaml");

    expect((await readLog(workspace, ID)).map(({ message }) => message)).toEqual([
      "Add design: New one",
      "Their theirs.design.yaml",
      "Add 2 file(s)",
    ]);
  });

  it("goes on the branch that is pushed, and not on the one that a person left open", async () => {
    const workspace = await seed();
    await createBranch(workspace, ID, "draft");
    await checkoutBranch(workspace, ID, "draft");
    const draft = await readHeadOid(workspace, ID);

    await create(workspace, "new-one.design.yaml");

    expect(await readCurrentBranch(workspace, ID)).toBe("main");
    await checkoutBranch(workspace, ID, "draft");
    expect(await readHeadOid(workspace, ID)).toBe(draft);
  });

  it("refuses to leave a branch with changes that are not committed", async () => {
    const workspace = await seed();
    await createBranch(workspace, ID, "draft");
    await checkoutBranch(workspace, ID, "draft");
    await writeFile(workspace, ID, OTHER, "title: Edited\n");

    await expect(create(workspace, "new-one.design.yaml")).rejects.toThrow(
      "Your changes on draft are not committed. Commit them first, then try again.",
    );
    expect(await readFile(workspace, ID, OTHER)).toBe("title: Edited\n");
  });

  it("refuses where the remote moved past work that is not committed here", async () => {
    const workspace = await seed();
    await remoteGets(workspace, "theirs.design.yaml", "title: Theirs\n");
    await writeFile(workspace, ID, OTHER, "title: Edited\n");

    await expect(create(workspace, "new-one.design.yaml")).rejects.toThrow("sync first");
    expect(await readFile(workspace, ID, OTHER)).toBe("title: Edited\n");
    expect(pushBranch).not.toHaveBeenCalled();
  });

  it("leaves nothing behind when the push fails, so the same name can be tried again", async () => {
    const workspace = await seed();
    const before = await readHeadOid(workspace, ID);
    await writeFile(workspace, ID, OTHER, "title: Edited\n");
    pushBranch.mockRejectedValueOnce(new Error("network"));

    await expect(create(workspace, "new-one.design.yaml")).rejects.toThrow("network");

    expect(await readHeadOid(workspace, ID)).toBe(before);
    expect((await readChanges(workspace, ID)).map(({ path }) => path)).toEqual([OTHER]);
    expect(await create(workspace, "new-one.design.yaml")).toEqual({ design: "new-one" });
  });

  it("keeps a commit that another tab made on top while the push failed", async () => {
    const workspace = await seed();
    pushBranch.mockImplementationOnce(async () => {
      await writeFile(workspace, ID, OTHER, "title: Edited\n");
      await commit(workspace, ID, "Of the other tab", AUTHOR);
      throw new Error("network");
    });

    await expect(create(workspace, "new-one.design.yaml")).rejects.toThrow("network");

    const [last] = await readLog(workspace, ID);
    expect(last?.message).toBe("Of the other tab");
    expect(await readChanges(workspace, ID)).toEqual([]);
  });
});
