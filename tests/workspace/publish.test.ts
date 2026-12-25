import "fake-indexeddb/auto";

import { describe, expect, it, vi } from "vitest";

import { markWritePending } from "@/shared/infra/unload-warning";
import { commit, readLog } from "@/workspace/storage/history";
import { checkoutBranch, createBranch } from "@/workspace/storage/refs";
import { readOrigin, writeOrigin } from "@/workspace/storage/remote";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";
import { publishTo } from "@/workspace/storage/workspace";
import { findDesignRepository, readRepositories } from "@/workspace/storage/workspace";

import type * as RemoteModule from "@/workspace/storage/remote";

/**
 * Giving a design that lives here somewhere to go.
 *
 * **Half of what this file tested stopped being possible.** Publishing used to
 * replay a history through the provider port one commit at a time, so there
 * were tests for the order it read them in, the messages they carried, and —
 * the one that mattered — what happens when four of eleven land: the local copy
 * had to stay, holding the commits that existed nowhere else. A packfile is one
 * exchange. It lands or it throws, so "partly published" is not a state this
 * can reach and there is nothing left to assert about it.
 *
 * `remote.ts` is stubbed because it is the only module in this context that
 * touches the wire, which is the whole benefit of it being one module.
 */

const pushBranch = vi.fn();
/*
 * **`importActual` and override only the wire.** `remote.ts` holds the origin's
 * identity as well as the operations that reach it, and `writeOrigin` /
 * `readOrigin` are ordinary config reads that these tests want to really run. A
 * factory listing exports by hand would silently return `undefined` for the
 * ones it forgot, which is a throw at the call site rather than a failed
 * assertion.
 */
vi.mock("@/workspace/storage/remote", async (importActual) => ({
  ...(await importActual<typeof RemoteModule>()),
  pushBranch: (...args: unknown[]) => pushBranch(...args),
}));

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const DESIGN = "scratch.design.yaml";
const ORIGIN = { gitProvider: "github", host: "github.com", projectPath: "acme/platform" };

