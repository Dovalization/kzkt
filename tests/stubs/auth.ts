import type { Session, User } from "next-auth";

/**
 * A no-op stand-in for `@/shared/infra/auth`.
 *
 * The real module imports `next-auth`, which resolves `next/server` through an
 * export condition only Next's own bundler sets up — the same shape of
 * problem `tests/stubs/server-only.ts` solves for the `server-only` package,
 * one level up: here it's our own module that pulls in the package, not the
 * package itself, so the alias targets `@/shared/infra/auth` instead.
 *
 * Nothing in the test suite exercises a real session: component tests either
 * don't care (most of them) or take `isSignedIn` as a prop, the same way a
 * real page computes it server-side and passes it down. What Postgres
 * actually does or does not let one user see of another's is proved against
 * `design/storage/designs.ts` and `scenario/storage/attempts.ts` directly, in
 * `tests/db/*.db.test.ts`, with plain user ids — never through this module.
 */

export async function currentUser(): Promise<User | null> {
  return null;
}

export async function auth(): Promise<Session | null> {
  return null;
}

export async function signIn(): Promise<never> {
  throw new Error("signIn is not available in tests — see tests/stubs/auth.ts");
}

export async function signOut(): Promise<never> {
  throw new Error("signOut is not available in tests — see tests/stubs/auth.ts");
}

/**
 * Throws rather than no-ops, because a silent one would let a test claim a
 * connection was written when nothing was. What it writes is decided by
 * `applyConnectionUpdate`, which is pure and tested directly.
 */
export async function unstable_update(): Promise<never> {
  throw new Error("unstable_update is not available in tests — see tests/stubs/auth.ts");
}

/** Only `api/auth/[...nextauth]/route.ts` imports this, and no test reaches a route handler. */
export const handlers = {
  GET: async () => new Response(null, { status: 501 }),
  POST: async () => new Response(null, { status: 501 }),
};
