import NextAuth from "next-auth";

import { PrismaAdapter } from "@auth/prisma-adapter";

import authConfig from "@/auth.config";
import { isAuthConfigured } from "@/lib/env";
import { getPrisma } from "@/lib/prisma";

/**
 * The Node-runtime half. Everything edge-incompatible belongs here and only
 * here — see `auth.config.ts` for why the split exists.
 *
 * `session: { strategy: "jwt" }` is not a detail. With the default database
 * strategy every request that reads the session costs a query, which for a tool
 * whose whole point is working offline is the wrong trade. The adapter still
 * persists users and linked accounts; it just stops owning session lookup.
 *
 * The consequence to remember downstream: `session.user.id` comes from the JWT,
 * so it is only as fresh as the token. That is fine for an owner check and
 * wrong for anything that needs live user state.
 */
export const { auth, handlers, signIn, signOut } = NextAuth({
  ...authConfig,
  // No adapter when there is no database — `getPrisma()` would throw, and this
  // is a supported configuration rather than a misconfiguration.
  ...(isAuthConfigured ? { adapter: PrismaAdapter(getPrisma()) } : {}),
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
