import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { canRefreshInRequest } from "@/shared/infra/session-read";

import type { GitProviderConnection, GitProviderConnections } from "@/git-provider/identity";
import type { JWT } from "next-auth/jwt";

/**
 * Where a refresh token may be spent, and what the session keeps after it is. ADR-051.
 *
 * A Git provider rotates the refresh token on use. A refresh whose new cookie never reaches the
 * browser leaves it holding a used token, and the next refresh with that token is refused, which
 * revokes the connection. `env.ts` parses the environment at import, so each test imports the
 * modules after it sets the client of the Git provider.
 */

const NOW_MS = 1_700_000_000_000;
const TWO_HOURS_S = 7200;

const dueConnection: GitProviderConnection = {
  gitProvider: "gitlab",
  host: "gitlab.com",
  capability: "repositories",
  source: "connect",
  credential: {
    kind: "active",
    accessToken: "old-access",
    expiresAtMs: NOW_MS - 1,
    refreshToken: "old-refresh",
  },
};

const rotatedTokenAnswer = (accessToken: string, refreshToken: string) =>
  Response.json({
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: TWO_HOURS_S,
    token_type: "bearer",
  });

const stubTokenEndpoint = (answer: () => Response) => {
  const tokenEndpoint = vi.fn<typeof fetch>(() => Promise.resolve(answer()));
  vi.stubGlobal("fetch", tokenEndpoint);
  return tokenEndpoint;
};

const sentRefreshToken = (call: Parameters<typeof fetch> | undefined): unknown => {
  const body = call?.[1]?.body;
  return typeof body === "string"
    ? (JSON.parse(body) as Record<string, unknown>)["refresh_token"]
    : undefined;
};

const loadModules = async () => {
  const { readingJwtCallback, refreshingJwtCallback } = await import("@/shared/infra/session-jwt");
  const identity = await import("@/git-provider/identity");
  const { refreshCredential } = await import("@/git-provider/storage/credential-exchange");
  return { readingJwtCallback, refreshingJwtCallback, refreshCredential, ...identity };
};

type JwtCallbackName = "readingJwtCallback" | "refreshingJwtCallback";

/** What one of the session's `jwt` callbacks answers for a token on a request that is not a sign-in. */
const answerWith = async (callbackName: JwtCallbackName, token: JWT): Promise<JWT> => {
  const callback = (await loadModules())[callbackName];
  const answer = await callback({ token, user: {}, account: null });
  if (!answer) throw new Error("the callback should answer a token");
  return answer;
};

const readSessionInRender = (token: JWT) => answerWith("readingJwtCallback", token);
const readSessionAtEndpoint = (token: JWT) => answerWith("refreshingJwtCallback", token);

const tokenWith = async (connection: GitProviderConnection): Promise<JWT> => {
  const { withConnection } = await loadModules();
  return { sub: "ada", connections: withConnection({}, connection) };
};

const onlyCredential = async (token: JWT) => {
  const { parseConnections } = await loadModules();
  const connections: GitProviderConnections = parseConnections(token["connections"]);
  return Object.values(connections)[0]?.credential;
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW_MS);
  vi.stubEnv("AUTH_GITLAB_ID", "client-id");
  vi.stubEnv("AUTH_GITLAB_SECRET", "client-secret");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("which reads of the session may refresh a credential", () => {
  it("is only a request to the session endpoint", () => {
    expect(canRefreshInRequest(new Request("http://localhost:3000/api/auth/session"))).toBe(true);
    expect(canRefreshInRequest(undefined)).toBe(false);
    expect(
      canRefreshInRequest(
        new Request("http://localhost:3000/api/git/gitlab.com/a/b.git/info/refs"),
      ),
    ).toBe(false);
    expect(canRefreshInRequest(new Request("http://localhost:3000/api/auth/callback/github"))).toBe(
      false,
    );
  });

  it("leaves a due credential alone in a Server Component render, and never calls the token endpoint", async () => {
    const tokenEndpoint = stubTokenEndpoint(() => rotatedTokenAnswer("new-access", "new-refresh"));
    const token = await tokenWith(dueConnection);

    const answer = await readSessionInRender(token);

    expect(tokenEndpoint).not.toHaveBeenCalled();
    expect(await onlyCredential(answer)).toEqual(dueConnection.credential);
  });
});

describe("a refresh on the session endpoint", () => {
  it("keeps the rotated refresh token, and the next refresh sends it", async () => {
    const tokenEndpoint = stubTokenEndpoint(() => rotatedTokenAnswer("new-access", "new-refresh"));
    const refreshed = await readSessionAtEndpoint(await tokenWith(dueConnection));

    expect(sentRefreshToken(tokenEndpoint.mock.calls[0])).toBe("old-refresh");
    expect(await onlyCredential(refreshed)).toMatchObject({
      kind: "active",
      accessToken: "new-access",
      refreshToken: "new-refresh",
    });

    vi.setSystemTime(NOW_MS + TWO_HOURS_S * 1000);
    tokenEndpoint.mockImplementation(() =>
      Promise.resolve(rotatedTokenAnswer("third-access", "third-refresh")),
    );
    await readSessionAtEndpoint(refreshed);

    expect(tokenEndpoint).toHaveBeenCalledTimes(2);
    expect(sentRefreshToken(tokenEndpoint.mock.calls[1])).toBe("new-refresh");
  });
});

describe("two refreshes that hold the same refresh token", () => {
  it("spend it once when they run at the same time, and both keep the new credential", async () => {
    const tokenEndpoint = stubTokenEndpoint(() => rotatedTokenAnswer("new-access", "new-refresh"));
    const { refreshCredential } = await loadModules();

    const [first, second] = await Promise.all([
      refreshCredential(dueConnection, NOW_MS),
      refreshCredential(dueConnection, NOW_MS),
    ]);

    expect(tokenEndpoint).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({ refreshToken: "new-refresh" });
    expect(second).toEqual(first);
  });

  it("spend it once when the second left the browser before the first one's cookie arrived", async () => {
    const tokenEndpoint = stubTokenEndpoint(() => rotatedTokenAnswer("new-access", "new-refresh"));
    const { refreshCredential } = await loadModules();

    const first = await refreshCredential(dueConnection, NOW_MS);
    const late = await refreshCredential(dueConnection, NOW_MS + 5_000);

    expect(tokenEndpoint).toHaveBeenCalledTimes(1);
    expect(late).toEqual(first);
  });

  it("try again after a refresh that could not reach the token endpoint", async () => {
    const tokenEndpoint = stubTokenEndpoint(() => new Response("", { status: 502 }));
    const { refreshCredential } = await loadModules();

    await refreshCredential(dueConnection, NOW_MS);
    await refreshCredential(dueConnection, NOW_MS + 5_000);

    expect(tokenEndpoint).toHaveBeenCalledTimes(2);
  });
});
