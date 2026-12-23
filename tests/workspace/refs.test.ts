import "fake-indexeddb/auto";

import { describe, expect, it, vi } from "vitest";

import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit, readHeadOid, readLog } from "@/workspace/storage/history";
import {
  checkoutBranch,
  createBranch,
  deleteBranch,
  ensureBranchAt,
  ensureOnBranch,
  listBranches,
  readCurrentBranch,
} from "@/workspace/storage/refs";
import {
  findBranchesHolding,
  initRepository,
  readFile,
  writeFile,
} from "@/workspace/storage/working-tree";

/**
 * Branching, moving, and undoing — the step that is thin because git is doing it.
 *
 * The acceptance is one sentence in Phase 32: a branch, an edit, a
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
    expect(await readLog(workspace, repo)).toHaveLength(1);
  });

  it("keeps each branch's history to itself", async () => {
    const { workspace, repo } = await freshRepository();
    await createBranch(workspace, repo, "scale-up");
    await writeFile(workspace, repo, DESIGN, "replicas: 9\n");
    await commit(workspace, repo, "scale up", AUTHOR);

    expect(await readLog(workspace, repo)).toHaveLength(2);
    await checkoutBranch(workspace, repo, "main");
    expect(await readLog(workspace, repo)).toHaveLength(1);
  });
});

describe("a branch from another start point", () => {
  it("says that it was made where only the switch to it failed", async () => {
    const { workspace, repo } = await freshRepository();
    await createBranch(workspace, repo, "scale-up");
    await writeFile(workspace, repo, DESIGN, "replicas: 9\n");
    await commit(workspace, repo, "scale up", AUTHOR);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const disk = getWorkspaceFilesystem(workspace).promises;
    const actual = disk.writeFile.bind(disk);
    const refusal = vi.spyOn(disk, "writeFile").mockImplementation(async (...args) => {
      if (args[0].endsWith(DESIGN)) throw new Error("The disk is full.");
      await actual(...args);
    });

    await expect(createBranch(workspace, repo, "from-main", "main")).rejects.toMatchObject({
      code: "branch-not-switched",
      facts: { branch: "from-main" },
    });
    refusal.mockRestore();

    expect(await listBranches(workspace, repo)).toContain("from-main");
    expect(await readCurrentBranch(workspace, repo)).toBe("scale-up");
  });
});

describe("finding the branches that hold a design", () => {
  it("names only the branch where the file was committed", async () => {
    const { workspace, repo } = await freshRepository();
    await createBranch(workspace, repo, "scale-up");
    await writeFile(workspace, repo, "ledger.design.yaml", "replicas: 1\n");
    await commit(workspace, repo, "add ledger", AUTHOR);
    await checkoutBranch(workspace, repo, "main");

    expect(
      await findBranchesHolding(workspace, repo, "ledger.design.yaml", ["main", "scale-up"]),
    ).toEqual(["scale-up"]);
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

/*
 * The address decides which branch the canvas is on, so this is the one place
 * that can refuse it — and each refusal has a different consequence upstream.
 */
