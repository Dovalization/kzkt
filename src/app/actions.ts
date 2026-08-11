"use server";

import { z } from "zod";

import { signIn, signOut } from "@/shared/infra/auth";

/**
 * Auth mutations, as Server Actions rather than fetches to a Route Handler.
 *
 * These redirect rather than returning — Auth.js throws a redirect that Next
 * catches, so control never comes back to the caller on the success path. That
 * is why they return `void`, or in `signInWithEmail`'s case a value that only
 * ever describes a failure.
 */
export async function signInWithGitHub(redirectTo = "/"): Promise<void> {
  await signIn("github", { redirectTo });
}

export async function signOutOfAccount(): Promise<void> {
  await signOut({ redirectTo: "/" });
}

/** `null` is success, and unreachable — `signIn` redirects before returning. */
export type EmailSignInState = { message: string } | null;

const EmailAddress = z.string().trim().email();

/**
 * Send a sign-in link to an email address.
 *
 * Shaped for `useActionState`, so an unusable address is answered next to the
 * field rather than by a redirect carrying an error code. The `signIn` call is
 * deliberately outside any `try` — it works by throwing a redirect, and
 * catching that to inspect it would mean distinguishing Next's control-flow
 * throw from a real failure. Validating first means there is nothing left to
 * catch.
 *
 * The address is not checked against the user table, and that is the point: an
 * unknown one creates an account, and a known one signs into it. Answering
 * differently would turn this form into an oracle for which emails have
 * accounts here.
 */
export async function signInWithEmail(
  redirectTo: string,
  _previous: EmailSignInState,
  formData: FormData,
): Promise<EmailSignInState> {
  const parsed = EmailAddress.safeParse(formData.get("email"));
  if (!parsed.success) return { message: "Enter a valid email address." };

  await signIn("resend", { email: parsed.data, redirectTo });
  return null;
}
