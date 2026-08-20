import NextAuth from "next-auth";
import Resend from "next-auth/providers/resend";

import { PrismaAdapter } from "@auth/prisma-adapter";

import authConfig from "@/shared/infra/auth.config";
import { sendMagicLinkEmail } from "@/shared/infra/email";
import { env } from "@/shared/infra/env";
import { credentialFrom, ForgeCredential, SignedInAccount } from "@/shared/infra/forge-identity";
import { refreshCredential } from "@/shared/infra/forge-session";
import { getPrisma } from "@/shared/infra/prisma";

import type { User } from "next-auth";

/**
 * The Node-runtime half. Everything edge-incompatible belongs here and only
 * here — see `auth.config.ts` for why the split exists, and for where "an
 * account is required" is actually enforced: importing `authConfig` below
 * throws before this module's own top-level code runs if anything is missing,
 * so there is nothing to guard against here.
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
 * Sign in with a link sent to an email address, alongside GitHub.
 *
 * **Declared here and not in `auth.config.ts`, and that is load-bearing.** An
 * email provider needs an adapter to store its `VerificationToken`, and
 * Auth.js throws `MissingAdapter` when it finds one without. `proxy.ts` builds
 * its own Auth.js instance from the edge-safe config, which by design has no
 * adapter — putting this provider there would take the middleware down on
 * every request. GitHub stays in that config because it needs no such thing.
 *
 * The route handler serving `/api/auth/*` comes from *this* module, so the
 * full provider list is the one that actually answers a sign-in.
 *
 * `apiKey` is a placeholder because the provider requires one at construction
 * and `sendVerificationRequest` never consults it — `email.ts` reads the real
 * key at send time and logs the link to the console when there isn't one. Any
 * value here would do; a named constant says so out loud.
 */
const RESEND_KEY_UNUSED = "unused-see-email-ts";

export const { auth, handlers, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter: PrismaAdapter(getPrisma()),
  providers: [
    ...authConfig.providers,
    Resend({
      apiKey: RESEND_KEY_UNUSED,
      from: env.RESEND_EMAIL_FROM ?? "onboarding@resend.dev",
      sendVerificationRequest: ({ identifier, url }) => sendMagicLinkEmail({ to: identifier, url }),
    }),
  ],
  session: { strategy: "jwt" },
  callbacks: {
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
