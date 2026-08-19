"use client";

import { useActionState } from "react";

import { type EmailSignInState, signInWithEmail } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface EmailSignInFormProps {
  /** Where to land once the link is followed — `SignInPage`'s `callbackUrl`. */
  redirectTo: string;
}

/**
 * Sign in with a link, for anyone without a GitHub account — or with one they
 * would rather not use here.
 *
 * A client component only because `useActionState` is what puts the failure
 * message beside the field instead of in a redirect's query string. The action
 * itself is a Server Action, and the success path never returns to this
 * component at all.
 */
export function EmailSignInForm({ redirectTo }: EmailSignInFormProps) {
  const [state, formAction, isPending] = useActionState<EmailSignInState, FormData>(
    signInWithEmail.bind(null, redirectTo),
    null,
  );

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <Input
        type="email"
        name="email"
        autoComplete="email"
        required
        placeholder="you@example.com"
        aria-label="Email address"
        aria-invalid={state ? true : undefined}
      />
      <Button
        type="submit"
        variant="outline"
        className="w-full"
        isPending={isPending}
        pendingLabel="Sending…"
      >
        Email me a link
      </Button>
      {state && <p className="text-sm text-destructive">{state.message}</p>}
    </form>
  );
}
