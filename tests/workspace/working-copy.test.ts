import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { commits } from "@/workspace/storage/history";
import { openWorkingCopy, readRemoteBase } from "@/workspace/storage/working-copy";
import { changes, readFile, writeFile } from "@/workspace/storage/working-tree";

/**
 * Giving a remote-backed design a working tree, once.
 *
 * The two things worth pinning are that the snapshot holds the remote's BYTES
 * rather than a re-serialisation, and that opening a design twice cannot
 * overwrite work somebody did in between.
 */

const BRANCH = "main";
const DESIGN = "systems/checkout.design.yaml";
const REMOTE_TEXT = "schema: sdc/design@2\ntitle: Checkout\n";

const freshWorkspace = (): string =>
  (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");

describe("opening a working copy of a remote design", () => {
  it("writes the remote's files and one commit that says so", async () => {
    const workspace = freshWorkspace();

    const { created } = await openWorkingCopy(workspace, "designs", BRANCH, [
      { path: DESIGN, text: REMOTE_TEXT },
    ]);

    expect(created).toBe(true);
    expect(await readFile(workspace, "designs", DESIGN)).toBe(REMOTE_TEXT);
    expect(await commits(workspace, "designs")).toHaveLength(1);
  });

  it("leaves a clean tree, so opening a design shows no phantom diff", async () => {
    const workspace = freshWorkspace();

    await openWorkingCopy(workspace, "designs", BRANCH, [{ path: DESIGN, text: REMOTE_TEXT }]);

    // The blob has to hash to what the remote holds. Re-serialising the model
    // instead would surface every formatting difference as a change nobody made.
    expect(await changes(workspace, "designs")).toEqual([]);
  });

  it("does not attribute the snapshot to a person", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, [{ path: DESIGN, text: REMOTE_TEXT }]);

    const [snapshot] = await commits(workspace, "designs");

    // Phase 29's rule is about commits the user WRITES. Nobody wrote this one.
    expect(snapshot?.author.name).toBe("kzkt");
    expect(snapshot?.message).toContain("not a person");
  });

  it("records what the remote was believed to hold", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, [{ path: DESIGN, text: REMOTE_TEXT }]);

    const [snapshot] = await commits(workspace, "designs");

    expect(await readRemoteBase(workspace, "designs", BRANCH)).toBe(snapshot?.oid);
  });

  it("has no remote-tracking ref for a branch it never snapshotted", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, [{ path: DESIGN, text: REMOTE_TEXT }]);

    expect(await readRemoteBase(workspace, "designs", "other")).toBeUndefined();
  });
});

describe("opening a design that already has a working tree", () => {
  it("keeps uncommitted work rather than overwriting it", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, [{ path: DESIGN, text: REMOTE_TEXT }]);
    await writeFile(workspace, "designs", DESIGN, "schema: sdc/design@2\ntitle: Edited\n");

    const { created } = await openWorkingCopy(workspace, "designs", BRANCH, [
      { path: DESIGN, text: REMOTE_TEXT },
    ]);

    // The whole reason this is idempotent: a second open must not throw away
    // an edit somebody made and has not committed.
    expect(created).toBe(false);
    expect(await readFile(workspace, "designs", DESIGN)).toBe(
      "schema: sdc/design@2\ntitle: Edited\n",
    );
    expect(await changes(workspace, "designs")).toEqual([{ path: DESIGN, kind: "modified" }]);
  });

  it("does not overwrite the working tree when the remote has moved on", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, [{ path: DESIGN, text: REMOTE_TEXT }]);
    await writeFile(workspace, "designs", DESIGN, "schema: sdc/design@2\ntitle: Mine\n");

    // Somebody else committed to the remote in the meantime, so `openWorkingCopy`
    // is handed different bytes than last time. The local copy is the one being
    // worked in and stays — reconciling the two is push and pull, Phase 33.
    const { created } = await openWorkingCopy(workspace, "designs", BRANCH, [
      { path: DESIGN, text: "schema: sdc/design@2\ntitle: Theirs\n" },
    ]);

    expect(created).toBe(false);
    expect(await readFile(workspace, "designs", DESIGN)).toBe(
      "schema: sdc/design@2\ntitle: Mine\n",
    );
    expect(await commits(workspace, "designs")).toHaveLength(1);
  });
});
