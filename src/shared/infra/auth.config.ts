import GitHub from "next-auth/providers/github";

import { CONNECT_SCOPES, toGitProviderClient } from "@/git-provider/config";
import { devSignInEnabled } from "@/shared/infra/dev-sign-in";
import { env } from "@/shared/infra/env";
import { toSsoConfig } from "@/shared/infra/sso";

import type { NextAuthConfig } from "next-auth";

/**
 * The edge-safe half of the auth config.
 *
 * **The rule that shaped this file has outlived the thing it was about.** It
 * existed because `proxy.ts` runs on the edge runtime and Prisma does not, so a
 * config reaching the adapter built and ran locally and then failed on deploy —
 * or worse, only the proxy failed and the app half-worked. Phase 36 removed
 * Prisma, so nothing here can reach it any more. What keeps `auth.ts` separate
 * is written there; this file is still the one `proxy.ts` builds from, and
 * still the one that must stay edge-safe.
 *
 * **This is where "an account is required" (invariant 12, reversed
 * 2026-08-07, Phase 9) is actually enforced.** `env.ts` keeps
 * these fields optional in its own parsed type because that module is
 * also imported from Client Components, where they always read as `undefined`
 * regardless of what is configured — this file is never bundled to the
 * client, and both `proxy.ts` and `auth.ts` import it, so the throws below
 * fire on every request and every server action rather than being deferred
 * to whichever one runs first.
 *
 * The GitHub pair is optional where the developer sign-in is armed, so a
 * clone runs with `AUTH_SECRET` and `DEV_SIGN_IN=1` alone. That sign-in only
 * exists in development, so production still requires the pair.
 */
if (!env.AUTH_SECRET) {
  throw new Error("Auth is required: set AUTH_SECRET. See .env.example.");
}

const githubClient = toGitProviderClient(env, "github");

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

/**
 * A GitHub **App**'s client credentials, not an OAuth App's — same OAuth
 * endpoints, different consent model. An OAuth App that writes to a private
 * repository needs the `repo` scope, which grants access to every
 * repository the user can reach; an App is installed per repository and the
 * user chooses which. Phase 29 has the argument.
 *
 * The scopes asked for here are about IDENTITY. What the App may do to a
 * repository is declared on the App itself and granted at installation,
 * which is the whole reason this list is as short as it is.
 */
const githubProviders = githubClient
  ? [
      GitHub({
        clientId: githubClient.clientId,
        clientSecret: githubClient.clientSecret,
        authorization: { params: { scope: CONNECT_SCOPES.github } },
      }),
    ]
  : [];

/**
 * Present only when a deployment configures it, which is the whole of how this
 * stays out of an individual's way: no issuer, no provider, no button.
 *
 * Here rather than in `auth.ts` — unlike the magic link that used to live
 * there, an OIDC provider needs no adapter, so `proxy.ts`'s edge instance can
 * carry it like it carries GitHub.
 *
 * No `allowDangerousEmailAccountLinking`, deliberately, and the asymmetry with
 * GitHub is the point: that flag is defensible there because GitHub returns a
 * VERIFIED primary address. A generic OIDC provider's `email` claim is only as
 * trustworthy as whoever configured the IdP, and this code cannot know. Signing
 * in both ways therefore makes two accounts, which is the safe failure — and
 * the deployment this is for has one identity provider and never meets it.
 */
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
} satisfies NextAuthConfig;
