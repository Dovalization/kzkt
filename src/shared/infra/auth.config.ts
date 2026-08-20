import GitHub from "next-auth/providers/github";

import { env } from "@/shared/infra/env";
import { CONNECT_SCOPES } from "@/shared/infra/git-provider-config";
import { ssoConfigFrom } from "@/shared/infra/sso";

import type { NextAuthConfig } from "next-auth";

/**
 * The edge-safe half of the auth config.
 *
 * This file must never import the Prisma adapter, or anything that reaches it.
 * `proxy.ts` runs on the edge runtime and Prisma does not, and the failure mode
 * is nasty: everything builds and runs locally, then the deploy fails — or
 * worse, only the proxy fails, so the app half-works.
 *
 * The adapter lives in `auth.ts`, which is Node-only, and this config is spread
 * into it. Nothing here touches a database — the check below reads
 * `DATABASE_URL` as a string, it never connects to one.
 *
 * **This is where "an account is required" (invariant 12, reversed
 * 2026-08-07, `docs/MILESTONE-9.md`) is actually enforced.** `env.ts` keeps
 * these four fields optional in its own parsed type because that module is
 * also imported from Client Components, where they always read as `undefined`
 * regardless of what is configured — this file is never bundled to the
 * client, and both `proxy.ts` and `auth.ts` import it, so the throw below
 * fires on every request and every server action rather than being deferred
 * to whichever one runs first.
 */
const { AUTH_SECRET, AUTH_GITHUB_ID, AUTH_GITHUB_SECRET, DATABASE_URL } = env;

if (!AUTH_SECRET || !AUTH_GITHUB_ID || !AUTH_GITHUB_SECRET || !DATABASE_URL) {
  throw new Error(
    "Auth is required: set AUTH_SECRET, AUTH_GITHUB_ID, AUTH_GITHUB_SECRET, and DATABASE_URL. See .env.example.",
  );
}

/**
 * GitHub only. The email provider is added in `auth.ts` instead, because it
 * needs an adapter and this config deliberately has none — see the comment on
 * it there.
 */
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
  const sso = ssoConfigFrom(env);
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
  providers: [
    /**
     * A GitHub **App**'s client credentials, not an OAuth App's — same OAuth
     * endpoints, different consent model. An OAuth App that writes to a private
     * repository needs the `repo` scope, which grants access to every
     * repository the user can reach; an App is installed per repository and the
     * user chooses which. `docs/MILESTONE-29.md` has the argument.
     *
     * The scopes asked for here are about IDENTITY. What the App may do to a
     * repository is declared on the App itself and granted at installation,
     * which is the whole reason this list is as short as it is.
     */
    GitHub({
      authorization: { params: { scope: CONNECT_SCOPES.github } },
      /**
       * The migration path for accounts that arrived by magic link, and it had
       * to ship in the same change that retired it (`docs/MILESTONE-25.md`).
       *
       * Auth.js links by `provider` + `providerAccountId`, never by email, so
       * without this a magic-link user signing in with GitHub gets
       * `OAuthAccountNotLinked` and a second, empty account — while their
       * designs stay on the first one. And once the link is gone they cannot
       * sign in to be rescued later, so enabling it afterwards rescues nobody.
       *
       * **Its name is about a situation this is not.** What the flag guards is
       * the pre-registration attack: somebody registers your address at a
       * provider that never verifies it, you later sign in elsewhere, and the
       * accounts merge. Both sides here are verified — our magic link was
       * verified by the click that IS the mechanism, and GitHub returns a
       * verified primary address with `user:email`. Linking two verified claims
       * to one address is not the dangerous case.
       *
       * What it does not rescue: a user whose GitHub PRIMARY address differs
       * from the one they signed up with. Auth.js compares the primary only.
       */
      allowDangerousEmailAccountLinking: true,
    }),
    ...ssoProviders,
  ],
  pages: { signIn: "/sign-in" },
} satisfies NextAuthConfig;
