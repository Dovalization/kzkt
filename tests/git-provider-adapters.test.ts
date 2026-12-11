import { afterEach, describe, expect, it, vi } from "vitest";

import { createGithubPort } from "@/git-provider/storage/github/adapter";
import { createGitlabPort } from "@/git-provider/storage/gitlab/adapter";

import type { GitProviderConnection } from "@/git-provider/identity";

/**
 * What a listing says when an answer is not the shape the adapter expects.
 *
 * A body that fails its schema is an answer that the app cannot read. It is
 * not an account with no repositories, which the repository list shows as
 * "you have not chosen repositories yet".
 */

const connectionOn = (gitProvider: "github" | "gitlab", host: string): GitProviderConnection => ({
  gitProvider,
  host,
  capability: "repositories",
  source: "connect",
  credential: { status: "active", accessToken: "token" },
});

const answerWith = (body: unknown) => {
  const fetchStub = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
  vi.stubGlobal("fetch", fetchStub);
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a listing whose answer does not match its schema", () => {
  it("is unavailable on GitHub, not an empty account", async () => {
    answerWith({ total_count: 1, items: [] });
    const listing = await createGithubPort(connectionOn("github", "github.com")).listRepositories();

    expect(listing).toEqual({ kind: "unavailable" });
  });

  it("is unavailable on GitLab, not an empty account", async () => {
    answerWith({ message: "not a list of projects" });
    const listing = await createGitlabPort(connectionOn("gitlab", "gitlab.com")).listRepositories();

    expect(listing).toEqual({ kind: "unavailable" });
  });

  it("is still listed, and empty, when the answer is a real empty account", async () => {
    answerWith({ total_count: 0, installations: [] });
    const listing = await createGithubPort(connectionOn("github", "github.com")).listRepositories();

    expect(listing).toEqual({ kind: "listed", repositories: [] });
  });
});

describe("a listing refused while the refresh of its credential waits", () => {
  it("is unavailable, so the page says try again and not sign in again", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 401 })),
    );
    const { createGitProviderPort } = await import("@/git-provider/storage/git-provider-port");
    const awaitingRefresh: GitProviderConnection = {
      ...connectionOn("gitlab", "gitlab.com"),
      credential: {
        status: "active",
        accessToken: "run-out",
        expiresAtMs: Date.now() - 60_000,
        refreshToken: "refresh",
      },
    };

    const listing = await createGitProviderPort(awaitingRefresh)?.listRepositories();

    expect(listing).toEqual({ kind: "unavailable" });
  });

  it("is still unauthorized when the access token has time left", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 401 })),
    );
    const { createGitProviderPort } = await import("@/git-provider/storage/git-provider-port");

    const listing = await createGitProviderPort(
      connectionOn("gitlab", "gitlab.com"),
    )?.listRepositories();

    expect(listing).toEqual({ kind: "unauthorized" });
  });
});
