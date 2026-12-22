import { afterEach, describe, expect, it, vi } from "vitest";

import type { GitProviderConnection } from "@/git-provider/identity";

/**
 * What the page of a design at a Git provider does with the credential of the connection.
 *
 * A credential that is dead tells the owner to reconnect. A missing connection and a repository that
 * the listing does not hold are 404, so that a path of somebody else's repository says nothing.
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

const reachAcmeDesigns = async () => {
  const { findReachedRepository } = await import("@/app/designs/[...address]/reach");
  return findReachedRepository("github.com", "acme/designs");
};

afterEach(() => {
  vi.unstubAllGlobals();
  findConnectionByHost.mockReset();
});

describe("reaching a repository through a connection", () => {
  it("is unauthorized when the credential is active and the Git provider refuses it", async () => {
    findConnectionByHost.mockResolvedValue(
      connectionWith({ kind: "active", accessToken: "token" }),
    );
    stubFetchWith(new Response("", { status: 401 }));

    expect(await reachAcmeDesigns()).toEqual({ reason: "unauthorized", gitProvider: "github" });
  });

  it.each(["expired", "revoked"] as const)(
    "is unauthorized, with no request, when the credential is %s",
    async (kind) => {
      findConnectionByHost.mockResolvedValue(connectionWith({ kind }));
      const fetchStub = stubFetchWith(new Response("", { status: 401 }));

      expect(await reachAcmeDesigns()).toEqual({ reason: "unauthorized", gitProvider: "github" });
      expect(fetchStub).not.toHaveBeenCalled();
    },
  );

  it("is not found when the Git provider is not configured here", async () => {
    findConnectionByHost.mockResolvedValue(connectionWith({ kind: "unavailable" }));

    expect(await reachAcmeDesigns()).toBeUndefined();
  });

  it("is not found when no connection names the host", async () => {
    findConnectionByHost.mockResolvedValue(undefined);

    expect(await reachAcmeDesigns()).toBeUndefined();
  });

  it("is not found when the listing does not hold the repository", async () => {
    findConnectionByHost.mockResolvedValue(
      connectionWith({ kind: "active", accessToken: "token" }),
    );
    stubFetchWith(
      new Response(JSON.stringify({ total_count: 0, installations: [] }), { status: 200 }),
    );

    expect(await reachAcmeDesigns()).toBeUndefined();
  });
});
