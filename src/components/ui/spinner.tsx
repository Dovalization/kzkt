import { LoaderCircle } from "lucide-react";

import { cn } from "@/shared/utils/cn";

import type { ComponentProps } from "react";

/**
 * The one spinning thing, so a pending button and a loading toast are the same
 * mark rather than two hand-spun `LoaderCircle`s.
 *
 * `role="status"` and a label by default, because the common case is a spinner
 * that IS the only announcement. Pass `aria-hidden` where words already say it
 * — `Button`'s pending face does, since its label reads "Saving…".
 */
function Spinner({ className, ...props }: ComponentProps<typeof LoaderCircle>) {
  return (
    <LoaderCircle
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("animate-spin", className)}
      {...props}
    />
  );
}

export { Spinner };