const freshWorkspace = (): string =>
  (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");

/** A design with no remote: committed, and going nowhere yet. */
const scratch = async (workspace: string, id: string): Promise<void> => {
  await initRepository(workspace, id);
  await writeFile(workspace, id, DESIGN, "replicas: 1\n");
  await commit(workspace, id, "Add design: Scratch", AUTHOR);
};

describe("publishing a design that had no remote", () => {
  it("records the origin before pushing, because that is where the push reads it", async () => {
    const workspace = freshWorkspace();
    await scratch(workspace, "local-1");
    pushBranch.mockReset();

    const recordedWhenPushed: (string | undefined)[] = [];
    pushBranch.mockImplementation(async () => {
      recordedWhenPushed.push((await readOrigin(workspace, "local-1"))?.projectPath);
    });

    await publishTo(workspace, "local-1", ORIGIN, "main");

    // Not an ordering preference: `push` resolves `remote.origin.url` from
    // config, so an origin recorded afterwards would be a push to nowhere.
    expect(recordedWhenPushed).toEqual(["acme/platform"]);
  });

  it("pushes the branch it is actually on", async () => {
    const workspace = freshWorkspace();
    await scratch(workspace, "local-2");
    pushBranch.mockReset();

    const { branch } = await publishTo(workspace, "local-2", ORIGIN, "trunk");

    // `main`, from the repository, rather than `trunk` from the argument: the
    // fallback is for a repository with no current branch, not an override.
    expect(branch).toBe("main");
    expect(pushBranch).toHaveBeenCalledWith(workspace, "local-2", "main");
  });

  it("lets go of the local copy, because the remote has its history now", async () => {
    const workspace = freshWorkspace();
    await scratch(workspace, "local-3");
    pushBranch.mockReset();

    await publishTo(workspace, "local-3", ORIGIN, "main");

    expect((await readRepositories(workspace)).map((each) => each.repository.id)).not.toContain(
      "local-3",
    );
  });

  /*
   * The failure that used to need a partial-success protocol. A push that
   * throws leaves everything exactly where it was — most importantly the local
   * copy, which still holds the only version of this work.
   */
  it("keeps the local copy when the push does not land", async () => {
    const workspace = freshWorkspace();
    await scratch(workspace, "local-4");
    pushBranch.mockReset();
    pushBranch.mockRejectedValue(new Error("non-fast-forward"));

    await expect(publishTo(workspace, "local-4", ORIGIN, "main")).rejects.toThrow(
      "non-fast-forward",
    );
    expect((await readRepositories(workspace)).map((each) => each.repository.id)).toContain(
      "local-4",
    );
  });

  it("says that the repository is in use where it has commits of its own", async () => {
    const workspace = freshWorkspace();
    await scratch(workspace, "local-11");
    pushBranch.mockReset();
    pushBranch.mockRejectedValue(
      Object.assign(new Error("Push rejected"), { code: "PushRejectedError" }),
    );

    await expect(publishTo(workspace, "local-11", ORIGIN, "main")).rejects.toMatchObject({
      code: "repository-in-use",
      facts: { branch: "main" },
    });
  });

  it("has no origin after a push that does not land, as before it", async () => {
    const workspace = freshWorkspace();
    await scratch(workspace, "local-5");
    pushBranch.mockReset();
    pushBranch.mockRejectedValue(new Error("non-fast-forward"));

    await expect(publishTo(workspace, "local-5", ORIGIN, "main")).rejects.toThrow();

    expect(await readOrigin(workspace, "local-5")).toBeUndefined();
    expect(await findDesignRepository(workspace, "scratch")).toBe("local-5");
  });

  /* A refused push used to leave the origin behind, so these exist in browsers today. */
  it("finds a design that an earlier refused push hid, and publishes it", async () => {
    const workspace = freshWorkspace();
    await scratch(workspace, "local-6");
    await writeOrigin(workspace, "local-6", { ...ORIGIN, projectPath: "acme/first-choice" });
    pushBranch.mockReset();

    expect(await findDesignRepository(workspace, "scratch")).toBe("local-6");
    const [listed] = await readRepositories(workspace);
    expect(listed?.origin).toBeUndefined();
    expect(listed?.repository.name).toBe("scratch");

    await publishTo(workspace, "local-6", ORIGIN, "main");
    expect(await readRepositories(workspace)).toEqual([]);
  });
});

describe("work that publishing would lose", () => {
  it("refuses changes that are not committed, before it writes or sends anything", async () => {
    const workspace = freshWorkspace();
    await scratch(workspace, "local-7");
    await writeFile(workspace, "local-7", DESIGN, "replicas: 9\n");
    pushBranch.mockReset();

    await expect(publishTo(workspace, "local-7", ORIGIN, "main")).rejects.toThrow(
      "Your changes on main are not committed.",
    );

    expect(pushBranch).not.toHaveBeenCalled();
    expect(await readOrigin(workspace, "local-7")).toBeUndefined();
    expect(await readFile(workspace, "local-7", DESIGN)).toBe("replicas: 9\n");
  });

  it("waits for an edit that is still on its way to the disk, and refuses it too", async () => {
    const workspace = freshWorkspace();
    await scratch(workspace, "local-8");
    pushBranch.mockReset();
    const land = markWritePending();

    const publishing = publishTo(workspace, "local-8", ORIGIN, "main").catch(
      (error: unknown) => (error as Error).message,
    );
    await writeFile(workspace, "local-8", DESIGN, "replicas: 9\n");
    land();

    expect(await publishing).toContain("Your changes on main are not committed.");
    expect(pushBranch).not.toHaveBeenCalled();
  });

  it("keeps the copy here where another branch has commits that were not sent", async () => {
    const workspace = freshWorkspace();
    await scratch(workspace, "local-9");
    await createBranch(workspace, "local-9", "draft");
    await checkoutBranch(workspace, "local-9", "draft");
    await writeFile(workspace, "local-9", DESIGN, "replicas: 9\n");
    await commit(workspace, "local-9", "Try nine", AUTHOR);
    await checkoutBranch(workspace, "local-9", "main");
    pushBranch.mockReset();

    const published = await publishTo(workspace, "local-9", ORIGIN, "main");

    expect(published).toEqual({ branch: "main", keptBranches: ["draft"] });
    // A design with no remote still, or no list would show it and no address would find it.
    expect(await readOrigin(workspace, "local-9")).toBeUndefined();
    expect(await findDesignRepository(workspace, "scratch")).toBe("local-9");
    await checkoutBranch(workspace, "local-9", "draft");
    expect((await readLog(workspace, "local-9"))[0]?.message).toBe("Try nine");
  });

  it("lets go of the copy where every other branch is already in what was sent", async () => {
    const workspace = freshWorkspace();
    await scratch(workspace, "local-10");
    await createBranch(workspace, "local-10", "draft");
    await checkoutBranch(workspace, "local-10", "main");
    pushBranch.mockReset();

    expect((await publishTo(workspace, "local-10", ORIGIN, "main")).keptBranches).toEqual([]);
    expect(await readRepositories(workspace)).toEqual([]);
  });
});
