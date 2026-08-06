import NextAuth from "next-auth";

import { PrismaAdapter } from "@auth/prisma-adapter";

import authConfig from "@/shared/infra/auth.config";
import { getEnv } from "@/shared/infra/env";
import { getPrisma } from "@/shared/infra/prisma";

import type { User } from "next-auth";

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
const { AUTH_SECRET, DATABASE_URL } = getEnv();

export const { auth, handlers, signIn, signOut } = NextAuth({
  ...authConfig,
  // No adapter when there is no database — `getPrisma()` would throw, and this
  // is a supported configuration rather than a misconfiguration.
  ...(DATABASE_URL ? { adapter: PrismaAdapter(getPrisma()) } : {}),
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
 * Three cases rather than two, because two callers need to tell the first two
 * apart. `account-panel` renders nothing when auth is unconfigured and a
 * sign-in form when it is configured and nobody is signed in — collapsing both
 * to "no user" would put a dead sign-in button on a fresh clone, promising an
 * account that cannot exist. `designs/page` redirects them to different places
 * for the same reason.
 */
export type SessionStatus =
  | { status: "unconfigured" }
  | { status: "unauthenticated" }
  | { status: "authenticated"; user: User };

/**
 * The only place in the app that calls `auth()` for a live session.
 *
 * The guard is the whole point, and `AUTH_SECRET` is the variable it is about:
 * Auth.js throws `MissingSecret` rather than returning an empty session when
 * that is unset, so an unguarded `auth()` turns a supported configuration —
 * invariant 12's fresh clone with no account — into a stack trace on a path
 * that is supposed to work. That check was repeated at four call sites, none of
 * them structurally obliged to have it; here a fifth caller cannot skip it,
 * because there is nothing to skip.
 */
export async function sessionStatus(): Promise<SessionStatus> {
  if (!AUTH_SECRET) return { status: "unconfigured" };

  const session = await auth();
  return session?.user
    ? { status: "authenticated", user: session.user }
    : { status: "unauthenticated" };
}

/** For the callers that treat "not configured" and "signed out" the same way. */
export async function currentUser(): Promise<User | null> {
  const session = await sessionStatus();
  return session.status === "authenticated" ? session.user : null;
}
