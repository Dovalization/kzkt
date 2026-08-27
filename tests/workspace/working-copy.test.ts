import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { commits } from "@/workspace/storage/history";
import {
  markCommitPushed,
  markPushed,
  openWorkingCopy,
  readPushedShas,
  readRemoteBase,
  readRemoteSha,
} from "@/workspace/storage/working-copy";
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
const REMOTE_SHA = "fffffffffffffffffffffffffffffffffffffff1";

/** The remote's branch as the server read it: a commit, and what it holds. */
const REMOTE = { sha: REMOTE_SHA, files: [{ path: DESIGN, text: REMOTE_TEXT }] };

const freshWorkspace = (): string =>
  (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");

describe("opening a working copy of a remote design", () => {
  it("writes the remote's files and one commit that says so", async () => {
    const workspace = freshWorkspace();

    const { created } = await openWorkingCopy(workspace, "designs", BRANCH, REMOTE);

    expect(created).toBe(true);
    expect(await readFile(workspace, "designs", DESIGN)).toBe(REMOTE_TEXT);
    expect(await commits(workspace, "designs")).toHaveLength(1);
  });

  it("leaves a clean tree, so opening a design shows no phantom diff", async () => {
    const workspace = freshWorkspace();

    await openWorkingCopy(workspace, "designs", BRANCH, REMOTE);

    // The blob has to hash to what the remote holds. Re-serialising the model
    // instead would surface every formatting difference as a change nobody made.
    expect(await changes(workspace, "designs")).toEqual([]);
  });

  it("does not attribute the snapshot to a person", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, REMOTE);

    const [snapshot] = await commits(workspace, "designs");

    // Phase 29's rule is about commits the user WRITES. Nobody wrote this one.
    expect(snapshot?.author.name).toBe("kzkt");
    expect(snapshot?.message).toContain("not a person");
  });

  it("records what the remote was believed to hold", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, REMOTE);

    const [snapshot] = await commits(workspace, "designs");

    expect(await readRemoteBase(workspace, "designs", BRANCH)).toBe(snapshot?.oid);
  });

  it("records what the remote calls that commit, beside what we call it", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, REMOTE);

    const [snapshot] = await commits(workspace, "designs");

    // Two names for one commit, and neither answers the other's question: the
    // oid is the boundary of what is unpushed, the sha is what a push builds on.
    expect(await readRemoteBase(workspace, "designs", BRANCH)).toBe(snapshot?.oid);
    expect(await readRemoteSha(workspace, "designs", BRANCH)).toBe(REMOTE_SHA);
  });

  it("records the pair for a branch with digits in its name", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, REMOTE);
    const [snapshot] = await commits(workspace, "designs");

    await markPushed(
      workspace,
      "designs",
      "phase-33-branch-push",
      snapshot?.oid ?? "",
      "d".repeat(40),
    );

    /*
     * This is where the sha lived in git CONFIG, and `isomorphic-git` validates
     * a config variable name with `/^[A-Za-z][A-Za-z-]*$/` — no digits, where
     * real git allows them. So the write was dropped with no error, and a
     * branch with a number in its name could be committed to and never pushed.
     * Branch names carry digits all the time; a ref namespace takes the same
     * characters a branch name does.
     */
    expect(await readRemoteSha(workspace, "designs", "phase-33-branch-push")).toBe("d".repeat(40));
  });

  it("has no remote-tracking ref for a branch it never snapshotted", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, REMOTE);

    expect(await readRemoteBase(workspace, "designs", "other")).toBeUndefined();
  });
});

