"use client";

import { usePathname, useSearchParams } from "next/navigation";

import { sceneHref } from "@/app/scenes";

import type { ReactNode } from "react";

/** What a link to the connect flow is for. */
export interface ConnectionAction {
  kind: "connect" | "choose-repositories";
  gitProvider: string;
  host: string;
}

interface ConnectionLinkProps {
  action: ConnectionAction;
  children: ReactNode;
  className?: string | undefined;
  onClick?: (() => void) | undefined;
}

/** The address of this page, its query included, for a step that leaves the app and comes back. */
export const useReturnAddress = (): string => {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  return query === "" ? pathname : `${pathname}?${query}`;
};

/**
 * A step of the connect flow that comes back to this page.
 *
 * A plain anchor, because its target is a Route Handler that redirects to a Git provider. A `Link`
 * would fetch it first.
 */
export function ConnectionLink({ action, children, className, onClick }: ConnectionLinkProps) {
  const returnTo = useReturnAddress();
  const { kind, gitProvider, host } = action;
  const href =
    kind === "connect"
      ? sceneHref.connect(gitProvider, host, returnTo)
      : sceneHref.chooseRepositories(gitProvider, host, returnTo);

  return (
    <a href={href} className={className} onClick={onClick}>
      {children}
    </a>
  );
}
