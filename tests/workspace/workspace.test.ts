import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { commit } from "@/workspace/storage/history";
import { openWorkingCopy, recordOrigin } from "@/workspace/storage/working-copy";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";
import { forgetRepository, readRepositories, readWorkspace } from "@/workspace/storage/workspace";
import { repositoriesIn } from "@/workspace/workspace";

/**
 * What this browser is holding, read off the disk.
 *
 * **There is no manifest to assert against**, which is the decision under test
 * as much as the reading: every field here comes from somewhere git already
 * keeps it, so a repository that was never registered anywhere still appears,
 * and one whose remote changed says so without anything being updated.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const DESIGN = "systems/checkout.design.yaml";
const TEXT = "schema: sdc/design@2\ntitle: Checkout\n";
const SHA = "a".repeat(40);

const ORIGIN = { gitProvider: "github", host: "github.com", projectPath: "acme/platform" };

const freshWorkspace = (): string =>
  (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");

/** A repository as opening a design leaves one: a snapshot, and an origin. */
const opened = async (workspace: string, id: string, origin = ORIGIN): Promise<void> => {
  await openWorkingCopy(workspace, id, "main", { sha: SHA, files: [{ path: DESIGN, text: TEXT }] });
  await recordOrigin(workspace, id, origin);
};

describe("the repositories this browser holds", () => {
  it("finds them by their directories, with no record of them anywhere", async () => {
    const workspace = freshWorkspace();
    await opened(workspace, "acme-platform");
    await opened(workspace, "acme-checkout", { ...ORIGIN, projectPath: "acme/checkout" });

    const found = repositoriesIn(await readWorkspace(workspace));

    // `workspace.ts` has had a `Map` since Phase 32 with nothing building one.
    expect(found.map((each) => each.id).sort()).toEqual(["acme-checkout", "acme-platform"]);
  });

  it("names one after its project path, which is what somebody would say", async () => {
    const workspace = freshWorkspace();
    await opened(workspace, "acme-platform");

    const [found] = repositoriesIn(await readWorkspace(workspace));

    expect(found?.name).toBe("acme/platform");
    expect(found?.remote).toBe("https://github.com/acme/platform.git");
  });

  it("keeps a repository with no remote, and says it has none", async () => {
    const workspace = freshWorkspace();
    await initRepository(workspace, "scratch");
    await writeFile(workspace, "scratch", DESIGN, TEXT);
    await commit(workspace, "scratch", "start", AUTHOR);

    const [found] = repositoriesIn(await readWorkspace(workspace));

    // Absent is a real state — `git init` with no remote is a repository with
    // zero destinations, and it is the case where clearing this browser's
    // storage loses the work outright.
    expect(found?.id).toBe("scratch");
    expect(found?.remote).toBeUndefined();
  });

  it("ignores a directory that is not a repository", async () => {
    const workspace = freshWorkspace();
    await opened(workspace, "acme-platform");
    const { workspaceFilesystem } = await import("@/workspace/storage/filesystem");
    await workspaceFilesystem(workspace).promises.mkdir("/not-a-repo");

    expect(repositoriesIn(await readWorkspace(workspace)).map((each) => each.id)).toEqual([
      "acme-platform",
    ]);
  });
});

describe("what a repository holds, without opening it", () => {
  it("lists its designs by name, sorted", async () => {
    const workspace = freshWorkspace();
    await opened(workspace, "acme-platform");
    await writeFile(workspace, "acme-platform", "a.design.yaml", TEXT);
    await writeFile(workspace, "acme-platform", "notes.md", "not a design");

    const [found] = await readRepositories(workspace);

    // The name rather than the path: `docs/FORMAT.md` §3 makes the path without
    // the extension a design's identity, and it is what the route carries.
    expect(found?.designs).toEqual(["a", "systems/checkout"]);
  });

  it("counts what is uncommitted and what has not been pushed", async () => {
    const workspace = freshWorkspace();
    await opened(workspace, "acme-platform");

    await writeFile(workspace, "acme-platform", DESIGN, `${TEXT}# edited\n`);
    await commit(workspace, "acme-platform", "edit it", AUTHOR);
    await writeFile(workspace, "acme-platform", DESIGN, `${TEXT}# edited again\n`);

    const [found] = await readRepositories(workspace);

    // Two facts, two numbers — the same split the status bar draws as `main*`
    // and `↑1`, because a single state word has to pick one of them to show.
    expect(found?.branch).toBe("main");
    expect(found?.uncommitted).toBe(1);
    expect(found?.unpushed).toBe(1);
  });

  it("carries the origin in the parts a route is built from", async () => {
    const workspace = freshWorkspace();
    await opened(workspace, "acme-platform");

    const [found] = await readRepositories(workspace);

    // Parsed once, by the thing that read it. Re-deriving these at the call
    // site would need the provider guessed from the host, and only the
    // connection that opened the repository ever knew it.
    expect(found?.origin).toEqual(ORIGIN);
  });
});

describe("taking a repository out of this browser", () => {
  it("removes it and everything under it", async () => {
    const workspace = freshWorkspace();
    await opened(workspace, "acme-platform");
    await opened(workspace, "acme-checkout", { ...ORIGIN, projectPath: "acme/checkout" });

    await forgetRepository(workspace, "acme-platform");

    // The only way anything leaves a workspace. Without one it accumulates
    // whatever is ever put in it, which is how a directory named after an
    // absent value ended up in one with nothing that could remove it.
    expect(repositoriesIn(await readWorkspace(workspace)).map((each) => each.id)).toEqual([
      "acme-checkout",
    ]);
  });

  /*
   * `true` rather than the `undefined` this pinned when the call returned
   * `void`: a repository that was never here IS gone, which is the question
   * being asked, and answering `false` would send a caller to a failure toast
   * about a removal that has nothing left to do.
   */
  it("calls one that is not there gone, and disturbs nothing", async () => {
    const workspace = freshWorkspace();
    await opened(workspace, "acme-platform");

    await expect(forgetRepository(workspace, "never-existed")).resolves.toBe(true);
    expect(repositoriesIn(await readWorkspace(workspace))).toHaveLength(1);
  });

  it("reports a repository it actually removed", async () => {
    const workspace = freshWorkspace();
    await opened(workspace, "acme-platform");

    await expect(forgetRepository(workspace, "acme-platform")).resolves.toBe(true);
    expect(repositoriesIn(await readWorkspace(workspace))).toHaveLength(0);
  });
});
