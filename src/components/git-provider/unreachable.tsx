import { sceneHref } from "@/app/scenes";
import { ConnectionLink } from "@/components/git-provider/connection-link";
import { buttonVariants } from "@/components/ui/button";
import { PageHeading } from "@/components/ui/page-shell";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { cn } from "@/shared/utils/cn";

import type { ConnectionStanding } from "@/git-provider/connection-standing";
import type { GitProvider } from "@/git-provider/identity";
import type { ReactNode } from "react";

export type UnreachableReason = Extract<ConnectionStanding["kind"], "refused" | "no-answer">;

interface UnreachableProps {
  reason: UnreachableReason;
  gitProvider: GitProvider;
  host: string;
  /** Between the reason and the step, for what this browser holds of the address. */
  children?: ReactNode;
}

const EXPLANATION: Record<UnreachableReason, { title: string; lede: string }> = {
  refused: {
    title: "That connection needs reconnecting",
    // The same sentence `connection-list.tsx` shows, deliberately: a user who
    // arrives here and then opens Connections should meet one explanation, not
    // two that have to be reconciled.
    lede: "The credential expired or was revoked. Reconnect to use it again — the design is still there, and nothing has been lost.",
  },
  "no-answer": {
    title: "That host could not answer",
    lede: "The Git provider did not respond — a rate limit, an outage, or a bad gateway. Nothing is wrong with the design, and trying again shortly is usually enough.",
  },
};

export function Unreachable({ reason, gitProvider, host, children }: UnreachableProps) {
  const { title, lede } = EXPLANATION[reason];

  return (
    <>
      <PageHeading
        back={{ href: sceneHref.designs(), label: "All designs" }}
        title={title}
        lede={`${lede} (${host})`}
      />

      {children}

      {reason === "refused" && (
        <ConnectionLink
          action={{ kind: "connect", gitProvider, host }}
          className={cn(buttonVariants({ size: "sm" }), "self-start")}
        >
          Reconnect {GIT_PROVIDER_NAME[gitProvider]}
        </ConnectionLink>
      )}
    </>
  );
}
