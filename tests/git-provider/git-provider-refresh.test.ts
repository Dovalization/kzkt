import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GitProviderConnection } from "@/git-provider/identity";

/**
 * What a refresh does when the token endpoint cannot answer.
 *
 * `env.ts` parses the environment once, at import, so each test sets the
 * client of the Git provider first and imports the module after.
 */

const NOW_MS = 1_700_000_000_000;

const dueConnection: GitProviderConnection = {
  gitProvider: "gitlab",
  host: "gitlab.com",
  capability: "repositories",
  source: "connect",
  credential: {
    kind: "active",
    accessToken: "old-access",
    expiresAtMs: NOW_MS - 1,
    refreshToken: "refresh",
  },
};

const refreshWith = async (fetchStub: () => Promise<Response>) => {
  vi.stubGlobal("fetch", vi.fn(fetchStub));
  const { refreshCredential } = await import("@/git-provider/storage/credential-exchange");
  return refreshCredential(dueConnection, NOW_MS);
};

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("AUTH_GITLAB_ID", "client-id");
  vi.stubEnv("AUTH_GITLAB_SECRET", "client-secret");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a refresh that the token endpoint did not judge", () => {
  it("keeps the credential after a network error", async () => {
    const credential = await refreshWith(async () => {
      throw new TypeError("fetch failed");
    });

    expect(credential).toEqual(dueConnection.credential);
  });

  it("keeps the credential after a server error or a rate limit", async () => {
    const afterServerError = await refreshWith(async () => new Response("", { status: 502 }));
    const afterRateLimit = await refreshWith(async () => new Response("", { status: 429 }));

    expect(afterServerError).toEqual(dueConnection.credential);
    expect(afterRateLimit).toEqual(dueConnection.credential);
  });

  it("keeps the credential after the plainest server error, a 500", async () => {
    const credential = await refreshWith(async () => new Response("", { status: 500 }));

    expect(credential).toEqual(dueConnection.credential);
  });

  it("revokes the credential when the Git provider refuses the refresh token", async () => {
    const credential = await refreshWith(
      async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }),
    );

    expect(credential).toEqual({ kind: "revoked" });
  });
});

describe("a refresh that cannot start", () => {
  it("expires a credential that has no refresh token", async () => {
    const { refreshCredential } = await import("@/git-provider/storage/credential-exchange");
    const { refreshToken: _refreshToken, ...noRefreshToken } = dueConnection.credential as Extract<
      GitProviderConnection["credential"],
      { kind: "active" }
    >;

    const credential = await refreshCredential(
      { ...dueConnection, credential: noRefreshToken },
      NOW_MS,
    );

    expect(credential).toEqual({ kind: "expired" });
  });

  it("makes the credential unavailable when its Git provider is not configured here", async () => {
    vi.stubEnv("AUTH_GITLAB_ID", undefined);
    vi.stubEnv("AUTH_GITLAB_SECRET", undefined);

    const credential = await refreshWith(async () => new Response("", { status: 200 }));

    expect(credential).toEqual({ kind: "unavailable" });
  });
});

describe("the code of a connection, exchanged", () => {
  const INTENT = { gitProvider: "gitlab" as const, host: "gitlab.com" };

  it("keeps the refresh token and the time at which the access token ends", async () => {
    const fetchStub = vi.fn<typeof fetch>(async () =>
      Response.json({ access_token: "access", refresh_token: "again", expires_in: 7200 }),
    );
    vi.stubGlobal("fetch", fetchStub);
    const { exchangeCode } = await import("@/git-provider/storage/credential-exchange");

    const credential = await exchangeCode(INTENT, "code", "https://kzkt.test/callback", NOW_MS);

    expect(credential).toEqual({
      kind: "active",
      accessToken: "access",
      refreshToken: "again",
      expiresAtMs: NOW_MS + 7_200_000,
    });
    // Without it, GitHub answers in form encoding.
    expect(fetchStub.mock.calls[0]?.[1]?.headers).toMatchObject({ Accept: "application/json" });
  });
});

describe("the code of a connection, at its edges", () => {
  const exchange = async (answer: Response) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer),
    );
    const { exchangeCode } = await import("@/git-provider/storage/credential-exchange");
    return await exchangeCode(
      { gitProvider: "gitlab", host: "gitlab.com" },
      "code",
      "https://kzkt.test/callback",
      NOW_MS,
    );
  };

  it("gives a token that never ends no end, and nothing to refresh it with", async () => {
    const credential = await exchange(Response.json({ access_token: "access" }));

    expect(credential).toStrictEqual({ kind: "active", accessToken: "access" });
  });

  it("gives nothing for a code that the Git provider refuses", async () => {
    expect(await exchange(new Response("", { status: 400 }))).toBeUndefined();
  });
});
