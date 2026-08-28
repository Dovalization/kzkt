import "fake-indexeddb/auto";

import { describe, expect, it, vi } from "vitest";

import { commit } from "@/workspace/storage/history";
import { readOrigin } from "@/workspace/storage/remote";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";
import { publishTo } from "@/workspace/storage/workspace";
import { readRepositories } from "@/workspace/storage/workspace";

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
 * identity as well as the operations that reach it, and `recordOrigin` /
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
});
