"use client";

import { useRouter } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { Button } from "@/components/ui/button";
import { PageLink, PageMessage } from "@/components/ui/page-message";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";

import type { ConnectionStanding } from "@/git-provider/connection-standing";
import type { GitProvider } from "@/git-provider/identity";
import type { ReactNode } from "react";

export type UnreachableReason = Extract<ConnectionStanding["kind"], "refused" | "no-answer">;

interface HostNotAnsweringProps {
  gitProvider: GitProvider;
  host: string;
  /** Under the page, for what this browser holds of the address. */
  children?: ReactNode;
}

/** A whole page for a host that did not answer: nothing is here to show, and trying again may help. */
export function HostNotAnswering({ gitProvider, host, children }: HostNotAnsweringProps) {
  const router = useRouter();
  const homeHref = sceneHref.menu();
  const handleRetry = () => {
    router.refresh();
  };
  const actions = (
    <>
      <PageLink href={homeHref}>Home</PageLink>
      <Button onClick={handleRetry}>Try again</Button>
    </>
  );

  return (
    <>
      <PageMessage
        title={`${GIT_PROVIDER_NAME[gitProvider]} is not available`}
        fault="edge"
        actions={actions}
      >
        <p>
          <b>{host}</b> did not answer. Nothing is wrong with the design.
        </p>
        <p>Wait a moment, then try again.</p>
      </PageMessage>
      <div className="self-center">{children}</div>
    </>
  );
}
