"use client";

import { useTransition } from "react";

import { createDesign } from "@/app/designs/actions";
import { Button } from "@/components/ui/button";

/**
 * `useTransition` rather than a hand-rolled `isSaving` boolean — the pending
 * flag and the work cannot fall out of step, and an error path that forgets to
 * reset it cannot exist.
 */
export function NewDesignButton() {
  const [isPending, startTransition] = useTransition();

  const handleClick = () => {
    startTransition(async () => {
      await createDesign();
    });
  };

  return (
    <Button size="sm" disabled={isPending} onClick={handleClick}>
      {isPending ? "Creating…" : "New design"}
    </Button>
  );
}
