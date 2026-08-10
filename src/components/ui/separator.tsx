"use client";

import { Separator as SeparatorPrimitive } from "@base-ui/react/separator";

import { cn } from "@/shared/utils/cn";

function Separator({ className, orientation = "horizontal", ...props }: SeparatorPrimitive.Props) {
  return (
    <SeparatorPrimitive
      data-slot="separator"
      orientation={orientation}
      // `data-[orientation=…]` rather than the registry's shorthand
      // `data-horizontal:`/`data-vertical:`. Base UI 1.6.0's `Separator` has no
      // custom style-hook mapping, so its state reaches the DOM as
      // `data-orientation="horizontal"` and the shorthand matches nothing —
      // which is a rule with no height, not a rule that looks wrong.
      className={cn(
        "shrink-0 bg-border data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:w-px data-[orientation=vertical]:self-stretch",
        className,
      )}
      {...props}
    />
  );
}

export { Separator };
