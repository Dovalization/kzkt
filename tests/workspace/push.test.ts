import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { createBranch } from "@/workspace/storage/branches";
import { commit } from "@/workspace/storage/history";
import { readUnpushed } from "@/workspace/storage/push";
import { markPushed, openWorkingCopy } from "@/workspace/storage/working-copy";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { UnpushedWork } from "@/workspace/storage/push";

/**
 * What a branch owes the remote, in order.
 *
 * **The list, not the tip.** Sending the current document as one commit was
 * indistinguishable from replay right up until a push failed, at which point
 * two local commits shared one push and the first one's message was gone —
 * defect 3 of `docs/MILESTONE-33.md`. So the assertions here are about ORDER
 * and about MESSAGES surviving, which is what that defect destroyed.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const DESIGN = "checkout.design.yaml";
const BRANCH = "main";
const REMOTE_SHA = "fffffffffffffffffffffffffffffffffffffff1";

const opened = async (): Promise<{ workspace: string; repo: string }> => {
  const workspace = (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");
  const repo = "designs";
  await openWorkingCopy(workspace, repo, BRANCH, {
    sha: REMOTE_SHA,
    files: [{ path: DESIGN, text: "replicas: 1\n" }],
  });
  return { workspace, repo };
};

const editAndCommit = async (
  workspace: string,
  repo: string,
  replicas: number,
  message: string,
): Promise<void> => {
  await writeFile(workspace, repo, DESIGN, `replicas: ${replicas.toString()}\n`);
  await commit(workspace, repo, message, AUTHOR);
};

const pending = (work: UnpushedWork) => (work.kind === "pending" ? work.commits : []);

describe("what a branch owes the remote", () => {
  it("owes nothing when the tip is the commit the remote has", async () => {
    const { workspace, repo } = await opened();

    expect(await readUnpushed(workspace, repo, BRANCH)).toEqual({ kind: "none" });
  });

  it("lists commits oldest first, which is replay order", async () => {
    const { workspace, repo } = await opened();
    await editAndCommit(workspace, repo, 2, "scale to 2");
    await editAndCommit(workspace, repo, 3, "scale to 3");

    const work = await readUnpushed(workspace, repo, BRANCH);

    // Reversed, a replay would push the history backwards and every parent
    // after the first would be refused.
    expect(pending(work).map((each) => each.message)).toEqual(["scale to 2", "scale to 3"]);
  });

  it("carries each commit's own message, which is the defect it exists for", async () => {
    const { workspace, repo } = await opened();
    await editAndCommit(workspace, repo, 2, "raise checkout capacity");
    await editAndCommit(workspace, repo, 3, "and again for the sale");

    const work = await readUnpushed(workspace, repo, BRANCH);

    // Two commits, two messages. The predecessor sent the tip alone, so the
    // first of these would have arrived labelled with the second's words.
    expect(pending(work)).toHaveLength(2);
    expect(pending(work)[0]?.message).toBe("raise checkout capacity");
  });

  it("sends what each commit holds, not what the working tree holds now", async () => {
    const { workspace, repo } = await opened();
    await editAndCommit(workspace, repo, 2, "scale to 2");
    await editAndCommit(workspace, repo, 3, "scale to 3");

    const work = await readUnpushed(workspace, repo, BRANCH);

    expect(pending(work)[0]?.files).toEqual([{ path: DESIGN, text: "replicas: 2\n" }]);
    expect(pending(work)[1]?.files).toEqual([{ path: DESIGN, text: "replicas: 3\n" }]);
  });

  it("sends only what a commit changed, rather than its whole tree", async () => {
    const { workspace, repo } = await opened();
    await writeFile(workspace, repo, "other.design.yaml", "replicas: 9\n");
    await commit(workspace, repo, "add another design", AUTHOR);
    await editAndCommit(workspace, repo, 2, "scale to 2");

    const work = await readUnpushed(workspace, repo, BRANCH);

    // `writeCommit` builds on the parent's tree and overlays these. Sending
    // everything would work, and would send the repository on every commit.
    expect(pending(work)[1]?.files.map((each) => each.path)).toEqual([DESIGN]);
  });

  it("names what a commit removed rather than dropping it", async () => {
    const { workspace, repo } = await opened();
    await writeFile(workspace, repo, "other.design.yaml", "replicas: 9\n");
    await commit(workspace, repo, "add another design", AUTHOR);

    const { workspaceFilesystem } = await import("@/workspace/storage/filesystem");
    await workspaceFilesystem(workspace).promises.unlink(`/${repo}/other.design.yaml`);
    await commit(workspace, repo, "remove it again", AUTHOR);

    const work = await readUnpushed(workspace, repo, BRANCH);

    // A deletion is not expressible through the port, so it travels as a fact
    // the push refuses on. Silently skipping it would leave content on the
    // remote that the local commit deleted.
    expect(pending(work)[1]?.deletions).toEqual(["other.design.yaml"]);
  });

  it("stops at the commit the remote already took", async () => {
    const { workspace, repo } = await opened();
    await editAndCommit(workspace, repo, 2, "scale to 2");
    const mirrored = pending(await readUnpushed(workspace, repo, BRANCH))[0];
    await markPushed(
      workspace,
      repo,
      BRANCH,
      mirrored?.oid ?? "",
      "fffffffffffffffffffffffffffffffffffffff2",
    );
    await editAndCommit(workspace, repo, 3, "scale to 3");

    const work = await readUnpushed(workspace, repo, BRANCH);

    expect(pending(work).map((each) => each.message)).toEqual(["scale to 3"]);
    expect(work.kind === "pending" && work.parentSha).toBe(
      "fffffffffffffffffffffffffffffffffffffff2",
    );
  });
});

describe("a branch with nothing to measure against", () => {
  it("offers the whole history when nothing of it has ever been anywhere", async () => {
    const workspace = (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");
    await initRepository(workspace, "designs");
    await writeFile(workspace, "designs", DESIGN, "replicas: 1\n");
    await commit(workspace, "designs", "first", AUTHOR);

    const work = await readUnpushed(workspace, "designs", BRANCH);

    // Neither half of the pair recorded is a repository being published for the
    // first time, which is what git does for a branch the remote does not have:
    // send everything reachable, with no parent for the first one.
    expect(pending(work).map((each) => each.message)).toEqual(["first"]);
    expect(work.kind === "pending" && work.parentSha).toBeUndefined();
  });

  it("refuses a boundary that is no longer in the history", async () => {
    const { workspace, repo } = await opened();
    await editAndCommit(workspace, repo, 2, "scale to 2");

    // HALF a pair is a different thing, and not a licence to replay: a working
    // copy from before the sha was kept has a base and no partner, and pairing
    // those is `reconcile`'s content test.
    await markPushed(workspace, repo, BRANCH, "b".repeat(40), "c".repeat(40));

    expect(await readUnpushed(workspace, repo, BRANCH)).toEqual({ kind: "no-base" });
  });

  it("gives a new branch its source's boundary, so its first push is small", async () => {
    const { workspace, repo } = await opened();
    await editAndCommit(workspace, repo, 2, "scale to 2");
    await createBranch(workspace, repo, "sale-prep");
    await editAndCommit(workspace, repo, 3, "scale to 3");

    const work = await readUnpushed(workspace, repo, "sale-prep");

    // Without the inherited pair this would be `no-base`, and a branch that
    // forgot where it forked would replay its whole history — the snapshot
    // commit included — onto a remote that already has all but the last two.
    expect(pending(work).map((each) => each.message)).toEqual(["scale to 2", "scale to 3"]);
    expect(work.kind === "pending" && work.parentSha).toBe(REMOTE_SHA);
  });
});
