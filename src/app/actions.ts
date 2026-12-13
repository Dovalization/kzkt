"use server";

import { auth, signIn, signOut, unstable_update } from "@/shared/infra/auth";
import { DeveloperEmail } from "@/shared/infra/dev-sign-in";
import { LocalPath } from "@/shared/utils/local-path";
import { fail, succeed } from "@/shared/utils/result";

import type { Result } from "@/shared/utils/result";

/** Where the client asked to land, if it is on this site, and otherwise the start page. */
const toLocalPath = (redirectTo: string): string => {
  const parsed = LocalPath.safeParse(redirectTo);
  return parsed.success ? parsed.data : "/";
};

/**
 * Auth mutations, as Server Actions rather than fetches to a Route Handler.
 *
 * These redirect rather than returning — Auth.js throws a redirect that Next
 * catches, so control never comes back to the caller on the success path. That
 * is why they return `void`, or in `signInAsDeveloper`'s case a value that only
 * ever describes a failure.
 */
export async function signInWithGitHub(redirectTo = "/"): Promise<void> {
  await signIn("github", { redirectTo: toLocalPath(redirectTo) });
}

/**
 * Sign in through the deployment's own identity provider.
 *
 * Reachable only when one is configured — with no issuer there is no provider
 * and the page renders no button, so this is unreachable rather than refusing.
 */
export async function signInWithSso(redirectTo = "/"): Promise<void> {
  await signIn("sso", { redirectTo: toLocalPath(redirectTo) });
}

/**
 * End the session, and leave the page where it is. The caller loads `/` itself, as a full load —
 * a redirect from here would be a client navigation, and the tab would keep what it read.
 */
export async function signOutOfAccount(): Promise<void> {
  await signOut({ redirect: false });
}

/**
 * Remove a provider connection, or say why it will not.
 *
 * **The refusal is here for the message and in `applyConnectionUpdate` for the
 * rule.** This one produces a sentence a person can act on; that one is what
 * makes it true, because a client is not a trust boundary and hiding a button
 * would leave the update reachable regardless.
 *
 * It reads the refusal off the session's redacted summary rather than the
 * credential set, which is the whole reason the summary carries `source`:
 * deciding this needs to know how a connection came to exist and nothing about
 * the token behind it.
 *
 * **No `revalidatePath`, and its absence is deliberate.** It was here and it did
 * not work: `unstable_update` writes a new session cookie onto this response,
 * while a revalidation re-renders inside this same request — where `auth()`
 * still reads the cookie the browser SENT. The row came back, unchanged, and
 * read as a click that missed. The caller refreshes after the response instead,
 * which is the first moment the new cookie exists.
 */
export async function disconnectGitProvider(connectionKey: string): Promise<Result<null>> {
  const session = await auth();
  if (!session?.user) return fail("You need to be signed in to do that.", 401);

  const connection = session.connections?.find(
    (candidate) => candidate.connectionKey === connectionKey,
  );
  if (!connection) return fail("That is not connected.", 404);

  if (connection.source === "sign-in") {
    return fail("You signed in with this Git provider. Disconnecting it means signing out.", 409);
  }

  await unstable_update({ disconnect: connectionKey });
  return succeed(null);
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
