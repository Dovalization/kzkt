"use client";

import Link from "next/link";

import { useReturnAddress } from "@/components/git-provider/connection-link";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  type FailureLink,
  type FailurePlace,
  listFailureLinks,
} from "@/components/workspace/failure-steps";
import { cn } from "@/shared/utils/cn";

import type { AppErrorAction } from "@/shared/errors/app-error";
import type { ReactNode } from "react";

interface FailureActionProps extends FailurePlace {
  /** The steps that only this place can take, by the name of the step. */
  controls?: Partial<Record<AppErrorAction, ReactNode>>;
  /** Called when a person leaves the app for a step at the Git provider. */
  onLeave?: (() => void) | undefined;
}

interface FailureStepLinkProps extends FailureLink {
  onLeave: (() => void) | undefined;
}

const LINK_CLASS = cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0");

const handleReload = () => {
  window.location.reload();
};

const RELOAD = (
  <Button variant="outline" size="sm" onClick={handleReload}>
    Reload
  </Button>
);

/**
 * The control for the step that an error offers, beside its message. The first step that this place
 * can take is the one. "Try again" is not among them unless the place gives it: the button of the
 * window does it.
 */
export function FailureAction({ controls = {}, onLeave, ...place }: FailureActionProps) {
  const links = listFailureLinks(place, useReturnAddress());
  const { actions } = place.error;
  // The window's own button is the way out, so nothing stands in the message.
  if (actions[0] === "retry" && controls.retry === undefined) return null;

  const allControls: Partial<Record<AppErrorAction, ReactNode>> = { reload: RELOAD, ...controls };
  const action = actions.find(
    (each) => allControls[each] !== undefined || links[each] !== undefined,
  );
  if (action === undefined) return null;

  const link = links[action];
  return allControls[action] ?? (link && <FailureStepLink {...link} onLeave={onLeave} />);
}

function FailureStepLink({ label, href, opens, onLeave }: FailureStepLinkProps) {
  if (opens === "app") {
    return (
      <Link href={href} className={LINK_CLASS}>
        {label}
      </Link>
    );
  }
  const newTab = opens === "tab" ? { target: "_blank", rel: "noreferrer" } : { onClick: onLeave };
  return (
    <a href={href} className={LINK_CLASS} {...newTab}>
      {label}
    </a>
  );
}
