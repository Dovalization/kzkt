import "fake-indexeddb/auto";

import { getConfigAll, setConfig, writeRef } from "isomorphic-git";
import { describe, expect, it, vi } from "vitest";

import { toRepositoryRoot } from "@/workspace/repository";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { readLog } from "@/workspace/storage/history";
import { readRemoteTrackingOid } from "@/workspace/storage/refs";
import { isPreMigration, readOrigin, writeOrigin } from "@/workspace/storage/remote";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";
import { ensureClone, ensureNoOldCopy } from "@/workspace/storage/workspace";

import { asCloned, ORIGIN } from "./as-cloned";

import type * as RemoteModule from "@/workspace/storage/remote";

/**
 * Giving a remote-backed design a working copy.
 *
 * **The subject changed completely and the file kept its name**, which is worth
 * saying because the old tests read as if they still applied. They fixed that
 * a snapshot held the remote's BYTES rather than a re-serialisation, and that
 * one synthetic commit recorded where it came from — behaviour that existed
 * because there was no way to obtain the remote's real objects. Opening clones
 * now, so what is left to pin is that it clones ONCE, and that everything read
 * back afterwards is git's own answer. Phase 39.5
 */

const cloneRepository = vi.fn();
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
  cloneRepository: (...args: unknown[]) => cloneRepository(...args),
}));

const BRANCH = "main";
const DESIGN = "systems/checkout.design.yaml";
const TEXT = "schema: sdc/design@2\ntitle: Checkout\n";

const freshWorkspace = (): string =>
  (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");

describe("opening a working copy of a remote design", () => {
  it("clones, because there is nothing here yet", async () => {
    const workspace = freshWorkspace();
    cloneRepository.mockReset();
    cloneRepository.mockImplementation(async () => {
      await initRepository(workspace, "designs");
    });

    const { isCloned } = await ensureClone(workspace, "designs", ORIGIN, BRANCH);

    expect(isCloned).toBe(true);
    expect(cloneRepository).toHaveBeenCalledWith(workspace, "designs", ORIGIN, BRANCH);
  });

  /*
   * The invariant that survived the substrate change unchanged, and the one
   * that matters most: opening a design a second time must not touch a working
   * tree somebody has edited since. It used to be enforced by not writing a
   * snapshot; it is enforced by not cloning, and `clone` into a directory that
   * already holds a repository would throw rather than quietly overwrite.
   */
  it("does not clone over a copy that is already here", async () => {
    const workspace = freshWorkspace();
    await asCloned(workspace, "designs", BRANCH, [{ path: DESIGN, text: TEXT }]);
    await writeFile(workspace, "designs", DESIGN, "edited by hand\n");
    cloneRepository.mockReset();

    const { isCloned } = await ensureClone(workspace, "designs", ORIGIN, BRANCH);

    expect(isCloned).toBe(false);
    expect(cloneRepository).not.toHaveBeenCalled();
    expect(await readFile(workspace, "designs", DESIGN)).toBe("edited by hand\n");
  });

  it("leaves the history it found alone", async () => {
    const workspace = freshWorkspace();
    await asCloned(workspace, "designs", BRANCH, [{ path: DESIGN, text: TEXT }]);

    await ensureClone(workspace, "designs", ORIGIN, BRANCH);

    expect((await readLog(workspace, "designs")).length).toBe(1);
  });
});

describe("what the remote is at", () => {
  it("answers with the commit both sides have", async () => {
    const workspace = freshWorkspace();
    const oid = await asCloned(workspace, "designs", BRANCH, [{ path: DESIGN, text: TEXT }]);

    expect(await readRemoteTrackingOid(workspace, "designs", BRANCH)).toBe(oid);
  });

  /*
   * A local-only branch. `undefined` is a real state rather than a missing
   * value — there is no `refs/remotes/origin/<branch>` because the remote has
   * never had this branch, which is exactly what "not published yet" means.
   */
  it("answers with nothing for a branch the remote has never had", async () => {
    const workspace = freshWorkspace();
    await asCloned(workspace, "designs", BRANCH, [{ path: DESIGN, text: TEXT }]);

    expect(await readRemoteTrackingOid(workspace, "designs", "sale-prep")).toBeUndefined();
  });
});

describe("where a working copy came from", () => {
  it("reads back what it recorded", async () => {
    const workspace = freshWorkspace();
    await asCloned(workspace, "designs", BRANCH, [{ path: DESIGN, text: TEXT }]);

    expect(await readOrigin(workspace, "designs")).toEqual(ORIGIN);
  });

  it("answers with nothing for a repository that has no remote", async () => {
    const workspace = freshWorkspace();
    await initRepository(workspace, "designs");

    expect(await readOrigin(workspace, "designs")).toBeUndefined();
  });

  it("answers with nothing for a remote address that names no Git provider", async () => {
    const workspace = freshWorkspace();
    await initRepository(workspace, "designs");
    await setConfig({
      fs: getWorkspaceFilesystem(workspace),
      dir: toRepositoryRoot("designs"),
      path: "remote.origin.url",
      value: "https://github.com/acme/platform.git",
    });

    expect(await readOrigin(workspace, "designs")).toBeUndefined();
  });

  it("is idempotent, so a second open does not double anything", async () => {
    const workspace = freshWorkspace();
    await asCloned(workspace, "designs", BRANCH, [{ path: DESIGN, text: TEXT }]);

    await writeOrigin(workspace, "designs", ORIGIN);

    const urls = await getConfigAll({
      fs: getWorkspaceFilesystem(workspace),
      dir: toRepositoryRoot("designs"),
      path: "remote.origin.url",
    });
    expect(urls).toHaveLength(1);
    expect(await readOrigin(workspace, "designs")).toEqual(ORIGIN);
  });
});

describe("a working copy from before the clone", () => {
  it("is known by a ref under refs/kzkt", async () => {
    const workspace = freshWorkspace();
    const oid = await asCloned(workspace, "designs", BRANCH, [{ path: DESIGN, text: TEXT }]);
    expect(await isPreMigration(workspace, "designs")).toBe(false);

    await writeRef({
      fs: getWorkspaceFilesystem(workspace),
      dir: toRepositoryRoot("designs"),
      ref: "refs/kzkt/remote/main",
      value: oid,
    });

    expect(await isPreMigration(workspace, "designs")).toBe(true);
  });

  it("is replaced once where two tabs find it, and an edit made after that stays", async () => {
    const workspace = freshWorkspace();
    const value = await asCloned(workspace, "designs", BRANCH, [{ path: "old.yaml", text: "old" }]);
    const at = { fs: getWorkspaceFilesystem(workspace), dir: toRepositoryRoot("designs") };
    await writeRef({ ...at, ref: "refs/kzkt/remote/main", value });
    cloneRepository.mockReset();
    cloneRepository.mockImplementation(async (workspaceId: string) => {
      await asCloned(workspaceId, "designs", BRANCH, [{ path: DESIGN, text: TEXT }]);
    });

    const first = ensureNoOldCopy(workspace, "designs", ORIGIN, BRANCH).then(async () => {
      await writeFile(workspace, "designs", DESIGN, `${TEXT}# edited\n`);
    });
    const second = ensureNoOldCopy(workspace, "designs", ORIGIN, BRANCH);
    await Promise.all([first, second]);

    expect(cloneRepository).toHaveBeenCalledTimes(1);
    expect(await readFile(workspace, "designs", "old.yaml")).toBeUndefined();
    expect(await readFile(workspace, "designs", DESIGN)).toBe(`${TEXT}# edited\n`);
  });

  it("is not removed in the middle of a step of git of another tab", async () => {
    const workspace = freshWorkspace();
    const value = await asCloned(workspace, "designs", BRANCH, [{ path: "old.yaml", text: "old" }]);
    const at = { fs: getWorkspaceFilesystem(workspace), dir: toRepositoryRoot("designs") };
    await writeRef({ ...at, ref: "refs/kzkt/remote/main", value });
    cloneRepository.mockReset();
    const step = { finish: () => {} };
    const theirs = runInRepositoryTurn(
      workspace,
      "designs",
      () =>
        new Promise<void>((resolve) => {
          step.finish = resolve;
        }),
    );

    const replacing = ensureNoOldCopy(workspace, "designs", ORIGIN, BRANCH);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await readFile(workspace, "designs", "old.yaml")).toBe("old");
    step.finish();
    await Promise.all([theirs, replacing]);
    expect(await readFile(workspace, "designs", "old.yaml")).toBeUndefined();
  });
});

