import type { Session, User } from "next-auth";

/**
 * A no-op stand-in for `@/shared/infra/auth`, mirroring `tests/stubs/auth.ts`.
 *
 * `next-auth` resolves `next/server` through an export condition only Next's
 * own bundler sets up, so the real module cannot be imported here. Nothing in
 * Storybook wants a real session anyway: a component that shows who you are
 * takes `name`/`email`/`image` as props, exactly as the server component that
 * renders it in the app passes them.
 */
export async function currentUser(): Promise<User | null> {
  return null;
}

export async function auth(): Promise<Session | null> {
  return null;
}

export async function signIn(): Promise<never> {
  throw new Error("signIn is not available in Storybook — see .storybook/stubs/auth.ts");
}

export async function signOut(): Promise<never> {
  throw new Error("signOut is not available in Storybook — see .storybook/stubs/auth.ts");
}

export const handlers = {
  GET: async () => new Response(null, { status: 501 }),
  POST: async () => new Response(null, { status: 501 }),
};
