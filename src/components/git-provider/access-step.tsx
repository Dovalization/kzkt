import Link from "next/link";

import { sceneHref } from "@/app/scenes";
import { ConnectionLink } from "@/components/git-provider/connection-link";
import { buttonVariants } from "@/components/ui/button";
import { PageHeading } from "@/components/ui/page-shell";
import { cn } from "@/shared/utils/cn";

import type { ConnectionAction } from "@/components/git-provider/connection-link";
import type { ReactNode } from "react";

interface AccessStepProps {
  title: string;
  /** The step that may let the person in. Absent where the Git provider has no page for it. */
  step?: (ConnectionAction & { label: string }) | undefined;
  children?: ReactNode;
}

/** A page for an address that this person cannot open yet, with the one step that may help. */
export function AccessStep({ title, step, children }: AccessStepProps) {
  const designsHref = sceneHref.designs();

  return (
    <>
      <PageHeading title={title} />
      {children}
      <div className="flex gap-2">
        {step && (
          <ConnectionLink action={step} className={cn(buttonVariants({ size: "sm" }))}>
            {step.label}
          </ConnectionLink>
        )}
        <Link href={designsHref} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
          All designs
        </Link>
      </div>
    </>
  );
}
