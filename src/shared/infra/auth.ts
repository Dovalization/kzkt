import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";

import { PrismaAdapter } from "@auth/prisma-adapter";

import authConfig from "@/shared/infra/auth.config";
import { DeveloperEmail, developerNameFrom, devSignInEnabled } from "@/shared/infra/dev-sign-in";
import { env } from "@/shared/infra/env";
import { credentialFrom, ForgeCredential, SignedInAccount } from "@/shared/infra/forge-identity";
import { refreshCredential } from "@/shared/infra/forge-session";
import { getPrisma } from "@/shared/infra/prisma";
import { isEntitled } from "@/shared/infra/sso";

import type { User } from "next-auth";

/**
 * The Node-runtime half. Everything edge-incompatible belongs here and only
 * here — see `auth.config.ts` for why the split exists, and for where "an
 * account is required" is actually enforced: importing `authConfig` below
 * throws before this module's own top-level code runs if anything is missing,
 * so there is nothing to guard against here.
 *
 * The provider list is `auth.config.ts`'s, unchanged. It used to be that list
 * PLUS a magic link declared here rather than there — an email provider needs
 * an adapter for its `VerificationToken`, Auth.js throws `MissingAdapter`
 * without one, and the edge config `proxy.ts` builds from has none by design.
 * Phase 25 retired the link, so the split no longer carries that weight; it
 * carries the adapter and the Node-only imports above, which is enough.
 *
 * `session: { strategy: "jwt" }` is not a detail. With the default database
 * strategy every request that reads the session costs a query. The adapter
 * still persists users and linked accounts; it just stops owning session
 * lookup.
 *
 * The consequence to remember downstream: `session.user.id` comes from the JWT,
 * so it is only as fresh as the token. That is fine for an owner check and
 * wrong for anything that needs live user state.
 */
/**
 * Signing in as anybody, in local development only.
 *
 * Declared here rather than in `auth.config.ts` for the reason the magic link
 * was: it reaches Prisma, and the edge config `proxy.ts` builds from cannot.
 * The magic link's structural slot, taken by the thing that replaced its one
 * genuinely useful side effect — two sessions without two GitHub accounts.
 *
 * **The guard is `devSignInEnabled`, and it is the whole of it.** When that is
 * false the provider is not in the list at all, so there is nothing to reach
 * rather than something that refuses. `tests/dev-sign-in.test.ts` exhausts it;
 * what no test here can reach is this one line of wiring, which is why the
 * decision lives in a module that is not stubbed.
 *
 * `authorize` upserts because the adapter does not run for this provider — a
 * credentials sign-in never creates a `User` row on its own, and without one
 * `token.sub` would name nothing and every ownership check would compare
 * against a stranger.
 */
const developerProviders = devSignInEnabled(env)
  ? [
      Credentials({
        id: "dev",
        name: "Local development",
        credentials: { email: { label: "Email", type: "email" } },
        authorize: async (raw) => {
          const parsed = DeveloperEmail.safeParse(raw?.["email"]);
          if (!parsed.success) return null;

          const email = parsed.data;
          return getPrisma().user.upsert({
            where: { email },
            update: {},
            create: { email, name: developerNameFrom(email) },
          });
        },
      }),
    ]
  : [];

export const { auth, handlers, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [...authConfig.providers, ...developerProviders],
  adapter: PrismaAdapter(getPrisma()),
  session: { strategy: "jwt" },
  callbacks: {
    /**
     * The only gate this app applies, and it applies it to one provider.
     *
     * Entitlement is the identity layer's — an IdP will not issue tokens for a
     * user the application is not assigned to, so the common case is already
     * decided before anything reaches here. `SSO_REQUIRED_GROUP` covers the one
     * that is not: an IdP application fronting more than one audience.
     *
     * The rule is `isEntitled`, in `sso.ts`, because this module is stubbed
     * wholesale in tests — a gate whose decision cannot be tested is a gate
     * nobody has checked.
     */
    signIn({ account, profile }) {
      if (account?.provider !== "sso") return true;
      return isEntitled(profile, env.SSO_REQUIRED_GROUP);
    },
    /**
     * The adapter writes the user row, but a JWT session never reads it back —
     * so without this the id never reaches `session.user.id`, and every
     * ownership check in Phase C would be comparing against undefined.
     */
    /**
     * The one place a forge credential enters and stays fresh.
     *
     * `account` is present only on the sign-in call, which is the only moment
     * the provider hands over a token at all. Every request after that arrives
     * with the credential already on the token, and the job is to notice when
     * it has gone stale.
     *
     * **The rules are in `forge-identity.ts`, not here.** This module is
     * stubbed wholesale in tests — `tests/stubs/auth.ts` — so anything with a
     * decision in it would be untestable by construction.
     */
    async jwt({ token, user, account }) {
      // `user` is only present on the sign-in call, and its `id` is optional in
      // Auth.js's own types — an adapter is allowed not to supply one.
      if (user?.id) token.sub = user.id;

      if (account) {
        const parsed = SignedInAccount.safeParse(account);
        const credential = parsed.success ? credentialFrom(parsed.data) : undefined;
        // Absent for the magic link, which issues no token and gives its user
        // no forge identity at all. Left absent rather than marked expired:
        // there was never a credential to expire.
        if (credential) token["forge"] = credential;
        return token;
      }

      const existing = ForgeCredential.safeParse(token["forge"]);
      if (!existing.success) return token;

      token["forge"] = await refreshCredential(existing.data, Date.now());
      return token;
    },
    /**
     * `session` is Auth.js's CLIENT-facing shape, so the forge credential is
     * deliberately not on it. Nothing sends a session to the browser today —
     * there is no `SessionProvider` anywhere — but "nothing does today" is
     * exactly how a token ends up in a client bundle later, when somebody adds
     * one for an unrelated reason. Server code reads the JWT instead.
     */
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      return session;
    },
  },
});

/**
 * A session, or null when nobody is signed in.
 *
 * Used to be layered behind a three-case `SessionStatus` — `unconfigured` was
 * a real, supported state under invariant 12, and two callers needed to tell
 * it apart from `unauthenticated`. It's gone along with that invariant:
 * `auth.config.ts` throws at import if auth isn't configured, so by the time
 * this function can run, it always is. Two states collapse to one function.
 */
export async function currentUser(): Promise<User | null> {
  const session = await auth();
  return session?.user ?? null;
}
