import "fake-indexeddb/auto";

import { toDesignPath } from "kzkt/design/format/discover";
import { fromDesignDocument } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { describe, expect, it } from "vitest";

import { buildBundle } from "@/workspace/storage/bundle";
import { createDesignWithoutRemote } from "@/workspace/storage/design-without-remote";
import { readLog } from "@/workspace/storage/history";
import { countCommitsAhead } from "@/workspace/storage/refs";
import { readFile } from "@/workspace/storage/working-tree";
import { readRepositories } from "@/workspace/storage/workspace";

/**
 * A design that starts with no remote.
 *
 * **The claim under test is that nothing special happens.**
 * Phase 32 decided a design without a remote is a repository rather than an
 * absence on the grounds that every operation takes a repository id and never
 * asks whether it has a remote — only push does. So these assert the ordinary
 * operations work on one, and that push is the single thing that says no.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };

const freshWorkspace = (): string =>
  (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");

/** Ids that differ per call, the way `crypto.randomUUID` does in a browser. */
const counted = () => {
  const at = { n: 0 };
  return () => {
    at.n += 1;
    return `id-${at.n.toString()}`;
  };
};

describe("a design with no remote", () => {
  it("is a repository with one commit in it", async () => {
    const workspace = freshWorkspace();

    const { repositoryId, design } = await createDesignWithoutRemote(workspace, {
      title: "Checkout write path",
      author: AUTHOR,
      createId: counted(),
    });

    expect(design).toBe("checkout-write-path");
    const log = await readLog(workspace, repositoryId);
    expect(log).toHaveLength(1);
    expect(log[0]?.message).toBe("Add design: Checkout write path");
    expect(log[0]?.author.name).toBe("Ada");
  });

  it("writes a design that parses back to what it was", async () => {
    const workspace = freshWorkspace();
    const { repositoryId, design } = await createDesignWithoutRemote(workspace, {
      title: "Checkout write path",
      author: AUTHOR,
      createId: counted(),
    });

    const text = await readFile(workspace, repositoryId, toDesignPath(design));
    // `undefined` is the absent answer since Phase 37; a design just created
    // is the one case where it must not be.
    expect(text).toBeDefined();

    expect(fromDesignDocument(parseDesignText(text ?? "").document).title).toBe(
      "Checkout write path",
    );
  });

  it("appears in the workspace with no remote and its design listed", async () => {
    const workspace = freshWorkspace();
    await createDesignWithoutRemote(workspace, {
      title: "Scratch",
      author: AUTHOR,
      createId: counted(),
    });

    const [found] = await readRepositories(workspace);

    // Absent is a real state, and the surface that shows it says so loudly:
    // clearing this browser's storage takes the work with it.
    expect(found?.origin).toBeUndefined();
    expect(found?.designs).toEqual(["scratch"]);
    expect(found?.branch).toBe("main");
  });

  it("is called by the name of its design, not by its id", async () => {
    const workspace = freshWorkspace();
    await createDesignWithoutRemote(workspace, {
      title: "Scratch",
      author: AUTHOR,
      createId: counted(),
    });

    const [found] = await readRepositories(workspace);

    expect(found?.repository.id).toMatch(/^local-/);
    expect(found?.repository.name).toBe("scratch");
  });

  it("offers its whole history to publish, with no parent to build on", async () => {
    const workspace = freshWorkspace();
    const { repositoryId } = await createDesignWithoutRemote(workspace, {
      title: "Scratch",
      author: AUTHOR,
      createId: counted(),
    });

    // Nothing of this line has ever been anywhere else, so all of it is
    // unpushed — which is what makes publishing a push rather than an operation
    // of its own. A repository with no origin has no `refs/remotes/origin/*` to
    // subtract, so the count is the whole history.
    expect(await countCommitsAhead(workspace, repositoryId, "main")).toBe(1);
  });

  it("bundles, because that is the way out when there is no remote", async () => {
    const workspace = freshWorkspace();
    const { repositoryId } = await createDesignWithoutRemote(workspace, {
      title: "Scratch",
      author: AUTHOR,
      createId: counted(),
    });

    const bundle = await buildBundle(workspace, repositoryId);

    // `tests/workspace/bundle.test.ts` proves a bundle clones with real `git`;
    // this proves the escape hatch is reachable for the repository that needs
    // it most, since it is the only way out one of these has.
    expect(bundle).toBeDefined();
    // The v2 signature, which is what `git bundle verify` looks for first.
    expect(new TextDecoder().decode(bundle?.slice(0, 16))).toBe("# v2 git bundle\n");
  });

  it("gives each design its own repository", async () => {
    const workspace = freshWorkspace();
    const createId = counted();
    await createDesignWithoutRemote(workspace, { title: "One", author: AUTHOR, createId });
    await createDesignWithoutRemote(workspace, { title: "Two", author: AUTHOR, createId });

    // One repository per design: a repository somebody already has is a place
    // their designs go together, and one created here has no such shape to fit.
    // Merging two later is a thing git does; splitting one is not.
    expect((await readRepositories(workspace)).map((each) => each.designs)).toEqual([
      ["one"],
      ["two"],
    ]);
  });

  it.each([
    ["  Checkout -- (write path)!  ", "checkout-write-path"],
    ["!!!", "design"],
  ])("makes a file name from the title %j", async (title, name) => {
    const workspace = freshWorkspace();

    const { repositoryId, design } = await createDesignWithoutRemote(workspace, {
      title,
      author: AUTHOR,
      createId: counted(),
    });

    expect(design).toBe(name);
    expect(await readFile(workspace, repositoryId, toDesignPath(name))).toContain("schema:");
  });

  it("refuses a name the store already has, because the name is the design's address", async () => {
    const workspace = freshWorkspace();
    const createId = counted();
    await createDesignWithoutRemote(workspace, { title: "Checkout", author: AUTHOR, createId });

    await expect(
      createDesignWithoutRemote(workspace, { title: "checkout", author: AUTHOR, createId }),
    ).rejects.toThrow("There is a design called checkout already.");
    expect(await readRepositories(workspace)).toHaveLength(1);
  });
});
