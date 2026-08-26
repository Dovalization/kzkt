"use client";

import { useActionState } from "react";

import { signInAsDeveloper } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Sign in as anybody, without a second GitHub account.
 *
 * Only rendered when the bypass is armed, and it says so on its face rather
 * than in a comment: somebody meeting this form on a deployed site should know
 * at a glance that something is wrong, and the fastest way to make that true is
 * for the form to describe itself.
 *
 * The email IS the identity — signing in twice with one address arrives at the
 * same account, which is what makes two simultaneous sessions possible: one
 * browser as `alice@example.test`, another at `127.0.0.1` as
 * `bob@example.test`. Those are different cookie hosts and therefore two
 * sessions, which is why `next.config.ts` allows that origin at all. Phase 27
 * narrowed what that is for — one account must not reach another's design —
 * without changing that it takes two.
 */

interface DevSignInFormProps {
  redirectTo: string;
}

export function DevSignInForm({ redirectTo }: DevSignInFormProps) {
  const [state, submit, isPending] = useActionState(signInAsDeveloper.bind(null, redirectTo), null);

  return (
    <form action={submit} className="flex flex-col gap-2 border border-warning/40 p-4">
      <p className="text-sm font-medium text-warning">Local development only</p>
      <p className="text-sm leading-snug text-muted-foreground">
        Signs in as any address, with no password. Armed by <code>DEV_SIGN_IN</code>, and absent
        from a production build.
      </p>

      <Input
        type="email"
        name="email"
        autoComplete="off"
        required
        placeholder="alice@example.test"
        aria-label="Sign in as this email address"
        aria-invalid={state ? true : undefined}
        className="mt-1"
      />
      <Button
        type="submit"
        variant="outline"
        className="w-full"
        isPending={isPending}
        pendingLabel="Signing in…"
      >
        Continue
      </Button>
      {state && <p className="text-sm text-destructive">{state.message}</p>}
    </form>
  );
}
