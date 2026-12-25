import "fake-indexeddb/auto";

import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { toAppError } from "@/shared/errors/to-app-error";
import { buildBundle } from "@/workspace/storage/bundle";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit } from "@/workspace/storage/history";
import { createBranch } from "@/workspace/storage/refs";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

/**
 * The escape hatch, asserted against real `git` rather than our own reader.
 *
 * **That is the acceptance, stated that way on purpose** — Phase 32
 * says the bundle "has to work when everything else has not", and a test that
 * read it back with `isomorphic-git` would prove our writer agrees with our
 * reader while saying nothing about whether somebody can actually clone it.
 *
 * This shells out to the `git` on the machine. It is the one test here that
 * does, and it is worth the dependency for the one feature whose whole purpose
 * is surviving the failure of everything around it.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const DESIGN = "checkout.design.yaml";

const runGit = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

const bundled = async (): Promise<{ directory: string; file: string }> => {
  const workspace = (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");
  await initRepository(workspace, "designs");
  await writeFile(workspace, "designs", DESIGN, "replicas: 2\n");
  await commit(workspace, "designs", "Add the checkout design", AUTHOR);
  await writeFile(workspace, "designs", DESIGN, "replicas: 9\n");
  await commit(workspace, "designs", "Scale it up", AUTHOR);

  const bytes = await buildBundle(workspace, "designs");
  expect(bytes).toBeDefined();

  const directory = mkdtempSync(path.join(tmpdir(), "kzkt-bundle-"));
  const file = path.join(directory, "designs.bundle");
  writeFileSync(file, bytes ?? new Uint8Array());
  return { directory, file };
};

describe("a bundle somebody can clone", () => {
  it("passes `git bundle verify`, which is git's own opinion of it", async () => {
    const { directory, file } = await bundled();

    // From inside a repository, because `git bundle verify` requires one — its
    // own constraint, not a property of the bundle. An empty one will do.
    runGit(directory, "init", "verifier");
    const verifier = path.join(directory, "verifier");

    // Stronger than cloning: verify is what says the pack is COMPLETE, and a
    // bundle missing an object can still begin to clone.
    //
    // **Not throwing is the assertion.** `git bundle verify` exits non-zero on a
    // bad bundle and `execFileSync` throws on that, so reaching the next line at
    // all is git's verdict. The refs are checked because the wording of the
    // success message is git's to change and has been.
    const verdict = runGit(verifier, "bundle", "verify", file);

    expect(verdict).toContain("refs/heads/main");
    expect(verdict).toContain("HEAD");
  });

  it("clones with git itself, and the history is all there", async () => {
    const { directory, file } = await bundled();

    runGit(directory, "clone", file, "cloned");
    const cloned = path.join(directory, "cloned");

    expect(runGit(cloned, "log", "--format=%s")).toBe("Scale it up\nAdd the checkout design");
    // The working tree checks out, which is what a missing blob would break
    // while the log still looked right.
    expect(runGit(cloned, "show", "HEAD:checkout.design.yaml")).toBe("replicas: 9");
  });

  it("keeps the author, so the history says who wrote it", async () => {
    const { directory, file } = await bundled();
    runGit(directory, "clone", file, "cloned");

    // Phase 29's rule survives the trip out: a commit says the USER wrote it.
    expect(runGit(path.join(directory, "cloned"), "log", "-1", "--format=%an <%ae>")).toBe(
      "Ada <ada@example.com>",
    );
  });

  it("carries every branch, not just the one you were standing on", async () => {
    const workspace = (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");
    await initRepository(workspace, "designs");
    await writeFile(workspace, "designs", DESIGN, "replicas: 2\n");
    await commit(workspace, "designs", "first", AUTHOR);
    await createBranch(workspace, "designs", "scale-up");
    await writeFile(workspace, "designs", DESIGN, "replicas: 9\n");
    await commit(workspace, "designs", "scale up", AUTHOR);

    const bytes = await buildBundle(workspace, "designs");
    const directory = mkdtempSync(path.join(tmpdir(), "kzkt-bundle-"));
    const file = path.join(directory, "designs.bundle");
    writeFileSync(file, bytes ?? new Uint8Array());

    // Leaving a branch behind because of where you happened to be standing is
    // the kind of loss only noticed later.
    expect(runGit(directory, "bundle", "list-heads", file)).toContain("refs/heads/main");
    expect(runGit(directory, "bundle", "list-heads", file)).toContain("refs/heads/scale-up");
  });

  it("has nothing to bundle before the first commit", async () => {
    const workspace = (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");
    await initRepository(workspace, "designs");

    // `git` refuses an empty bundle rather than writing a useless one, so this
    // says so first instead of producing bytes that cannot be cloned.
    expect(await buildBundle(workspace, "designs")).toBeUndefined();
  });

  it("refuses a history with a hole in it, which would look like a backup and be none", async () => {
    const workspace = "bundle-with-a-hole";
    await initRepository(workspace, "designs");
    await writeFile(workspace, "designs", "checkout.design.yaml", "replicas: 2\n");
    const first = (await commit(workspace, "designs", "first", AUTHOR)) ?? "";
    await writeFile(workspace, "designs", "checkout.design.yaml", "replicas: 9\n");
    await commit(workspace, "designs", "second", AUTHOR);
    const object = `/designs/.git/objects/${first.slice(0, 2)}/${first.slice(2)}`;
    await getWorkspaceFilesystem(workspace).promises.unlink(object);

    const refusal: unknown = await buildBundle(workspace, "designs").catch(
      (error: unknown) => error,
    );

    expect(toAppError(refusal).code).toBe("history-incomplete");
  });
});
