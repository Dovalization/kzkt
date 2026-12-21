import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GitProviderConnection, GitProviderConnections } from "@/git-provider/identity";
import type { JWT } from "next-auth/jwt";

/**
 * An OAuth client is registered at one host, and the app uses it there and nowhere else.
 *
 * The client of a Git provider is a pair of values that the provider issued for one host. The
 * code exchange and the refresh send the pair to a token endpoint, so the host of that endpoint
 * must be the host of the client. A connection to any other host has no client, and fails closed.
 * `env.ts` parses the environment at import, so each test sets it first and imports after.
 */

const NOW_MS = 1_700_000_000_000;
const OTHER_HOST = "git.example.test";
const CALLBACK = "http://localhost:3000/connect/github/callback";

const tokenAnswer = () =>
  Response.json({ access_token: "access", token_type: "bearer", refresh_token: "refresh" });

const stubTokenEndpoint = () => {
  const tokenEndpoint = vi.fn<typeof fetch>(() => Promise.resolve(tokenAnswer()));
  vi.stubGlobal("fetch", tokenEndpoint);
  return tokenEndpoint;
};

const requestedUrls = (tokenEndpoint: ReturnType<typeof stubTokenEndpoint>): string[] =>
  tokenEndpoint.mock.calls.map(([input]) => String(input));

const dueConnection = (host: string): GitProviderConnection => ({
  gitProvider: "gitlab",
  host,
  capability: "repositories",
  source: "connect",
  credential: { kind: "active", accessToken: "old", expiresAtMs: NOW_MS - 1, refreshToken: "r" },
});

const activeConnection = (host: string): GitProviderConnection => ({
  gitProvider: "gitlab",
  host,
  capability: "repositories",
  source: "connect",
  credential: { kind: "active", accessToken: "access" },
});

beforeEach(() => {
  vi.resetModules();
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

const exchange = async (gitProvider: "github" | "gitlab", host: string) => {
  const { exchangeCode } = await import("@/git-provider/storage/credential-exchange");
  return exchangeCode({ gitProvider, host }, "code", CALLBACK, NOW_MS);
};

const refresh = async (host: string) => {
  const { refreshCredential } = await import("@/git-provider/storage/credential-exchange");
  return refreshCredential(dueConnection(host), NOW_MS);
};

describe("the code exchange", () => {
  it("reaches the token endpoint of the host the client is registered for", async () => {
    const tokenEndpoint = stubTokenEndpoint();

    expect(await exchange("github", "github.com")).toMatchObject({ kind: "active" });
    expect(requestedUrls(tokenEndpoint)).toEqual(["https://github.com/login/oauth/access_token"]);
  });

  it.fails("reaches no token endpoint for any other host", async () => {
    const tokenEndpoint = stubTokenEndpoint();

    expect(await exchange("github", OTHER_HOST)).toBeUndefined();
    expect(await exchange("gitlab", OTHER_HOST)).toBeUndefined();
    expect(tokenEndpoint).not.toHaveBeenCalled();
  });

  it.fails(
    "follows the host a deployment names for its client, and leaves the default",
    async () => {
      vi.stubEnv("AUTH_GITLAB_HOST", "git.acme.test");
      const tokenEndpoint = stubTokenEndpoint();

      expect(await exchange("gitlab", "gitlab.com")).toBeUndefined();
      expect(await exchange("gitlab", "git.acme.test")).toMatchObject({ kind: "active" });
      expect(requestedUrls(tokenEndpoint)).toEqual(["https://git.acme.test/oauth/token"]);
    },
  );
});

describe("the refresh", () => {
  it("reaches the token endpoint of the host the client is registered for", async () => {
    const tokenEndpoint = stubTokenEndpoint();

    expect(await refresh("gitlab.com")).toMatchObject({ kind: "active", accessToken: "access" });
    expect(requestedUrls(tokenEndpoint)).toEqual(["https://gitlab.com/oauth/token"]);
  });

  it.fails(
    "reaches no token endpoint for any other host, and marks the credential unavailable",
    async () => {
      const tokenEndpoint = stubTokenEndpoint();

      expect(await refresh(OTHER_HOST)).toEqual({ kind: "unavailable" });
      expect(tokenEndpoint).not.toHaveBeenCalled();
    },
  );
});

/** A session token that holds one connection, read the way the git proxy and the port read it. */
const readConnectionsFrom = async (connection: GitProviderConnection) => {
  const { withConnection } = await import("@/git-provider/identity");
  const token: JWT = { sub: "ada", connections: withConnection({}, connection) };
  vi.doMock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));
  vi.doMock("next-auth/jwt", () => ({ getToken: () => Promise.resolve(token) }));
  return import("@/git-provider/storage/connections");
};

describe("a session that already holds a connection to another host", () => {
  it("still gives the proxy and the port a connection on the client's own host", async () => {
    const { findConnectionByHost } = await readConnectionsFrom(activeConnection("gitlab.com"));

    expect((await findConnectionByHost("gitlab.com"))?.credential.kind).toBe("active");
  });

  it.fails("gives the proxy and the port no credential for the other host", async () => {
    const { findConnectionByHost, readCurrentConnections } = await readConnectionsFrom(
      activeConnection(OTHER_HOST),
    );

    expect((await findConnectionByHost(OTHER_HOST))?.credential).toEqual({ kind: "unavailable" });
    const connections: GitProviderConnections = await readCurrentConnections();
    expect(Object.values(connections).map(({ credential }) => credential.kind)).toEqual([
      "unavailable",
    ]);
  });

  it.fails("shows the connection as unavailable on this deployment", async () => {
    const { withConnection, parseConnections } = await import("@/git-provider/identity");
    const { readingJwtCallback } = await import("@/shared/infra/session-jwt");
    const token: JWT = {
      sub: "ada",
      connections: withConnection({}, activeConnection(OTHER_HOST)),
    };

    const answer = await readingJwtCallback({ token, user: {}, account: null });

    const credentials = Object.values(parseConnections(answer?.["connections"])).map(
      ({ credential }) => credential,
    );
    expect(credentials).toEqual([{ kind: "unavailable" }]);
  });
});
