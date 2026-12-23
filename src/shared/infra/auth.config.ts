import GitHub from "next-auth/providers/github";

import { CONNECT_SCOPES, findClientHost, toGitProviderClient } from "@/git-provider/config";
import { DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";
import { devSignInEnabled } from "@/shared/infra/dev-sign-in";
import { env } from "@/shared/infra/env";
import { SESSION_MAX_AGE_S } from "@/shared/infra/sign-out-mark";
import { toSsoConfig } from "@/shared/infra/sso";

import type { NextAuthConfig } from "next-auth";

/**
 * The edge-safe half of the auth config, and the one `proxy.ts` builds from.
 *
 * **This is where "an account is required" is actually enforced.** `env.ts`
 * keeps these fields optional in its own parsed type because that module is
 * also imported from Client Components, where they always read as `undefined`
 * regardless of what is configured — this file is never bundled to the
 * client, and both `proxy.ts` and `auth.ts` import it, so the throws below
 * fire on every request and every server action rather than being deferred
 * to whichever one runs first.
 */
if (!env.AUTH_SECRET) {
  throw new Error("Auth is required: set AUTH_SECRET. See .env.example.");
}

const githubHost = findClientHost(env, "github");
const githubClient = toGitProviderClient(env, "github", githubHost);

if (!githubClient && !devSignInEnabled(env)) {
  throw new Error(
    "Auth is required: set AUTH_GITHUB_ID and AUTH_GITHUB_SECRET, or DEV_SIGN_IN=1 in local development. See .env.example.",
  );
}

if (!env.WORKSPACE_KEY_SECRET && !devSignInEnabled(env)) {
  throw new Error(
    "Set WORKSPACE_KEY_SECRET: it derives the key of each account's local designs. See .env.example.",
  );
}

const githubProviders = githubClient
  ? [
      GitHub({
        clientId: githubClient.clientId,
        clientSecret: githubClient.clientSecret,
        authorization: { params: { scope: CONNECT_SCOPES.github } },
        // A GitHub Enterprise Server signs in at its own host, where its client is registered.
        ...(githubHost === DEFAULT_GIT_PROVIDER_HOST.github
          ? {}
          : { enterprise: { baseUrl: `https://${githubHost}` } }),
      }),
    ]
  : [];

const ssoProviders = (() => {
  const sso = toSsoConfig(env);
  if (!sso) return [];

  return [
    {
      id: "sso",
      name: sso.name,
      type: "oidc" as const,
      issuer: sso.issuer,
      clientId: sso.clientId,
      clientSecret: sso.clientSecret,
    },
  ];
})();

export default {
  providers: [...githubProviders, ...ssoProviders],
  pages: { signIn: "/sign-in" },
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_S },
} satisfies NextAuthConfig;
