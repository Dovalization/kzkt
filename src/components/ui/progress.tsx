"use client";

import { Progress as ProgressPrimitive } from "@base-ui/react/progress";

import { cn } from "@/shared/utils/cn";

/**
 * Ported from shadcn's own `bases/base/ui/progress.tsx` registry source,
 * with the colours it references (`bg-muted`/`bg-primary`, `style-nova.css`
 * — the theme this project's own "base-nova" is named after) written as
 * plain Tailwind utilities rather than the `.cn-progress-*` classes that
 * file defines them in, matching how every other `ui/` primitive here
 * (`popover.tsx`, `badge.tsx`) styles inline instead of through a shared
 * custom-class layer.
 */
function Progress({ className, ...props }: ProgressPrimitive.Root.Props) {
  return (
    <ProgressPrimitive.Root data-slot="progress" className={cn("w-full", className)} {...props} />
  );
}

function ProgressTrack({ className, ...props }: ProgressPrimitive.Track.Props) {
  return (
    <ProgressPrimitive.Track
      data-slot="progress-track"
      className={cn("relative h-1 w-full overflow-hidden rounded-full bg-muted", className)}
      {...props}
    />
  );
}

function ProgressIndicator({ className, ...props }: ProgressPrimitive.Indicator.Props) {
  return (
    <ProgressPrimitive.Indicator
      data-slot="progress-indicator"
      className={cn("h-full bg-primary", className)}
      {...props}
    />
  );
}

export { Progress, ProgressIndicator, ProgressTrack };
