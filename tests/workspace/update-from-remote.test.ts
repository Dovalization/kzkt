import "fake-indexeddb/auto";

import { describe, expect, it, vi } from "vitest";

import type * as RemoteModule from "@/workspace/storage/remote";

/*
 * `remote.ts` is the only module that touches the wire, and the fetch is the
 * one call here that would. The clone already holds `refs/remotes/origin/main`,
 * and a test moves that ref the way a fetch would, so the stub has nothing to
 * do.
 */
vi.mock("@/workspace/storage/remote", async (importActual) => ({
  ...(await importActual<typeof RemoteModule>()),
  fetchRemote: async () => undefined,
}));

import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit, readHeadOid } from "@/workspace/storage/history";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";
import { readFile, writeFile } from "@/workspace/storage/working-tree";
import { pullBranch } from "@/workspace/storage/workspace";

import { asCloned } from "./as-cloned";

/**
 * A39: the repository page lists a clone that nobody fetched, so a design
 * pushed from elsewhere is not there until a design opens and reconciles. The
 * update takes the remote's version when nothing here would be lost, and keeps
 * the branch where it is otherwise.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const DESIGN = "checkout.design.yaml";
const BEFORE = "schema: sdc/design@2\ntitle: Checkout\n";
const AFTER = "schema: sdc/design@2\ntitle: Checkout, revised\n";

const freshWorkspace = (): string =>
  (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");

/**
 * Somebody else pushed: the remote's branch moves to a commit this copy does
 * not have, written with plumbing so it enters no local branch's history.
 */
const remoteMovesTo = async (workspace: string, id: string, text: string): Promise<string> => {
  const { resolveRef, writeBlob, writeCommit, writeRef, writeTree } =
    await import("isomorphic-git");
  const at = { fs: getWorkspaceFilesystem(workspace), dir: `/${id}` };

  const parent = await resolveRef({ ...at, ref: "refs/remotes/origin/main" });
  const blob = await writeBlob({ ...at, blob: new TextEncoder().encode(text) });
  const tree = await writeTree({
    ...at,
    tree: [{ mode: "100644", path: DESIGN, oid: blob, type: "blob" }],
  });
  const who = { name: "Someone", email: "else@example.com", timestamp: 1, timezoneOffset: 0 };
  const oid = await writeCommit({
    ...at,
    commit: { tree, parent: [parent], author: who, committer: who, message: "their work" },
  });

  await writeRef({ ...at, ref: "refs/remotes/origin/main", value: oid, force: true });
  return oid;
};

describe("updating a clone from its remote", () => {
  it("takes the remote's newer version when nothing here would be lost", async () => {
    const workspace = freshWorkspace();
    await asCloned(workspace, "acme-platform", "main", [{ path: DESIGN, text: BEFORE }]);
    const theirs = await remoteMovesTo(workspace, "acme-platform", AFTER);

    expect(await pullBranch(workspace, "acme-platform")).toBe("updated");

    expect(await readHeadOid(workspace, "acme-platform")).toBe(theirs);
    expect(await readFile(workspace, "acme-platform", DESIGN)).toBe(AFTER);
  });

  it("waits for the step of another tab, and then takes what is there", async () => {
    const workspace = freshWorkspace();
    await asCloned(workspace, "acme-platform", "main", [{ path: DESIGN, text: BEFORE }]);
    const mine = await readHeadOid(workspace, "acme-platform");
    const theirs = await remoteMovesTo(workspace, "acme-platform", AFTER);
    const otherTab = { finish: () => {} };
    const theirStep = runInRepositoryTurn(
      workspace,
      "acme-platform",
      () =>
        new Promise<void>((resolve) => {
          otherTab.finish = resolve;
        }),
    );

    const pull = pullBranch(workspace, "acme-platform");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await readHeadOid(workspace, "acme-platform")).toBe(mine);

    otherTab.finish();
    await theirStep;
    expect(await pull).toBe("updated");
    expect(await readHeadOid(workspace, "acme-platform")).toBe(theirs);
  });

  it("says so when there is nothing newer", async () => {
    const workspace = freshWorkspace();
    await asCloned(workspace, "acme-platform", "main", [{ path: DESIGN, text: BEFORE }]);

    expect(await pullBranch(workspace, "acme-platform")).toBe("current");
  });

  it("keeps uncommitted work, and the branch with it", async () => {
    const workspace = freshWorkspace();
    await asCloned(workspace, "acme-platform", "main", [{ path: DESIGN, text: BEFORE }]);
    const mine = await readHeadOid(workspace, "acme-platform");
    await writeFile(workspace, "acme-platform", DESIGN, `${BEFORE}replicas: 3\n`);
    await remoteMovesTo(workspace, "acme-platform", AFTER);

    expect(await pullBranch(workspace, "acme-platform")).toBe("kept");

    expect(await readHeadOid(workspace, "acme-platform")).toBe(mine);
    expect(await readFile(workspace, "acme-platform", DESIGN)).toBe(`${BEFORE}replicas: 3\n`);
  });

  it("keeps a commit the remote does not hold", async () => {
    const workspace = freshWorkspace();
    await asCloned(workspace, "acme-platform", "main", [{ path: DESIGN, text: BEFORE }]);
    await writeFile(workspace, "acme-platform", DESIGN, `${BEFORE}replicas: 3\n`);
    const mine = await commit(workspace, "acme-platform", "scale it", AUTHOR);
    await remoteMovesTo(workspace, "acme-platform", AFTER);

    expect(await pullBranch(workspace, "acme-platform")).toBe("kept");

    expect(await readHeadOid(workspace, "acme-platform")).toBe(mine);
  });
});
