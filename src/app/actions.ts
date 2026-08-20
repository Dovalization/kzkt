"use server";

import { signIn, signOut } from "@/shared/infra/auth";
import { DeveloperEmail } from "@/shared/infra/dev-sign-in";

/**
 * Auth mutations, as Server Actions rather than fetches to a Route Handler.
 *
 * These redirect rather than returning — Auth.js throws a redirect that Next
 * catches, so control never comes back to the caller on the success path. That
 * is why they return `void`, or in `signInAsDeveloper`'s case a value that only
 * ever describes a failure.
 */
export async function signInWithGitHub(redirectTo = "/"): Promise<void> {
  await signIn("github", { redirectTo });
}

/**
 * Sign in through the deployment's own identity provider.
 *
 * Reachable only when one is configured — with no issuer there is no provider
 * and the page renders no button, so this is unreachable rather than refusing.
 */
export async function signInWithSso(redirectTo = "/"): Promise<void> {
  await signIn("sso", { redirectTo });
}

export async function signOutOfAccount(): Promise<void> {
  await signOut({ redirectTo: "/" });
}

/** `null` is success, and unreachable — `signIn` redirects before returning. */
export type DevSignInState = { message: string } | null;

/**
 * Sign in as anybody, in local development only.
 *
 * This action exists whether or not the bypass is armed, and that is fine: the
 * PROVIDER is what `devSignInEnabled` gates, so with it disarmed `signIn("dev")`
 * finds no provider and fails. The guard is one place, not two that can
 * disagree — and a second check here would read as the real one to somebody
 * skimming.
 *
 * Shaped for `useActionState`, so a bad address is answered beside the field.
 * The `signIn` call is outside any `try` deliberately: it works by throwing a
 * redirect, and catching that to inspect it would mean telling Next's
 * control-flow throw apart from a real failure. Validating first leaves nothing
 * to catch.
 */
export async function signInAsDeveloper(
  redirectTo: string,
  _previous: DevSignInState,
  formData: FormData,
): Promise<DevSignInState> {
  const parsed = DeveloperEmail.safeParse(formData.get("email"));
  if (!parsed.success) return { message: "Enter a valid email address." };

  await signIn("dev", { email: parsed.data, redirectTo });
  return null;
}
