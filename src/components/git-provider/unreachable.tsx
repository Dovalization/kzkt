import Link from "next/link";

import { sceneHref } from "@/app/scenes";
import { buttonVariants } from "@/components/ui/button";
import { PageHeading } from "@/components/ui/page-shell";
import { cn } from "@/shared/utils/cn";

export type UnreachableReason = "unauthorized" | "unavailable";

interface UnreachableProps {
  reason: UnreachableReason;
  host: string;
}

const EXPLANATION: Record<UnreachableReason, { title: string; lede: string }> = {
  unauthorized: {
    title: "That connection needs reconnecting",
    // The same sentence `connection-list.tsx` shows, deliberately: a user who
    // arrives here and then opens Connections should meet one explanation, not
    // two that have to be reconciled.
    lede: "The credential expired or was revoked. Reconnect to use it again — the design is still there, and nothing has been lost.",
  },
  unavailable: {
    title: "That host could not answer",
    lede: "The Git provider did not respond — a rate limit, an outage, or a bad gateway. Nothing is wrong with the design, and trying again shortly is usually enough.",
  },
};

export function Unreachable({ reason, host }: UnreachableProps) {
  const { title, lede } = EXPLANATION[reason];

  return (
    <>
      <PageHeading
        back={{ href: sceneHref.designs(), label: "All designs" }}
        title={title}
        lede={`${lede} (${host})`}
      />

      {reason === "unauthorized" && (
        // An anchor wearing `buttonVariants`, for the reason `not-found.tsx`
        // spells out: this navigates, and a `Button` rendering a `Link` either
        // warns or lies about what pressing it does.
        <Link
          href={sceneHref.connections()}
          className={cn(buttonVariants({ size: "sm" }), "self-start")}
        >
          Open connections
        </Link>
      )}
    </>
  );
}
