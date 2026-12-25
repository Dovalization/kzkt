import "fake-indexeddb/auto";

import { setConfig } from "isomorphic-git";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toOldRepositoryId, toRepositoryId } from "@/workspace/repository";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit, readLog } from "@/workspace/storage/history";
import { pushBranch, readOrigin, writeOrigin } from "@/workspace/storage/remote";
import { readFile, writeFile } from "@/workspace/storage/working-tree";
import { ensureClone, findCloneId } from "@/workspace/storage/workspace";

import { asCloned } from "./as-cloned";

/** One folder has one repository, and one repository has one folder. */

const requested = vi.hoisted(() => [] as string[]);
vi.mock("isomorphic-git/http/web", () => ({
  default: {
    request: ({ url }: { url: string }) => {
      requested.push(url);
      return Promise.reject(new Error("No request leaves this test."));
    },
  },
}));

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const DESIGN = "plan.design.yaml";
const OURS = { gitProvider: "github", host: "github.com", projectPath: "acme/shared-x" };
const OTHERS = ["acme-shared/x", "acme/shared_x", "acme/shared.x"].map((projectPath) => ({
  ...OURS,
  projectPath,
}));
const OLD_ID = toOldRepositoryId(OURS);

/** Our clone in the folder that it had before, with a commit that was not sent. */
const seedOldClone = async (): Promise<string> => {
  const workspace = (expect.getState().currentTestName ?? "").replace(/[^a-z0-9]+/gi, "-");
  await asCloned(workspace, OLD_ID, "main", [{ path: DESIGN, text: "title: Sent\n" }], OURS);
  await writeFile(workspace, OLD_ID, DESIGN, "title: Not sent\n");
  await commit(workspace, OLD_ID, "Not sent", AUTHOR);
  return workspace;
};

beforeEach(() => {
  requested.length = 0;
  vi.stubGlobal("fetch", () => Promise.resolve(new Response()));
});

describe("the folder of a new clone", () => {
  it("is another one for each address", () => {
    const addresses = [
      OURS,
      ...OTHERS,
      { ...OURS, projectPath: "Acme/shared-x" },
      { ...OURS, projectPath: "acme/shared/x" },
      { ...OURS, projectPath: "acme/shared_2d_x" },
      { ...OURS, gitProvider: "gitlab" },
      { ...OURS, host: "github.com.acme", projectPath: "shared-x" },
      { ...OURS, host: "github-com" },
    ];
    const ids = addresses.map(toRepositoryId);
    expect(new Set(ids).size).toBe(addresses.length);
    for (const id of ids) {
      expect(id).toMatch(/^[\w.-]+$/);
      expect(addresses.map(toOldRepositoryId)).not.toContain(id);
    }
  });
});

describe("a clone in an older folder", () => {
  it("is found by its own address, with the commits that were not sent", async () => {
    const workspace = await seedOldClone();
    expect(await findCloneId(workspace, OURS)).toBe(OLD_ID);
    expect(await ensureClone(workspace, OLD_ID, OURS, "main")).toEqual({ isCloned: false });
    expect(await readLog(workspace, OLD_ID)).toHaveLength(2);

    await expect(pushBranch(workspace, OLD_ID, "main")).rejects.toThrow();
    expect(requested).toEqual([expect.stringContaining("github.com/acme/shared-x.git/")]);
  });

  it("is found before a design of it was opened, which is when it has no provider name", async () => {
    const workspace = await seedOldClone();
    const disk = { fs: getWorkspaceFilesystem(workspace), dir: `/${OLD_ID}` };
    await setConfig({ ...disk, path: "kzkt.gitProvider", value: undefined });
    expect(await findCloneId(workspace, OURS)).toBe(OLD_ID);
  });

  it("is not the one of another provider at the same address", async () => {
    const other = { ...OURS, gitProvider: "gitlab" };
    const files = [{ path: DESIGN, text: "title: Sent\n" }];
    await asCloned("another-provider", toOldRepositoryId(other), "main", files, OURS);
    expect(await findCloneId("another-provider", other)).toBe(toRepositoryId(other));
  });

  it.each(OTHERS)("is not opened for $projectPath, which clones for itself", async (other) => {
    const workspace = await seedOldClone();
    expect(toOldRepositoryId(other)).toBe(OLD_ID);

    const id = await findCloneId(workspace, other);
    expect(id).not.toBe(OLD_ID);
    await expect(ensureClone(workspace, id, other, "main")).rejects.toThrow();
    expect(requested).toEqual([expect.stringContaining(`github.com/${other.projectPath}.git/`)]);
    expect(await readFile(workspace, id, DESIGN)).toBeUndefined();
    expect(await readOrigin(workspace, OLD_ID)).toEqual(OURS);
    expect(await readFile(workspace, OLD_ID, DESIGN)).toBe("title: Not sent\n");
  });
});

describe("a folder that has another repository", () => {
  it("is refused, and stays as it is", async () => {
    const workspace = await seedOldClone();
    for (const other of OTHERS) {
      await expect(ensureClone(workspace, OLD_ID, other, "main")).rejects.toThrow(/another/);
      await expect(writeOrigin(workspace, OLD_ID, other)).rejects.toThrow(/another/);
    }
    expect(requested).toEqual([]);
    expect(await readOrigin(workspace, OLD_ID)).toEqual(OURS);
    expect(await readLog(workspace, OLD_ID)).toHaveLength(2);
  });
});
