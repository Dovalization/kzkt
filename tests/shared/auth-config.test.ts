import { afterEach, describe, expect, it, vi } from "vitest";

import type { NextAuthConfig } from "next-auth";

/**
 * `auth.config.ts` decides at import, from an environment `env.ts` parses at
 * import, so each case stubs the environment and imports both afresh.
 */

const SECRET = "a-session-secret-of-at-least-thirty-two-chars";

interface AuthEnvironment {
  NODE_ENV: "development" | "test" | "production";
  DEV_SIGN_IN?: string;
  AUTH_SECRET?: string;
  AUTH_GITHUB_ID?: string;
  AUTH_GITHUB_SECRET?: string;
  WORKSPACE_KEY_SECRET?: string;
}

const loadAuthConfig = async (environment: AuthEnvironment): Promise<NextAuthConfig> => {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", environment.NODE_ENV);
  vi.stubEnv("DEV_SIGN_IN", environment.DEV_SIGN_IN);
  vi.stubEnv("AUTH_SECRET", environment.AUTH_SECRET);
  vi.stubEnv("AUTH_GITHUB_ID", environment.AUTH_GITHUB_ID);
  vi.stubEnv("AUTH_GITHUB_SECRET", environment.AUTH_GITHUB_SECRET);
  vi.stubEnv("WORKSPACE_KEY_SECRET", environment.WORKSPACE_KEY_SECRET);
  vi.stubEnv("SSO_ISSUER", undefined);

  const loaded = await import("@/shared/infra/auth.config");
  return loaded.default;
};

const providerIds = (config: NextAuthConfig): string[] =>
  config.providers.map((provider) =>
    typeof provider === "function" ? provider().id : provider.id,
  );

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("which auth configuration boots", () => {
  it("boots with the secret and the developer sign-in alone, and offers no GitHub provider", async () => {
    const config = await loadAuthConfig({
      NODE_ENV: "development",
      DEV_SIGN_IN: "1",
      AUTH_SECRET: SECRET,
    });

    expect(providerIds(config)).toEqual([]);
  });

  it("offers GitHub when the pair is set", async () => {
    const config = await loadAuthConfig({
      NODE_ENV: "development",
      DEV_SIGN_IN: "1",
      AUTH_SECRET: SECRET,
      AUTH_GITHUB_ID: "client-id",
      AUTH_GITHUB_SECRET: "client-secret",
    });

    expect(providerIds(config)).toEqual(["github"]);
  });

  it("refuses to boot in development without GitHub when the sign-in is not armed", async () => {
    await expect(loadAuthConfig({ NODE_ENV: "development", AUTH_SECRET: SECRET })).rejects.toThrow(
      /AUTH_GITHUB_ID and AUTH_GITHUB_SECRET/,
    );
  });

  it("refuses to boot in production without GitHub, whatever DEV_SIGN_IN says", async () => {
    await expect(
      loadAuthConfig({ NODE_ENV: "production", DEV_SIGN_IN: "1", AUTH_SECRET: SECRET }),
    ).rejects.toThrow(/AUTH_GITHUB_ID and AUTH_GITHUB_SECRET/);
  });

  it("refuses to boot without the secret, even with the sign-in armed", async () => {
    await expect(
      loadAuthConfig({
        NODE_ENV: "development",
        DEV_SIGN_IN: "1",
        AUTH_GITHUB_ID: "client-id",
        AUTH_GITHUB_SECRET: "client-secret",
      }),
    ).rejects.toThrow(/AUTH_SECRET/);
  });

  it("refuses to boot in production without the secret that derives the local designs' key", async () => {
    const production = {
      NODE_ENV: "production",
      AUTH_SECRET: SECRET,
      AUTH_GITHUB_ID: "client-id",
      AUTH_GITHUB_SECRET: "client-secret",
    } as const;

    await expect(loadAuthConfig(production)).rejects.toThrow(/WORKSPACE_KEY_SECRET/);
    const config = await loadAuthConfig({ ...production, WORKSPACE_KEY_SECRET: `${SECRET}-2` });
    expect(providerIds(config)).toEqual(["github"]);
  });
});
