import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { commit, readLog } from "@/workspace/storage/history";
import { initRepository, readChanges, readFile, writeFile } from "@/workspace/storage/working-tree";

/**
 * A real repository, in a real filesystem, with no network and no server.
 *
 * Not a mock of git: `isomorphic-git` writes objects, refs and an index into
 * `LightningFS`, which writes them into IndexedDB. What these assert is what
 * `git` itself would say about the same directory.
 *
 * **The load-bearing case is `saving does not commit`.** Phase 31 had to commit
 * to make work durable, because there was no disk; everything that grew around
 * that — WIP-versus-checkpoint, squashing, a debounce, a floor — was scaffolding
 * around a missing filesystem. The absence of a timer is this phase's
 * deliverable, so it gets an assertion rather than a comment.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const DESIGN = "checkout.design.yaml";

/**
 * Each test gets its own workspace, so IndexedDB state cannot leak between them.
 *
 * Named after the test rather than counted, so a failure names the store it
 * happened in and two tests cannot collide by being reordered.
 */
const freshRepository = async (): Promise<{ workspace: string; repo: string }> => {
  const workspace = (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");
  const repo = "designs";
  await initRepository(workspace, repo);
  return { workspace, repo };
};

describe("a repository in the browser", () => {
  it("starts with no commits, and that is not an error", async () => {
    const { workspace, repo } = await freshRepository();

    // `log` throws on an unresolvable HEAD; a repository somebody just made is
    // an ordinary state.
    expect(await readLog(workspace, repo)).toEqual([]);
  });

  it("initialises twice without losing anything", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, DESIGN, "schema: sdc/design@2\n");
    await commit(workspace, repo, "first", AUTHOR);

    await initRepository(workspace, repo);

    expect(await readLog(workspace, repo)).toHaveLength(1);
  });
});

describe("saving is not committing", () => {
  it("writes the file and makes no commit", async () => {
    const { workspace, repo } = await freshRepository();

    await writeFile(workspace, repo, DESIGN, "schema: sdc/design@2\n");

    // The whole phase, in one assertion.
    expect(await readLog(workspace, repo)).toEqual([]);
    expect(await readFile(workspace, repo, DESIGN)).toBe("schema: sdc/design@2\n");
    expect(await readChanges(workspace, repo)).toEqual([{ path: DESIGN, kind: "added" }]);
  });

  it("keeps the last write, however many there were", async () => {
    const { workspace, repo } = await freshRepository();

    await writeFile(workspace, repo, DESIGN, "one\n");
    await writeFile(workspace, repo, DESIGN, "two\n");
    await writeFile(workspace, repo, DESIGN, "three\n");

    expect(await readFile(workspace, repo, DESIGN)).toBe("three\n");
    expect(await readLog(workspace, repo)).toEqual([]);
  });

  it("creates the directories a nested design path needs", async () => {
    const { workspace, repo } = await freshRepository();

    await writeFile(workspace, repo, "systems/payments/checkout.design.yaml", "nested\n");

    expect(await readFile(workspace, repo, "systems/payments/checkout.design.yaml")).toBe(
      "nested\n",
    );
  });
});

describe("committing is an act somebody performs", () => {
  it("records the message and the author the user gave", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, DESIGN, "schema: sdc/design@2\n");

    const oid = await commit(workspace, repo, "add the checkout design", AUTHOR);

    expect(oid).toMatch(/^[0-9a-f]{40}$/);
    const [head] = await readLog(workspace, repo);
    // Phase 29: a commit has to say the USER wrote it, not a bot.
    expect(head?.author).toEqual(AUTHOR);
    expect(head?.message).toContain("add the checkout design");
  });

  it("leaves a clean tree behind", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, DESIGN, "schema: sdc/design@2\n");
    await commit(workspace, repo, "first", AUTHOR);

    expect(await readChanges(workspace, repo)).toEqual([]);
  });

  it("refuses to make an empty commit", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, DESIGN, "schema: sdc/design@2\n");
    await commit(workspace, repo, "first", AUTHOR);

    // Nothing changed since, and an empty commit is not a thing a person meant.
    expect(await commit(workspace, repo, "again", AUTHOR)).toBeUndefined();
    expect(await readLog(workspace, repo)).toHaveLength(1);
  });

  it("sees a same-length edit in the same second, which `statusMatrix` does not", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, DESIGN, "replicas: 2\n");
    await commit(workspace, repo, "first", AUTHOR);

    // Byte-identical in LENGTH, written within the same clock second. This is
    // the case `statusMatrix` reports as unchanged: it reads the oid out of the
    // index whenever stats match, and it compares mtime at second granularity
    // without git's "racily clean" re-check. `replicas: 2` becoming
    // `replicas: 3` is exactly this shape, so the design would have been
    // impossible to commit while the disk plainly disagreed.
    await writeFile(workspace, repo, DESIGN, "replicas: 3\n");

    expect(await readChanges(workspace, repo)).toEqual([{ path: DESIGN, kind: "modified" }]);
    expect(await commit(workspace, repo, "scale up", AUTHOR)).toMatch(/^[0-9a-f]{40}$/);
    expect(await readLog(workspace, repo)).toHaveLength(2);
  });

  it("sees an edit after a commit as a modification", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, DESIGN, "schema: sdc/design@2\n");
    await commit(workspace, repo, "first", AUTHOR);

    await writeFile(workspace, repo, DESIGN, "schema: sdc/design@2\ntitle: Checkout\n");

    expect(await readChanges(workspace, repo)).toEqual([{ path: DESIGN, kind: "modified" }]);
  });

  it("commits a deletion, which `add` alone cannot stage", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, DESIGN, "schema: sdc/design@2\n");
    await commit(workspace, repo, "first", AUTHOR);

    const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
    await getWorkspaceFilesystem(workspace).promises.unlink(`/${repo}/${DESIGN}`);
    expect(await readChanges(workspace, repo)).toEqual([{ path: DESIGN, kind: "deleted" }]);

    await commit(workspace, repo, "remove it", AUTHOR);

    expect(await readChanges(workspace, repo)).toEqual([]);
    expect(await readLog(workspace, repo)).toHaveLength(2);
  });

  it("logs newest first", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, DESIGN, "one\n");
    await commit(workspace, repo, "first", AUTHOR);
    await writeFile(workspace, repo, DESIGN, "two\n");
    await commit(workspace, repo, "second", AUTHOR);

    const entries = await readLog(workspace, repo);

    expect(entries.map((each: { message: string }) => each.message.trim())).toEqual([
      "second",
      "first",
    ]);
  });
});