/**
 * The repository page clones when it opens, and "New design" can be pressed before that clone ends.
 * Both wrote into one directory, so a new design could vanish, and a clone that failed late took a
 * commit that nobody had sent with it.
 */
describe("two callers that open one working copy at the same time", () => {
  /** Long enough for a second clone to start, if nothing held it back. */
  const TIME_TO_START_MS = 50;

  const holdFirstClone = () => {
    const first: { resolve: () => void; reject: (error: Error) => void } = {
      resolve: () => {},
      reject: () => {},
    };
    const firstEnds = new Promise<void>((resolve, reject) => {
      first.resolve = resolve;
      first.reject = reject;
    });
    const cloneNow = async (workspaceId: string) => {
      await asCloned(workspaceId, "designs", BRANCH, [{ path: DESIGN, text: TEXT }]);
    };
    cloneRepository.mockReset();
    cloneRepository.mockImplementationOnce(async (workspaceId: string) => {
      await firstEnds;
      await cloneNow(workspaceId);
    });
    cloneRepository.mockImplementation(cloneNow);
    return first;
  };

  it("clone once, and the second one waits for the clone of the first", async () => {
    const workspace = freshWorkspace();
    const first = holdFirstClone();

    const page = ensureClone(workspace, "designs", ORIGIN, BRANCH);
    const newDesign = ensureClone(workspace, "designs", ORIGIN, BRANCH);
    first.resolve();

    expect(await Promise.all([page, newDesign])).toEqual([{ isCloned: true }, { isCloned: false }]);
    expect(cloneRepository).toHaveBeenCalledTimes(1);
  });

  it("give the second one a clone of its own where the first clone fails", async () => {
    const workspace = freshWorkspace();
    const first = holdFirstClone();

    const page = ensureClone(workspace, "designs", ORIGIN, BRANCH);
    const newDesign = ensureClone(workspace, "designs", ORIGIN, BRANCH);
    await new Promise((resolve) => setTimeout(resolve, TIME_TO_START_MS));
    expect(cloneRepository).toHaveBeenCalledTimes(1);
    first.reject(new Error("the network went away"));

    await expect(page).rejects.toThrow("the network went away");
    expect(await newDesign).toEqual({ isCloned: true });
    expect(await readFile(workspace, "designs", DESIGN)).toBe(TEXT);
  });

  it("do not wait for a clone of another repository", async () => {
    const workspace = freshWorkspace();
    const first = holdFirstClone();

    const slow = ensureClone(workspace, "designs", ORIGIN, BRANCH);
    const other = ensureClone(`${workspace}-other`, "designs", ORIGIN, BRANCH);

    expect(await other).toEqual({ isCloned: true });
    first.resolve();
    await slow;
  });
});
