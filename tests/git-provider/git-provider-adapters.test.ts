import { afterEach, describe, expect, it, vi } from "vitest";

import { createGitHubPort } from "@/git-provider/storage/github/adapter";
import { createGitLabPort } from "@/git-provider/storage/gitlab/adapter";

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
  credential: { kind: "active", accessToken: "token" },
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
    const listing = await createGitHubPort(connectionOn("github", "github.com")).listRepositories();

    expect(listing).toEqual({ kind: "unavailable" });
  });

  it("is unavailable on GitLab, not an empty account", async () => {
    answerWith({ message: "not a list of projects" });
    const listing = await createGitLabPort(connectionOn("gitlab", "gitlab.com")).listRepositories();

    expect(listing).toEqual({ kind: "unavailable" });
  });

  it("is still listed, and empty, when the answer is a real empty account", async () => {
    answerWith({ total_count: 0, installations: [] });
    const listing = await createGitHubPort(connectionOn("github", "github.com")).listRepositories();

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
        kind: "active",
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

/** Answers by address, and keeps what each request carried. */
const serve = (pages: Record<string, { body: unknown; next?: string }>) => {
  const sent: { url: string; authorization: string | undefined }[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const headers = init?.headers as Record<string, string> | undefined;
    sent.push({ url, authorization: headers?.["Authorization"] });
    const page = pages[url];
    if (!page) return new Response("", { status: 404 });
    return Response.json(page.body, {
      headers: page.next ? { link: `<${page.next}>; rel="next"` } : {},
    });
  });
  return sent;
};

describe("a listing over more than one page", () => {
  it("has the repositories of each GitHub installation, asked for with the token", async () => {
    const api = "https://api.github.com/user/installations";
    const repository = (name: string, isPrivate: boolean) => ({
      full_name: `ada/${name}`,
      default_branch: "main",
      private: isPrivate,
    });
    const sent = serve({
      [`${api}?per_page=100`]: { body: { installations: [{ id: 1 }] }, next: `${api}?page=2` },
      [`${api}?page=2`]: { body: { installations: [{ id: 2 }] } },
      [`${api}/1/repositories?per_page=100`]: {
        body: { repositories: [repository("one", true)] },
      },
      [`${api}/2/repositories?per_page=100`]: {
        body: { repositories: [repository("two", false)] },
      },
    });

    const listing = await createGitHubPort(connectionOn("github", "github.com")).listRepositories();

    expect(listing).toEqual({
      kind: "listed",
      repositories: [
        {
          repository: { gitProvider: "github", host: "github.com", projectPath: "ada/one" },
          defaultBranch: "main",
          isPrivate: true,
        },
        {
          repository: { gitProvider: "github", host: "github.com", projectPath: "ada/two" },
          defaultBranch: "main",
          isPrivate: false,
        },
      ],
    });
    expect(sent.map((each) => each.authorization)).toEqual(Array(4).fill("Bearer token"));
  });

  it("has the projects of each GitLab page, asked for with the token", async () => {
    const second = "https://gitlab.com/api/v4/projects?page=2";
    const project = (name: string, visibility: string) => ({
      path_with_namespace: `ada/${name}`,
      default_branch: null,
      visibility,
    });
    const sent: (string | undefined)[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      sent.push((init?.headers as Record<string, string> | undefined)?.["Authorization"]);
      return url === second
        ? Response.json([project("two", "public")])
        : Response.json([project("one", "internal")], {
            headers: { link: `<${second}>; rel="next"` },
          });
    });

    const listing = await createGitLabPort(connectionOn("gitlab", "gitlab.com")).listRepositories();

    expect(listing).toMatchObject({
      kind: "listed",
      repositories: [
        { repository: { projectPath: "ada/one" }, defaultBranch: "main", isPrivate: true },
        { repository: { projectPath: "ada/two" }, defaultBranch: "main", isPrivate: false },
      ],
    });
    expect(sent).toEqual(["Bearer token", "Bearer token"]);
  });
});

describe("a listing that the Git provider refuses", () => {
  const PORTS = {
    github: () => createGitHubPort(connectionOn("github", "github.com")),
    gitlab: () => createGitLabPort(connectionOn("gitlab", "gitlab.com")),
  };

  it.each(Object.values(PORTS))("says sign in again for a 401, and only for that", async (port) => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 401 }));
    expect(await port().listRepositories()).toEqual({ kind: "unauthorized" });

    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    expect(await port().listRepositories()).toEqual({ kind: "unavailable" });
  });

  it.each([createGitHubPort, createGitLabPort])(
    "is not asked for with a credential that ran out",
    (createPort) => {
      const revoked: GitProviderConnection = {
        ...connectionOn("github", "github.com"),
        credential: { kind: "revoked" },
      };

      expect(() => createPort(revoked)).toThrow("expired credential");
    },
  );
});

describe("whether a refresh still waits", () => {
  const listWith = async (
    credential: { expiresAtMs: number; refreshToken?: string },
    answer: () => Response,
  ) => {
    vi.stubGlobal("fetch", async () => answer());
    const { createGitProviderPort } = await import("@/git-provider/storage/git-provider-port");
    return await createGitProviderPort({
      ...connectionOn("gitlab", "gitlab.com"),
      credential: { kind: "active", accessToken: "access", ...credential },
    })?.listRepositories();
  };
  const refused = () => new Response("", { status: 401 });

  it("does not wait where there is no token to refresh with", async () => {
    const listing = await listWith({ expiresAtMs: Date.now() - 60_000 }, refused);

    expect(listing).toEqual({ kind: "unauthorized" });
  });

  it("does not wait while the access token has time left", async () => {
    const credential = { expiresAtMs: Date.now() + 60_000, refreshToken: "refresh" };

    expect(await listWith(credential, refused)).toEqual({ kind: "unauthorized" });
  });

  it("does not hide a list that came", async () => {
    const credential = { expiresAtMs: Date.now() - 60_000, refreshToken: "refresh" };

    expect(await listWith(credential, () => Response.json([]))).toEqual({
      kind: "listed",
      repositories: [],
    });
  });
});
