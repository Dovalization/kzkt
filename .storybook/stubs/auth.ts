import { waitWhileHeld } from "@/stories/stub-control";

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
/*
 * The knob is on all three, because "the session layer never answers" is what
 * a story is asking for and different actions reach a different one of these:
 * a mutation awaits `currentUser`, the magic-link form calls `signIn`, the
 * account menu calls `signOut`. Never resolving leaves the action in flight, so
 * the component's own `useTransition` or `useActionState` sits in `pending`
 * rather than flashing through it. See `stories/stub-control.ts`.
 */
export async function currentUser(): Promise<User | null> {
  await waitWhileHeld();
  return null;
}

/**
 * Held too, since Phase 29.5: `disconnectGitProvider` reads the session before
 * it decides anything, so an unheld `auth()` would return null and the action
 * would refuse instantly — a pending story that never sees `pending`.
 */
export async function auth(): Promise<Session | null> {
  await waitWhileHeld();
  return null;
}

export async function signIn(): Promise<never> {
  await waitWhileHeld();
  throw new Error("signIn is not available in Storybook — see .storybook/stubs/auth.ts");
}

export async function signOut(): Promise<never> {
  await waitWhileHeld();
  throw new Error("signOut is not available in Storybook — see .storybook/stubs/auth.ts");
}

/**
 * Held by the same knob, because disconnecting a Git provider reaches this one
 * rather than `currentUser` — the action reads the session, refuses or writes,
 * and the write is what a pending story wants to sit inside.
 */
export async function unstable_update(): Promise<never> {
  await waitWhileHeld();
  throw new Error("unstable_update is not available in Storybook — see .storybook/stubs/auth.ts");
}

export const handlers = {
  GET: async () => new Response(null, { status: 501 }),
  POST: async () => new Response(null, { status: 501 }),
};
