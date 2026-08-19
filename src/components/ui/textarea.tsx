import { cn } from "@/shared/utils/cn";

import type { ComponentProps } from "react";

/**
 * `Input`'s recipe on a multi-line field.
 *
 * A plain element rather than a Base UI primitive, which has no textarea: the
 * two hand-rolled copies this replaces each carried the border and focus ring
 * as a copied class string and neither carried `disabled:` or `aria-invalid:`,
 * so a text param and a manifest paste were the only fields in the app that
 * could not go invalid or read as read-only. They also disagreed on size --
 * one 16px, one 14px, beside `Input`s at 14px in the same label stack.
 */
function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
