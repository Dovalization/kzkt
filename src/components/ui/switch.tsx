"use client";

import { Switch as SwitchPrimitive } from "@base-ui/react/switch";

import { cn } from "@/shared/utils/cn";

import type { LucideIcon } from "lucide-react";

interface SwitchProps extends SwitchPrimitive.Root.Props {
  /** A mark inside the thumb, which moves with it: what the switch turns on. */
  icon?: LucideIcon;
}

function Switch({ className, icon: Icon, ...props }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "focus-ring peer inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border border-transparent bg-input transition-colors outline-none disabled:cursor-not-allowed disabled:opacity-50 data-checked:bg-primary dark:bg-input/80 dark:data-checked:bg-primary",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="group/thumb pointer-events-none flex size-4 items-center justify-center rounded-full bg-background shadow-sm ring-0 transition-transform data-checked:translate-x-[14px] data-unchecked:translate-x-0 dark:bg-foreground dark:data-checked:bg-primary-foreground"
      >
        {Icon && (
          <Icon
            aria-hidden
            strokeWidth={2.6}
            className="size-[11px] text-background group-data-checked/thumb:text-primary"
          />
        )}
      </SwitchPrimitive.Thumb>
    </SwitchPrimitive.Root>
  );
}

export { Switch };
