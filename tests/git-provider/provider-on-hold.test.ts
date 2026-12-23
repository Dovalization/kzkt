import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { headersOfAnEmptyRequest } from "../fixtures/next-headers";

import type { GitProviderConnection } from "@/git-provider/identity";
import type { JWT } from "next-auth/jwt";

/**
 * A session from before GitLab went on hold can hold its credential. No screen shows it, so the
 * session drops it, and the browser gets a cookie without it from the session endpoint.
 */

const connection = (gitProvider: "github" | "gitlab", host: string): GitProviderConnection => ({
  gitProvider,
  host,
  capability: "repositories",
  source: "connect",
  // Due for a refresh, so a refresh that asked GitLab first would show as a request.
  credential: {
    kind: "active",
    accessToken: `${gitProvider}-access`,
    expiresAtMs: gitProvider === "gitlab" ? 1 : Number.MAX_SAFE_INTEGER,
    refreshToken: `${gitProvider}-refresh`,
  },
});
const GITHUB = connection("github", "github.com");
const GITLAB = connection("gitlab", "gitlab.com");

const tokenEndpoint = vi.fn<typeof fetch>();

const sessionOf = async (...connections: GitProviderConnection[]): Promise<JWT> => {
  const { withConnection } = await import("@/git-provider/identity");
  return { sub: "ada", connections: connections.reduce(withConnection, {}) };
};

beforeEach(() => {
  vi.resetModules();
  tokenEndpoint.mockReset();
  vi.stubGlobal("fetch", tokenEndpoint);
  vi.stubEnv("AUTH_GITHUB_ID", "github-client");
  vi.stubEnv("AUTH_GITHUB_SECRET", "github-client-value");
  vi.stubEnv("AUTH_GITLAB_ID", "gitlab-client");
  vi.stubEnv("AUTH_GITLAB_SECRET", "gitlab-client-value");
});

afterEach(() => {
  vi.doUnmock("next/headers");
  vi.doUnmock("next-auth/jwt");
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe.each(["readingJwtCallback", "refreshingJwtCallback"] as const)(
  "a session with a provider on hold, through %s",
  (callbackName) => {
    const read = async (token: JWT): Promise<string> => {
      const callback = (await import("@/shared/infra/session-jwt"))[callbackName];
      return JSON.stringify(await callback({ token, user: {}, account: null }));
    };

    it("drops its connection, and keeps the other one", async () => {
      const token = await read(await sessionOf(GITHUB, GITLAB));

      expect(token).not.toContain("gitlab");
      expect(token).toContain("github-access");
      expect(tokenEndpoint).not.toHaveBeenCalled();
    });

    it("drops its credential where it is the only connection", async () => {
      expect(await read(await sessionOf(GITLAB))).not.toContain("gitlab");
      expect(tokenEndpoint).not.toHaveBeenCalled();
    });
  },
);

describe("a provider on hold, elsewhere in the session", () => {
  it("goes when the session changes for another reason", async () => {
    const { readingJwtCallback } = await import("@/shared/infra/session-jwt");
    const token = await readingJwtCallback({
      token: await sessionOf(GITLAB),
      user: {},
      account: null,
      trigger: "update",
      session: { connect: GITHUB },
    });

    expect(JSON.stringify(token)).not.toContain("gitlab");
    expect(JSON.stringify(token)).toContain("github-access");
  });

  it("gives the git proxy and the repository lists no connection", async () => {
    const token = await sessionOf(GITHUB, GITLAB);
    vi.doMock("next/headers", headersOfAnEmptyRequest);
    vi.doMock("next-auth/jwt", () => ({ getToken: () => Promise.resolve(token) }));
    const { findConnectionByHost, readCurrentConnections } =
      await import("@/git-provider/storage/connections");

    expect(Object.values(await readCurrentConnections()).map(({ host }) => host)).toEqual([
      "github.com",
    ]);
    expect(await findConnectionByHost("gitlab.com")).toBeUndefined();
  });
});
