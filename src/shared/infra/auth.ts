import NextAuth from "next-auth";

import { PrismaAdapter } from "@auth/prisma-adapter";

import authConfig from "@/shared/infra/auth.config";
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
export const { auth, handlers, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter: PrismaAdapter(getPrisma()),
  session: { strategy: "jwt" },
  callbacks: {
    /**
     * The adapter writes the user row, but a JWT session never reads it back —
     * so without this the id never reaches `session.user.id`, and every
     * ownership check in Phase C would be comparing against undefined.
     */
    jwt({ token, user }) {
      // `user` is only present on the sign-in call, and its `id` is optional in
      // Auth.js's own types — an adapter is allowed not to supply one.
      if (user?.id) token.sub = user.id;
      return token;
    },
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
