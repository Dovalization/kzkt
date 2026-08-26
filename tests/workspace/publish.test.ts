import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { commits } from "@/workspace/storage/history";
import { commit } from "@/workspace/storage/history";
import { readPublication, recordPublication } from "@/workspace/storage/publish";
import { createScratchDesign } from "@/workspace/storage/scratch";
import { readOrigin, readRemoteBase, readRemoteSha } from "@/workspace/storage/working-copy";
import { writeFile } from "@/workspace/storage/working-tree";
import { readRepositories } from "@/workspace/storage/workspace";

/**
 * Giving a repository with no remote somewhere to go.
 *
 * **The claim under test is that publishing is a PUSH.** There is no upload
 * path of its own — the repository gets an origin and every commit in it
 * replays under the message it was written with — so what these assert is that
 * the whole history is what would travel, and that afterwards the copy looks
 * exactly like one that arrived from a provider. `docs/MILESTONE-33.md`
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const ORIGIN = { gitProvider: "github", host: "github.com", projectPath: "acme/platform" };

const freshWorkspace = (): string =>
  (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");

const counted = () => {
  const at = { n: 0 };
  return () => {
    at.n += 1;
    return `id-${at.n.toString()}`;
  };
};

/**
 * What this repository would publish, or a failure that says so.
 *
 * The tests below are about what happens AFTER a publication is read, so a
 * missing one is a broken fixture rather than a case to assert around.
 */
const publicationOrThrow = async (workspace: string, repositoryId: string) => {
  const publication = await readPublication(workspace, repositoryId, ORIGIN, "main");
  if (!publication) throw new Error("expected something to publish");
  return publication;
};

/** A local design with a second commit on it, so order is observable. */
const withTwoCommits = async (workspace: string) => {
  const created = await createScratchDesign(workspace, {
    title: "Payments",
    author: AUTHOR,
    id: counted(),
  });
  await writeFile(workspace, created.repositoryId, "payments.design.yaml", "# edited\n");
  await commit(workspace, created.repositoryId, "raise capacity", AUTHOR);
  return created;
};

describe("what a local design would publish", () => {
  it("is its whole history, oldest first, under its own messages", async () => {
    const workspace = freshWorkspace();
    const { repositoryId } = await withTwoCommits(workspace);

    const publication = await readPublication(workspace, repositoryId, ORIGIN, "main");

    // Eleven local commits should arrive as eleven commits. This is two.
    expect(publication?.commits.map((each) => each.message)).toEqual([
      "Add design: Payments",
      "raise capacity",
    ]);
    expect(publication?.branch).toBe("main");
  });

  it("has nothing to publish when there is nothing committed", async () => {
    const workspace = freshWorkspace();
    const { initRepository } = await import("@/workspace/storage/working-tree");
    await initRepository(workspace, "empty");

    expect(await readPublication(workspace, "empty", ORIGIN, "main")).toBeUndefined();
  });
});

describe("once it has been published", () => {
  it("looks exactly like a copy that arrived from a provider", async () => {
    const workspace = freshWorkspace();
    const { repositoryId } = await withTwoCommits(workspace);
    const publication = await publicationOrThrow(workspace, repositoryId);
    const tip = publication.commits.at(-1);

    const published = await recordPublication(workspace, repositoryId, publication, {
      localOid: tip?.oid ?? "",
      sha: "f".repeat(40),
    });

    // The directory its address maps to, so the design route finds this copy
    // with its history rather than cloning a fresh one beside it.
    expect(published).toEqual({ repositoryId: "github-github-com-acme-platform", moved: true });
    expect(await readOrigin(workspace, published.repositoryId)).toEqual(ORIGIN);
    // Both halves of the pair, so the next push is an ordinary one.
    expect(await readRemoteBase(workspace, published.repositoryId, "main")).toBe(tip?.oid);
    expect(await readRemoteSha(workspace, published.repositoryId, "main")).toBe("f".repeat(40));
  });

  it("keeps its history through the move", async () => {
    const workspace = freshWorkspace();
    const { repositoryId } = await withTwoCommits(workspace);
    const publication = await publicationOrThrow(workspace, repositoryId);

    const published = await recordPublication(workspace, repositoryId, publication, {
      localOid: publication.commits.at(-1)?.oid ?? "",
      sha: "f".repeat(40),
    });

    expect((await commits(workspace, published.repositoryId)).map((each) => each.message)).toEqual([
      "raise capacity",
      "Add design: Payments",
    ]);
    // And nothing left behind under the id nobody chose.
    expect((await readRepositories(workspace)).map((each) => each.repository.id)).toEqual([
      "github-github-com-acme-platform",
    ]);
  });

  it("stays where it is when a copy of that repository is already here", async () => {
    const workspace = freshWorkspace();
    const settled = await createScratchDesign(workspace, {
      title: "Already here",
      author: AUTHOR,
      id: () => "x",
    });
    const { renameRepository } = await import("@/workspace/storage/workspace");
    await renameRepository(workspace, settled.repositoryId, "github-github-com-acme-platform");

    const { repositoryId } = await withTwoCommits(workspace);
    const publication = await publicationOrThrow(workspace, repositoryId);
    const published = await recordPublication(workspace, repositoryId, publication, {
      localOid: publication.commits.at(-1)?.oid ?? "",
      sha: "f".repeat(40),
    });

    // The commits are on the provider by then; refusing to move a directory is
    // better than either losing a history or interleaving two.
    expect(published).toEqual({ repositoryId, moved: false });
  });
});
