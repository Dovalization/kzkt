import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { headersOfAnEmptyRequest } from "../fixtures/next-headers";

import type { GitProviderConnection } from "@/git-provider/identity";
import type { JWT } from "next-auth/jwt";

/**
 * What a sign-in keeps of the session before it. Auth.js gives the callback an empty token, so the
 * session before is only in the cookie of the request.
 */

const connection = (
  host: string,
  source: GitProviderConnection["source"],
  accessToken: string,
): GitProviderConnection => ({
  gitProvider: "github",
  host,
  capability: "repositories",
  source,
  credential: { kind: "active", accessToken },
});

const signIn = async ({
  before,
  authProviderId,
  accountId,
}: {
  before: JWT | null;
  authProviderId: string;
  accountId: string;
}) => {
  vi.doMock("next/headers", headersOfAnEmptyRequest);
  vi.doMock("next-auth/jwt", () => ({ getToken: () => Promise.resolve(before) }));
  const { parseConnections } = await import("@/git-provider/identity");
  const { readingJwtCallback } = await import("@/shared/infra/session-jwt");
  const token = await readingJwtCallback({
    token: { sub: accountId },
    user: { id: accountId, email: "ada@example.test" },
    account: {
      provider: authProviderId,
      providerAccountId: accountId,
      type: "oauth",
      ...(authProviderId === "github" && { access_token: "new-sign-in" }),
    },
    profile: { login: "ada" },
    trigger: "signIn",
  });
  return Object.values(parseConnections(token?.["connections"])).map(
    ({ host, source, credential }) => ({
      host,
      source,
      accessToken: credential.kind === "active" ? credential.accessToken : undefined,
    }),
  );
};

const sessionOf = async (
  accountId: string,
  authProviderId: string | undefined,
  ...connections: GitProviderConnection[]
): Promise<JWT> => {
  const { withConnection } = await import("@/git-provider/identity");
  return {
    sub: accountId,
    ...(authProviderId !== undefined && { authProviderId }),
    connections: connections.reduce(withConnection, {}),
  };
};

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("AUTH_GITHUB_ID", "client");
  vi.stubEnv("AUTH_GITHUB_SECRET", "client-value");
});

afterEach(() => {
  vi.doUnmock("next/headers");
  vi.doUnmock("next-auth/jwt");
  vi.unstubAllEnvs();
});

const ADDED = connection("ghe.acme.test", "connect", "added");
const FROM_SIGN_IN = connection("github.com", "sign-in", "old-sign-in");

describe("signing in again", () => {
  it("replaces the connection of the sign-in, and keeps the one that the person added", async () => {
    const before = await sessionOf("1", "github", FROM_SIGN_IN, ADDED);

    const connections = await signIn({ before, authProviderId: "github", accountId: "1" });

    expect(connections).toHaveLength(2);
    expect(connections).toContainEqual({
      host: "github.com",
      source: "sign-in",
      accessToken: "new-sign-in",
    });
    // This deployment has no client at that host, so the kept connection is there and not usable.
    expect(connections).toContainEqual({
      host: "ghe.acme.test",
      source: "connect",
      accessToken: undefined,
    });
  });

  it("keeps the connections of a company sign-in, which brings none of its own", async () => {
    const before = await sessionOf("1", "sso", connection("github.com", "connect", "added"));

    expect(await signIn({ before, authProviderId: "sso", accountId: "1" })).toEqual([
      { host: "github.com", source: "connect", accessToken: "added" },
    ]);
  });

  it.each<[string, string, string | undefined]>([
    ["another account", "2", "github"],
    ["the same id from another way of signing in", "1", "sso"],
    ["a session that does not say how it began", "1", undefined],
  ])("keeps nothing of %s", async (_case, accountId, authProviderId) => {
    const before = await sessionOf(accountId, authProviderId, ADDED);

    expect(await signIn({ before, authProviderId: "github", accountId: "1" })).toEqual([
      { host: "github.com", source: "sign-in", accessToken: "new-sign-in" },
    ]);
  });

  it("does not bring back a connection to a provider on hold", async () => {
    const onHold: GitProviderConnection = { ...ADDED, gitProvider: "gitlab", host: "gitlab.com" };
    const before = await sessionOf("1", "github", ADDED, onHold);

    const connections = await signIn({ before, authProviderId: "github", accountId: "1" });

    expect(connections.map(({ host }) => host).sort()).toEqual(["ghe.acme.test", "github.com"]);
  });

  it("works with no session before it", async () => {
    expect(await signIn({ before: null, authProviderId: "github", accountId: "1" })).toHaveLength(
      1,
    );
  });
});
