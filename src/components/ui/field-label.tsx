import { cn } from "@/shared/utils/cn";

import type { ComponentProps } from "react";

/** The name over a field or a box in a window or a form: 14 px, semibold, in the text colour. */
export function FieldLabel({ className, ...props }: ComponentProps<"label">) {
  return (
    <label
      data-slot="field-label"
      className={cn("text-sm font-semibold text-foreground", className)}
      {...props}
    />
  );
}