describe("honouring the branch an address names", () => {
  it("moves onto it", async () => {
    const { workspace, repo } = await freshRepository();
    await createBranch(workspace, repo, "scale-up");
    await checkoutBranch(workspace, repo, "main");

    expect(await ensureOnBranch(workspace, repo, "scale-up")).toBe("moved");

    expect(await readCurrentBranch(workspace, repo)).toBe("scale-up");
  });

  it("says so rather than moving when it is already there", async () => {
    const { workspace, repo } = await freshRepository();

    expect(await ensureOnBranch(workspace, repo, "main")).toBe("already");
  });

  /* A link that outlived the branch it named. The caller sends it to main. */
  it("reports a branch this repository does not have", async () => {
    const { workspace, repo } = await freshRepository();

    expect(await ensureOnBranch(workspace, repo, "never-existed")).toBe("missing");

    expect(await readCurrentBranch(workspace, repo)).toBe("main");
  });

  /*
   * The one that matters: a checkout rewrites the files, so honouring a query
   * string here would discard work nobody asked it to.
   */
  it("refuses to overwrite uncommitted work, and leaves it exactly as it was", async () => {
    const { workspace, repo } = await freshRepository();
    await createBranch(workspace, repo, "scale-up");
    await writeFile(workspace, repo, DESIGN, "replicas: 7\n");
    await commit(workspace, repo, "on the branch", AUTHOR);
    await checkoutBranch(workspace, repo, "main");
    await writeFile(workspace, repo, DESIGN, "replicas: 99\n");

    expect(await ensureOnBranch(workspace, repo, "scale-up")).toBe("uncommitted");

    expect(await readCurrentBranch(workspace, repo)).toBe("main");
    expect(await readFile(workspace, repo, DESIGN)).toBe("replicas: 99\n");
  });

  /*
   * git's stat check compares the modification time in whole seconds, so an edit in the same
   * second that keeps the length of the file looks clean to it. The clock is held still, so the
   * checkout and the edit are in one second on every run.
   */
  it("refuses for an edit in the same second that keeps the length of the file", async () => {
    const { workspace, repo } = await freshRepository();
    await createBranch(workspace, repo, "scale-up");
    await writeFile(workspace, repo, DESIGN, "replicas: 7\n");
    await commit(workspace, repo, "on the branch", AUTHOR);

    vi.useFakeTimers({ toFake: ["Date"] });
    const arrival = await (async () => {
      try {
        vi.setSystemTime(new Date("2026-12-11T12:00:00.000Z"));
        await checkoutBranch(workspace, repo, "main");
        await writeFile(workspace, repo, DESIGN, "replicas: 3\n");
        return await ensureOnBranch(workspace, repo, "scale-up");
      } finally {
        vi.useRealTimers();
      }
    })();

    expect(await readFile(workspace, repo, DESIGN)).toBe("replicas: 3\n");
    expect(await readCurrentBranch(workspace, repo)).toBe("main");
    expect(arrival).toBe("uncommitted");
  });
});

describe("creating a branch from somewhere else", () => {
  /*
   * `git branch --checkout` only moves HEAD, which is what lets a branch from
   * where you stand carry uncommitted work. From another start point the files
   * have to be rewritten, or every one of them reads as modified against a
   * history they never came from.
   */
  it("brings the start point's files with it, not the old branch's", async () => {
    const { workspace, repo } = await freshRepository();
    await createBranch(workspace, repo, "scale-up");
    await writeFile(workspace, repo, DESIGN, "replicas: 7\n");
    await commit(workspace, repo, "on the branch", AUTHOR);
    await checkoutBranch(workspace, repo, "main");

    await createBranch(workspace, repo, "from-scale-up", "scale-up");

    expect(await readCurrentBranch(workspace, repo)).toBe("from-scale-up");
    expect(await readFile(workspace, repo, DESIGN)).toBe("replicas: 7\n");
  });

  it("still defaults to HEAD, carrying uncommitted work along", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, DESIGN, "replicas: 42\n");

    await createBranch(workspace, repo, "carried");

    expect(await readCurrentBranch(workspace, repo)).toBe("carried");
    expect(await readFile(workspace, repo, DESIGN)).toBe("replicas: 42\n");
  });
});

describe("keeping a commit on a branch without moving onto it", () => {
  it("holds the commit, and leaves HEAD and the files where they were", async () => {
    const { workspace, repo } = await freshRepository();
    await writeFile(workspace, repo, DESIGN, "replicas: 3\n");
    const oid = (await commit(workspace, repo, "second", AUTHOR)) ?? "";
    await writeFile(workspace, repo, DESIGN, "replicas: 4\n");

    await ensureBranchAt(workspace, repo, "main-mine-backup", oid);

    expect(await readCurrentBranch(workspace, repo)).toBe("main");
    expect(await readFile(workspace, repo, DESIGN)).toBe("replicas: 4\n");
    expect(await listBranches(workspace, repo)).toContain("main-mine-backup");
    expect(await branchTip(workspace, repo, "main-mine-backup")).toBe(oid);
  });

  it("is content with a branch that already holds it", async () => {
    const { workspace, repo } = await freshRepository();
    const oid = (await readHeadOid(workspace, repo)) ?? "";

    await ensureBranchAt(workspace, repo, "main-mine-backup", oid);
    await expect(ensureBranchAt(workspace, repo, "main-mine-backup", oid)).resolves.toBeUndefined();
  });
});

/** The commit a branch points at. */
const branchTip = async (workspace: string, repo: string, name: string): Promise<string> => {
  const { resolveRef } = await import("isomorphic-git");
  return await resolveRef({ fs: getWorkspaceFilesystem(workspace), dir: `/${repo}`, ref: name });
};
