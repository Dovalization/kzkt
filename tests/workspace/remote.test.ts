import "fake-indexeddb/auto";

import { describe, expect, it, vi } from "vitest";

import { readLog } from "@/workspace/storage/history";
import { readRemoteTrackingOid } from "@/workspace/storage/refs";
import { readOrigin, writeOrigin } from "@/workspace/storage/remote";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";
import { ensureClone } from "@/workspace/storage/workspace";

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
    await asCloned(workspace, "designs", BRANCH, [{ path: DESIGN, text: TEXT }]);

    expect(await readOrigin(workspace, "absent")).toBeUndefined();
  });

  it("is idempotent, so a second open does not double anything", async () => {
    const workspace = freshWorkspace();
    await asCloned(workspace, "designs", BRANCH, [{ path: DESIGN, text: TEXT }]);

    await writeOrigin(workspace, "designs", ORIGIN);
    expect(await readOrigin(workspace, "designs")).toEqual(ORIGIN);
  });
});
