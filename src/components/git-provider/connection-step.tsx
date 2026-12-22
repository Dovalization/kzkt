import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

interface ConnectionStepProps {
  /** What is in the way. */
  children: ReactNode;
  /** The steps that clear it, one link each. */
  steps: readonly { label: string; href: string }[];
}

/**
 * What stops a person from using a repository, and the link that clears it.
 *
 * Plain anchors, because each step leaves the page: a Git provider, or a Route Handler that
 * redirects to one. A `Link` would fetch it first.
 */
export function ConnectionStep({ children, steps }: ConnectionStepProps) {
  return (
    <div className="flex flex-col items-start gap-3 py-6">
      <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
      {steps.map(({ label, href }) => (
        <a
          key={href}
          href={href}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          {label}
        </a>
      ))}
    </div>
  );
}
