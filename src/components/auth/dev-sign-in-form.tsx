"use client";

import { useActionState } from "react";

import { signInAsDeveloper } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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
