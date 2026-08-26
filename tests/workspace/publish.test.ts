import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { commit } from "@/workspace/storage/history";
import { readPublication, recordPublication } from "@/workspace/storage/publish";
import { createScratchDesign } from "@/workspace/storage/scratch";
import { readRemoteBase, readRemoteSha } from "@/workspace/storage/working-copy";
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
  it("lets go of the local copy, because the remote has its history now", async () => {
    const workspace = freshWorkspace();
    const { repositoryId } = await withTwoCommits(workspace);
    const publication = await publicationOrThrow(workspace, repositoryId);

    const published = await recordPublication(
      workspace,
      repositoryId,
      publication,
      { localOid: publication.commits.at(-1)?.oid ?? "", sha: "f".repeat(40) },
      true,
    );

    /*
     * A repository holds MANY designs, which is what makes discarding right.
     * Renaming this to the directory the address maps to would make a copy
     * with one design in it claim to be the whole repository — and where one
     * already existed, leave two working copies of the same thing. The design
     * is an ordinary design in an ordinary repository now.
     */
    expect(published).toEqual({ discarded: true });
    expect(await readRepositories(workspace)).toEqual([]);
  });

  it("keeps it when only some of the commits arrived", async () => {
    const workspace = freshWorkspace();
    const { repositoryId } = await withTwoCommits(workspace);
    const publication = await publicationOrThrow(workspace, repositoryId);
    const first = publication.commits[0];

    const published = await recordPublication(
      workspace,
      repositoryId,
      publication,
      { localOid: first?.oid ?? "", sha: "f".repeat(40) },
      false,
    );

    // The tail exists here and nowhere else, so discarding would delete it.
    // The copy stays, with a remote recorded, and an ordinary push finishes.
    expect(published).toEqual({ discarded: false });
    const [kept] = await readRepositories(workspace);
    expect(kept?.origin).toEqual(ORIGIN);
    expect(kept?.unpushed).toBe(1);
  });

  it("records both halves of the pair, so the next push is an ordinary one", async () => {
    const workspace = freshWorkspace();
    const { repositoryId } = await withTwoCommits(workspace);
    const publication = await publicationOrThrow(workspace, repositoryId);
    const first = publication.commits[0];

    await recordPublication(
      workspace,
      repositoryId,
      publication,
      { localOid: first?.oid ?? "", sha: "f".repeat(40) },
      false,
    );

    expect(await readRemoteBase(workspace, repositoryId, "main")).toBe(first?.oid);
    expect(await readRemoteSha(workspace, repositoryId, "main")).toBe("f".repeat(40));
  });
});
