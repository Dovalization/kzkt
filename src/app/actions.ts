"use server";

import { signIn, signOut } from "@/shared/infra/auth";

/**
 * Auth mutations, as Server Actions rather than fetches to a Route Handler.
 *
 * Both of these redirect rather than returning — Auth.js throws a redirect that
 * Next catches, so control never comes back to the caller. That is why they
 * return `void` and why nothing downstream should await a result from them.
 */
export async function signInWithGitHub(redirectTo = "/"): Promise<void> {
  await signIn("github", { redirectTo });
}

export async function signOutOfAccount(): Promise<void> {
  await signOut({ redirectTo: "/" });
}
