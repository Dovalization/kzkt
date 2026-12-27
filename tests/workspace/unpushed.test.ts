import "fake-indexeddb/auto";

import { writeRef } from "isomorphic-git";
import { describe, expect, it } from "vitest";

import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit, readHeadOid } from "@/workspace/storage/history";
import {
  countCommitsAhead,
  createBranch,
  ensureOnBranch,
  hasUnsentCommits,
  readRemoteReachableOids,
} from "@/workspace/storage/refs";
import { writeFile } from "@/workspace/storage/working-tree";

import { asCloned } from "./as-cloned";

/**
 * What a branch owes the remote.
 *
 * **This file used to be about replay order and it is not any more.** While a
 * push meant one REST write per commit, the questions were which commits, in
 * what sequence, carrying which message, against which parent — and there were
 * eleven tests fixing them, because getting any of it wrong lost somebody's
 * commit message or built a commit on a stranger's work. `git.push` sends a
 * packfile and negotiates all of that itself. Phase 39.5
 *
 * What is left to test is arithmetic: the number on a push button, and the set
 * behind it.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const DESIGN = "checkout.design.yaml";
const BRANCH = "main";

const cloned = async (): Promise<{ workspace: string; repo: string }> => {
  const workspace = (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");
  const repo = "designs";
  await asCloned(workspace, repo, BRANCH, [{ path: DESIGN, text: "replicas: 1\n" }]);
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

describe("what a branch owes the remote", () => {
  it("owes nothing when the tip is the commit the remote has", async () => {
    const { workspace, repo } = await cloned();

    expect(await countCommitsAhead(workspace, repo, BRANCH)).toBe(0);
  });

  it("counts the commits made since", async () => {
    const { workspace, repo } = await cloned();
    await editAndCommit(workspace, repo, 2, "scale to 2");
    await editAndCommit(workspace, repo, 3, "scale to 3");

    expect(await countCommitsAhead(workspace, repo, BRANCH)).toBe(2);
  });

  /*
   * The behaviour `inheritRemoteTracking` existed to fake, and the reason it
   * could be deleted. A branch started here has no upstream, so asking for ITS
   * tracking ref alone would report the entire history as unpushed — which is
   * why the old code copied a fork point onto every new branch. Counting
   * against the objects the remote holds needs no such help.
   */
  it("does not charge a new branch for history the remote already has", async () => {
    const { workspace, repo } = await cloned();
    await createBranch(workspace, repo, "sale-prep");

    expect(await countCommitsAhead(workspace, repo, "sale-prep")).toBe(0);

    await editAndCommit(workspace, repo, 4, "scale to 4");
    expect(await countCommitsAhead(workspace, repo, "sale-prep")).toBe(1);
  });

  /*
   * There is no `no-base` any more. A boundary that had left the history was a
   * state the old pairing could reach and could not act on; a set difference
   * cannot, so a branch whose remote moved somewhere unrelated simply owes what
   * is only here.
   */
  it("counts a diverged branch's own commits rather than refusing", async () => {
    const { workspace, repo } = await cloned();
    await editAndCommit(workspace, repo, 2, "mine");

    // The remote moved to a commit this repository does not have at all.
    await writeRef({
      fs: getWorkspaceFilesystem(workspace),
      dir: `/${repo}`,
      ref: `refs/remotes/origin/${BRANCH}`,
      value: "f".repeat(40),
      force: true,
    });

    expect(await countCommitsAhead(workspace, repo, BRANCH)).toBe(2);
  });
});

describe("what the remote is known to hold", () => {
  it("is empty for a repository that has no origin", async () => {
    const workspace = "held-no-origin";
    await asCloned(workspace, "other", BRANCH, [{ path: DESIGN, text: "x\n" }]);

    expect((await readRemoteReachableOids(workspace, "absent")).size).toBe(0);
  });

  it("holds the commits behind every remote branch, not just one", async () => {
    const { workspace, repo } = await cloned();
    expect((await readRemoteReachableOids(workspace, repo)).size).toBe(1);

    await editAndCommit(workspace, repo, 9, "on another line");
    const mine = await readHeadOid(workspace, repo);
    expect(await countCommitsAhead(workspace, repo, BRANCH)).toBe(1);

    /*
     * The remote gains that commit under a branch name this one never mentions
     * — somebody else pushed the same work to `sale-prep`. Nothing about
     * `refs/remotes/origin/main` changed, so a tracking-ref comparison would
     * still call it unpushed; reachability does not.
     */
    await writeRef({
      fs: getWorkspaceFilesystem(workspace),
      dir: `/${repo}`,
      ref: "refs/remotes/origin/sale-prep",
      value: mine ?? "",
      force: true,
    });

    expect((await readRemoteReachableOids(workspace, repo)).size).toBe(2);
    expect(await countCommitsAhead(workspace, repo, BRANCH)).toBe(0);
  });
});

describe("what any branch of a copy has that its remote does not", () => {
  it("is nothing in a new clone, and nothing on a new branch with no commit", async () => {
    const { workspace, repo } = await cloned();
    await createBranch(workspace, repo, "sale-prep");

    expect(await hasUnsentCommits(workspace, repo)).toBe(false);
  });

  it("is a commit on a branch that is not the current one, until the remote has it", async () => {
    const { workspace, repo } = await cloned();
    await createBranch(workspace, repo, "sale-prep");
    await editAndCommit(workspace, repo, 4, "scale to 4");
    const tip = await readHeadOid(workspace, repo);
    await ensureOnBranch(workspace, repo, BRANCH);

    expect(await countCommitsAhead(workspace, repo, BRANCH)).toBe(0);
    expect(await hasUnsentCommits(workspace, repo)).toBe(true);

    await writeRef({
      fs: getWorkspaceFilesystem(workspace),
      dir: `/${repo}`,
      ref: "refs/remotes/origin/sale-prep",
      value: tip ?? "",
    });
    expect(await hasUnsentCommits(workspace, repo)).toBe(false);
  });

  it.each([
    { state: "is lost", text: `${"a".repeat(40)}\n` },
    { state: "cannot be read", text: "" },
  ])("is a branch whose commit $state, because nobody can say what was on it", async ({ text }) => {
    const { workspace, repo } = await cloned();
    const disk = getWorkspaceFilesystem(workspace).promises;
    await disk.writeFile(`/${repo}/.git/refs/heads/broken`, text);

    expect(await hasUnsentCommits(workspace, repo)).toBe(true);
  });
});
