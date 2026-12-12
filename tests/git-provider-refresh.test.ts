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
