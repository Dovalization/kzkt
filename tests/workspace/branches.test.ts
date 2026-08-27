import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import {
  checkoutBranch,
  createBranch,
  deleteBranch,
  listBranches,
  readCurrentBranch,
  revertCommit,
} from "@/workspace/storage/branches";
import { commit, commits } from "@/workspace/storage/history";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";

/**
 * Branching, moving, and undoing — the step that is thin because git is doing it.
 *
 * The acceptance is one sentence in `docs/MILESTONE-32.md`: a branch, an edit, a
 * checkout back, and the design is what it was. Everything here is that
 * sentence, plus the two things it leaves implicit.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const DESIGN = "checkout.design.yaml";

const freshRepository = async (): Promise<{ workspace: string; repo: string }> => {
  const workspace = (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");
  const repo = "designs";
  await initRepository(workspace, repo);
  await writeFile(workspace, repo, DESIGN, "replicas: 2\n");
  await commit(workspace, repo, "first", AUTHOR);
  return { workspace, repo };
};

describe("branching", () => {
  it("starts on main, because a branch that disagrees with its remote is a papercut", async () => {
    const { workspace, repo } = await freshRepository();

    expect(await readCurrentBranch(workspace, repo)).toBe("main");
  });

  it("creates a branch and moves onto it", async () => {
    const { workspace, repo } = await freshRepository();

    await createBranch(workspace, repo, "scale-up");

    expect(await readCurrentBranch(workspace, repo)).toBe("scale-up");
    expect(await listBranches(workspace, repo)).toEqual(
      expect.arrayContaining(["main", "scale-up"]),
    );
  });

  it("is the acceptance: branch, edit, check out back, and the design is what it was", async () => {
    const { workspace, repo } = await freshRepository();

    await createBranch(workspace, repo, "scale-up");
    await writeFile(workspace, repo, DESIGN, "replicas: 9\n");
    await commit(workspace, repo, "scale up", AUTHOR);
    expect(await readFile(workspace, repo, DESIGN)).toBe("replicas: 9\n");

    await checkoutBranch(workspace, repo, "main");

    // The working tree is rewritten to match the branch, which is the whole
    // reason a branch is worth having rather than being a metaphor for one.
    expect(await readFile(workspace, repo, DESIGN)).toBe("replicas: 2\n");
    expect(await commits(workspace, repo)).toHaveLength(1);
  });

  it("keeps each branch's history to itself", async () => {
    const { workspace, repo } = await freshRepository();
    await createBranch(workspace, repo, "scale-up");
    await writeFile(workspace, repo, DESIGN, "replicas: 9\n");
    await commit(workspace, repo, "scale up", AUTHOR);

    expect(await commits(workspace, repo)).toHaveLength(2);
    await checkoutBranch(workspace, repo, "main");
    expect(await commits(workspace, repo)).toHaveLength(1);
  });
});

describe("deleting a branch", () => {
  it("takes the branch out of the list", async () => {
    const { workspace, repo } = await freshRepository();
    await createBranch(workspace, repo, "scale-up");
    await checkoutBranch(workspace, repo, "main");

    expect(await deleteBranch(workspace, repo, "scale-up")).toBe(true);

    expect(await listBranches(workspace, repo)).toEqual(["main"]);
  });

  /*
   * The guard, and the reason it is here rather than in the component: deleting
   * the ref HEAD points at leaves a repository with no branch and a working
   * tree still full of its files. `git branch -d` refuses it and so does this.
   */
  it("refuses the branch HEAD is on, and leaves it alone", async () => {
    const { workspace, repo } = await freshRepository();
    await createBranch(workspace, repo, "scale-up");

    expect(await deleteBranch(workspace, repo, "scale-up")).toBe(false);

    expect(await readCurrentBranch(workspace, repo)).toBe("scale-up");
    expect(await listBranches(workspace, repo)).toEqual(
      expect.arrayContaining(["main", "scale-up"]),
    );
  });

  /*
   * Deliberately NOT refused, which is where this departs from `git branch -d`.
   * A design's branches are not reviewed and merged the way code's are, so
   * "unmerged" is the ordinary state rather than a warning — see `branches.ts`.
   * What answers for it is the two-press confirm in the panel.
   */
  it("deletes a branch holding commits nothing else has", async () => {
    const { workspace, repo } = await freshRepository();
    await createBranch(workspace, repo, "scale-up");
    await writeFile(workspace, repo, DESIGN, "replicas: 9\n");
    await commit(workspace, repo, "only here", AUTHOR);
    await checkoutBranch(workspace, repo, "main");

    expect(await deleteBranch(workspace, repo, "scale-up")).toBe(true);

    expect(await listBranches(workspace, repo)).toEqual(["main"]);
    expect(await readFile(workspace, repo, DESIGN)).toBe("replicas: 2\n");
  });
});

describe("reverting a commit", () => {
  it("makes a new commit that puts the file back", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, DESIGN, "replicas: 9\n");
    const scaled = await commit(workspace, repo, "scale up", AUTHOR);

    const reverted = await revertCommit(
      workspace,
      repo,
      scaled ?? "",
      DESIGN,
      "Revert scale up",
      AUTHOR,
    );

    // Forward, never backward: the history keeps what happened AND what undid
    // it, which is what makes a git revert different from Phase 15's.
    expect(reverted).toMatch(/^[0-9a-f]{40}$/);
    expect(await readFile(workspace, repo, DESIGN)).toBe("replicas: 2\n");
    expect(await commits(workspace, repo)).toHaveLength(3);
  });

  it("refuses the first commit, which has nothing to go back to", async () => {
    const { workspace, repo } = await freshRepository();
    const [first] = await commits(workspace, repo);

    // A root commit has no parent, so there is no earlier state to restore —
    // `undefined` rather than inventing an empty file.
    expect(
      await revertCommit(workspace, repo, first?.oid ?? "", DESIGN, "Revert", AUTHOR),
    ).toBeUndefined();
  });
});
