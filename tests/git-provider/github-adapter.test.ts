import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();
const get = vi.fn();
vi.mock("@/git-provider/storage/github/client", () => ({
  createGitHubClient: () => ({ send, get, getAll: vi.fn() }),
}));

import { githubPort } from "@/git-provider/storage/github/adapter";

import type { GitProviderConnection } from "@/git-provider/identity";
import type { Repository } from "@/git-provider/repository";

/**
 * How a commit finds its parent.
 *
 * **The one thing this file exists for.** `parentSha: undefined` meant two
 * things at once — "I have no parent" and "this repository is empty" — and the
 * second sent every such write down the bootstrap path, which has a commit
 * message of its own. Publishing a local design into a repository that was not
 * empty therefore recorded its first commit as "Initialize repository", which
 * is the one promise publishing makes broken on its first line. Found by
 * publishing to a real repository; nothing here had ever tested the adapter.
 * `docs/MILESTONE-33.md`
 */

const CONNECTION = {
  gitProvider: "github",
  host: "github.com",
  credential: { status: "active", accessToken: "token" },
} as unknown as GitProviderConnection;

const REPOSITORY: Repository = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "acme/platform",
};

const ok = (data: unknown) => ({
  outcome: "ok" as const,
  data,
  etag: undefined,
  budget: undefined,
});

/** The three git-data calls a normal commit makes, in the order it makes them. */
const respondToNormalPath = () => {
  send.mockImplementation((_method: string, path: string) => {
    if (path.endsWith("/git/trees")) return Promise.resolve(ok({ sha: "tree-1" }));
    if (path.endsWith("/git/commits")) return Promise.resolve(ok({ sha: "commit-1" }));
    return Promise.resolve(ok({}));
  });
};

const request = {
  parentSha: undefined,
  message: "Add design: Payments",
  files: [{ path: "p.design.yaml", text: "x\n" }],
};

describe("a commit with no parent given", () => {
  beforeEach(() => {
    send.mockReset();
    get.mockReset();
  });

  it("builds on the branch when the branch is there", async () => {
    // The ref, then the parent commit whose tree the new one builds on.
    get.mockImplementation((path: string) =>
      Promise.resolve(
        path.includes("/git/ref/")
          ? ok({ object: { sha: "head-1" } })
          : ok({ sha: "head-1", tree: { sha: "tree-0" } }),
      ),
    );
    respondToNormalPath();

    const result = await githubPort(CONNECTION).writeCommit(REPOSITORY, "main", request);

    expect(result).toEqual({ kind: "committed", sha: "commit-1" });
    // The git-data path, not the Contents API — so the author's message is what
    // the commit carries.
    const commitCall = send.mock.calls.find((call) => String(call[1]).endsWith("/git/commits"));
    expect(commitCall?.[2]).toMatchObject({ message: "Add design: Payments", parents: ["head-1"] });
    expect(send.mock.calls.some((call) => String(call[1]).includes("/contents/"))).toBe(false);
  });

  it("bootstraps only when the branch is not there at all", async () => {
    get.mockResolvedValue({ outcome: "not-found" as const });
    send.mockResolvedValue(ok({ commit: { sha: "boot-1" } }));

    const result = await githubPort(CONNECTION).writeCommit(REPOSITORY, "main", request);

    expect(result).toEqual({ kind: "committed", sha: "boot-1" });
    const bootstrap = send.mock.calls.find((call) => String(call[1]).includes("/contents/"));
    // One file IS the commit, so it carries the message somebody wrote rather
    // than the one that exists for the two-commit case.
    expect(bootstrap?.[2]).toMatchObject({ message: "Add design: Payments" });
  });

  it("keeps its own message when a second commit follows it", async () => {
    get.mockResolvedValue({ outcome: "not-found" as const });
    send.mockImplementation((_method: string, path: string) => {
      if (path.includes("/contents/")) return Promise.resolve(ok({ commit: { sha: "boot-1" } }));
      if (path.endsWith("/git/trees")) return Promise.resolve(ok({ sha: "tree-1" }));
      if (path.endsWith("/git/commits")) return Promise.resolve(ok({ sha: "commit-1" }));
      return Promise.resolve(ok({}));
    });
    get.mockImplementation((path: string) =>
      Promise.resolve(
        path.includes("/git/ref/")
          ? { outcome: "not-found" as const }
          : ok({ sha: "boot-1", tree: { sha: "tree-0" } }),
      ),
    );

    await githubPort(CONNECTION).writeCommit(REPOSITORY, "main", {
      ...request,
      files: [...request.files, { path: "second.design.yaml", text: "y\n" }],
    });

    // Two commits both saying "Add design: X" reads as the same thing having
    // happened twice, which is what the generic message is for.
    const bootstrap = send.mock.calls.find((call) => String(call[1]).includes("/contents/"));
    expect(bootstrap?.[2]).toMatchObject({ message: "Initialize repository" });
  });
});

describe("a commit that names its parent", () => {
  beforeEach(() => {
    send.mockReset();
    get.mockReset();
  });

  it("is refused as stale when the branch has moved past it", async () => {
    get.mockResolvedValue(ok({ object: { sha: "head-2" } }));

    const result = await githubPort(CONNECTION).writeCommit(REPOSITORY, "main", {
      ...request,
      parentSha: "head-1",
    });

    // The check that makes concurrent editing safe without a lock, and the one
    // outcome with a recovery: refresh, rebase, replay.
    expect(result).toEqual({ kind: "stale" });
    expect(send).not.toHaveBeenCalled();
  });

  it("is refused when the branch is not there", async () => {
    get.mockResolvedValue({ outcome: "not-found" as const });

    const result = await githubPort(CONNECTION).writeCommit(REPOSITORY, "main", {
      ...request,
      parentSha: "head-1",
    });

    expect(result).toEqual({ kind: "failed", reason: "no such branch" });
  });
});
