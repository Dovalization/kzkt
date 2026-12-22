import { ConnectionLink } from "@/components/git-provider/connection-link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/shared/utils/cn";

import type { ConnectionAction } from "@/components/git-provider/connection-link";
import type { ReactNode } from "react";

interface ConnectionStepProps {
  /** What is in the way. */
  children: ReactNode;
  /** The steps that clear it, one link each. Each comes back to this page. */
  steps: readonly (ConnectionAction & { label: string })[];
  onLeave?: (() => void) | undefined;
}

export const STEP_LINK_CLASS = cn(buttonVariants({ variant: "outline", size: "sm" }));

/** What stops a person from using a repository, and the link that clears it. */
export function ConnectionStep({ children, steps, onLeave }: ConnectionStepProps) {
  return (
    <div className="flex flex-col items-start gap-3 py-6">
      <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
      {steps.map(({ label, ...action }) => (
        <ConnectionLink
          key={`${action.kind}:${action.host}`}
          action={action}
          className={STEP_LINK_CLASS}
          onClick={onLeave}
        >
          {label}
        </ConnectionLink>
      ))}
    </div>
  );
}