describe("opening a design that already has a working tree", () => {
  it("keeps uncommitted work rather than overwriting it", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, REMOTE);
    await writeFile(workspace, "designs", DESIGN, "schema: sdc/design@2\ntitle: Edited\n");

    const { created } = await openWorkingCopy(workspace, "designs", BRANCH, REMOTE);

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
    await openWorkingCopy(workspace, "designs", BRANCH, REMOTE);
    await writeFile(workspace, "designs", DESIGN, "schema: sdc/design@2\ntitle: Mine\n");

    // Somebody else committed to the remote in the meantime, so `openWorkingCopy`
    // is handed different bytes than last time. The local copy is the one being
    // worked in and stays — reconciling the two is push and pull, Phase 33.
    const { created } = await openWorkingCopy(workspace, "designs", BRANCH, {
      sha: "fffffffffffffffffffffffffffffffffffffff2",
      files: [{ path: DESIGN, text: "schema: sdc/design@2\ntitle: Theirs\n" }],
    });

    expect(created).toBe(false);
    expect(await readFile(workspace, "designs", DESIGN)).toBe(
      "schema: sdc/design@2\ntitle: Mine\n",
    );
    expect(await commits(workspace, "designs")).toHaveLength(1);
  });

  it("keeps the sha this copy forked from, rather than adopting the newer one", async () => {
    const workspace = freshWorkspace();
    await openWorkingCopy(workspace, "designs", BRANCH, REMOTE);

    await openWorkingCopy(workspace, "designs", BRANCH, {
      sha: "fffffffffffffffffffffffffffffffffffffff2",
      files: [{ path: DESIGN, text: "schema: sdc/design@2\ntitle: Theirs\n" }],
    });

    /*
     * The safety property behind the whole push path. This copy's commits were
     * built on `ffffff1`; recording `ffffff2` because the page happened to see
     * it would let a replay build them on a stranger's work and undo it. Left
     * alone, the provider answers `stale` and the branch having moved is
     * discovered by the write being refused.
     */
    expect(await readRemoteSha(workspace, "designs", BRANCH)).toBe(REMOTE_SHA);
  });
});

/**
 * What a local commit became on the remote.
 *
 * **The only true sha this app can name.** A local oid is not the sha that
 * lands — push replays commits and the remote mints its own — and
 * `docs/BROWSER-GIT.md` established by experiment that no reachable API makes
 * the two equal: GitHub's JSON normalises away the timezone offset git hashes,
 * and its wire protocol sends no CORS headers. The pairing is knowable only
 * because the provider answers a push with it.
 */
describe("the sha a commit landed under", () => {
  it("comes back for a commit that was pushed", async () => {
    const workspaceId = "pushed-shas";
    await markCommitPushed(workspaceId, "repo", "a".repeat(40), "b".repeat(40));

    const found = await readPushedShas(workspaceId, "repo", ["a".repeat(40)]);

    expect(found.get("a".repeat(40))).toBe("b".repeat(40));
  });

  it("is ABSENT for one that was not, rather than undefined", async () => {
    const workspaceId = "pushed-shas-absent";
    await markCommitPushed(workspaceId, "repo", "a".repeat(40), "b".repeat(40));

    const found = await readPushedShas(workspaceId, "repo", ["a".repeat(40), "c".repeat(40)]);

    // Presence is what a caller reads: "landed as X" and "landed nowhere" are
    // different facts, and the panel shows a sha for one and nothing for the
    // other. `undefined` in the map would make them one case.
    expect(found.has("c".repeat(40))).toBe(false);
    expect(found.size).toBe(1);
  });

  it("keeps a pair per commit, not one per branch", async () => {
    const workspaceId = "pushed-shas-many";
    // A push lands several commits at once and answers with a pair for each.
    // Keeping only the last is what this replaced — the branch's tracking pair
    // is a different fact, recorded by `markPushed`.
    await markCommitPushed(workspaceId, "repo", "1".repeat(40), "a".repeat(40));
    await markCommitPushed(workspaceId, "repo", "2".repeat(40), "b".repeat(40));

    const found = await readPushedShas(workspaceId, "repo", ["1".repeat(40), "2".repeat(40)]);

    expect(found.get("1".repeat(40))).toBe("a".repeat(40));
    expect(found.get("2".repeat(40))).toBe("b".repeat(40));
  });

  it("survives a repository that has no such ref at all", async () => {
    const found = await readPushedShas("pushed-shas-none", "repo", ["a".repeat(40)]);

    expect(found.size).toBe(0);
  });
});
