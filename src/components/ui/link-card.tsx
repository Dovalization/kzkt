import Link from "next/link";

import { cn } from "@/shared/utils/cn";

import type { ComponentProps } from "react";

/**
 * A card that is one link: a frame that lights up under the pointer and with the focus. What it
 * holds decides its height.
 */
export function LinkCard({ className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={cn(
        "group flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-border transition-colors duration-200 focus-ring hover:border-foreground/45 hover:bg-accent/40 focus-visible:border-foreground/45 focus-visible:bg-accent/40",
        className,
      )}
      {...props}
    />
  );
}
