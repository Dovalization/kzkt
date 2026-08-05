"use client";

import { useTransition } from "react";

import { signOutOfAccount } from "@/app/actions";
import { Button } from "@/components/ui/button";

/**
 * Sign out, as a button that calls the action rather than a form that posts it.
 *
 * A form around a single control with no fields was only ever buying
 * progressive enhancement, and there is none to buy here: the thing this button
 * sits beside is a Pixi canvas, so a session without JavaScript has nothing to
 * sign out of. `NewDesignButton` is the same shape for the same reason.
 *
 * `useTransition` for the pending flag, so it cannot fall out of step with the
 * work. The action redirects rather than returning, so the reset only ever
 * matters on a failure path.
 */
export function SignOutButton() {
  const [isPending, startTransition] = useTransition();

  const handleClick = () => {
    startTransition(async () => {
      await signOutOfAccount();
    });
  };

  return (
    <Button type="button" size="xs" variant="ghost" disabled={isPending} onClick={handleClick}>
      {isPending ? "Signing out…" : "Sign out"}
    </Button>
  );
}
