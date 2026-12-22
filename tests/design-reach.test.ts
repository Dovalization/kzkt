import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GitProviderConnection } from "@/git-provider/identity";

/**
 * What the page of a design at a Git provider does with the credential of the connection.
 *
 * Each answer but one has a step that may help the person. None of them says whether somebody else's
 * repository exists, so a repository that is hidden and one that is not there read the same.
 */

const findConnectionByHost = vi.fn<(host: string) => Promise<GitProviderConnection | undefined>>();

vi.mock("@/git-provider/storage/connections", () => ({ findConnectionByHost }));

const connectionWith = (
  credential: GitProviderConnection["credential"],
): GitProviderConnection => ({
  gitProvider: "github",
  host: "github.com",
  capability: "repositories",
  source: "connect",
  credential,
});

const stubFetchWith = (response: Response) => {
  const fetchStub = vi.fn(async () => response);
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
};

const reach = async (host: string, projectPath: string) => {
  const { findReachedRepository } = await import("@/app/designs/[...address]/reach");
  return findReachedRepository(host, projectPath);
};
const reachAcmeDesigns = () => reach("github.com", "acme/designs");

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("AUTH_GITHUB_ID", "client");
  vi.stubEnv("AUTH_GITHUB_SECRET", "client-value");
  vi.stubEnv("AUTH_GITHUB_APP_SLUG", "kzkt");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  findConnectionByHost.mockReset();
});

describe("reaching a repository through a connection", () => {
  it("is unauthorized when the credential is active and the Git provider refuses it", async () => {
    findConnectionByHost.mockResolvedValue(
      connectionWith({ kind: "active", accessToken: "token" }),
    );
    stubFetchWith(new Response("", { status: 401 }));

    expect(await reachAcmeDesigns()).toEqual({ reason: "refused", gitProvider: "github" });
  });

  it.each(["expired", "revoked"] as const)(
    "is unauthorized, with no request, when the credential is %s",
    async (kind) => {
      findConnectionByHost.mockResolvedValue(connectionWith({ kind }));
      const fetchStub = stubFetchWith(new Response("", { status: 401 }));

      expect(await reachAcmeDesigns()).toEqual({ reason: "refused", gitProvider: "github" });
      expect(fetchStub).not.toHaveBeenCalled();
    },
  );

  it("is not found when the Git provider is not configured here", async () => {
    findConnectionByHost.mockResolvedValue(connectionWith({ kind: "unavailable" }));

    expect(await reachAcmeDesigns()).toBeUndefined();
  });

  it("asks for a connection to a host that this deployment serves, whatever the path says", async () => {
    findConnectionByHost.mockResolvedValue(undefined);
    const fetchStub = stubFetchWith(new Response("", { status: 200 }));

    const answer = await reachAcmeDesigns();
    expect(answer).toEqual({ reason: "not-connected", gitProvider: "github" });
    expect(await reach("github.com", "nobody/no-such-repository")).toEqual(answer);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("is not found when the host is not one that this deployment serves", async () => {
    findConnectionByHost.mockResolvedValue(undefined);

    expect(await reach("git.evil.test", "acme/designs")).toBeUndefined();
  });

  it("gives one answer for a repository that is hidden and one that does not exist", async () => {
    findConnectionByHost.mockResolvedValue(
      connectionWith({ kind: "active", accessToken: "token" }),
    );
    const fetchStub = vi.fn(async () =>
      Promise.resolve(Response.json({ total_count: 0, installations: [] })),
    );
    vi.stubGlobal("fetch", fetchStub);

    const hidden = await reachAcmeDesigns();
    const missing = await reach("github.com", "nobody/no-such-repository");
    expect(hidden).toEqual({
      reason: "not-listed",
      gitProvider: "github",
      canChooseRepositories: true,
    });
    expect(missing).toEqual(hidden);
    // The path never reaches the Git provider, so nothing it says can depend on it.
    expect(JSON.stringify(fetchStub.mock.calls)).not.toContain("no-such-repository");
  });
});
