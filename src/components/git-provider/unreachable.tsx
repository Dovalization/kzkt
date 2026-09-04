import Link from "next/link";

import { sceneHref } from "@/app/scenes";
import { buttonVariants } from "@/components/ui/button";
import { PageHeading } from "@/components/ui/page-shell";
import { cn } from "@/shared/utils/cn";

/**
 * Why a repository could not be read, when the answer is not "it is not there".
 *
 * **`listRepositories` already distinguishes these and the page threw it away.**
 * `RepositoryListing` carries `listed`, `unauthorized` and `unavailable`, and
 * its own comment says the last two exist because collapsing them cost a
 * session: a dead token was indistinguishable from an installation granting
 * nothing, so the page told somebody to redo a consent step they had already
 * done correctly. `reach` then folded all three back into `undefined`, and
 * every one of them rendered Next's bare 404 — the same mistake, one layer up.
 *
 * Found by opening a design from the Recent list against an expired credential:
 * `/connections` said "The credential expired or was revoked. Reconnect to use
 * it again", and the design at the same moment said "404: This page could not
 * be found." The app knew, and the page a reader actually clicked did not say.
 *
 * A 404 stays right for the two cases it fits — a host nobody connected, and a
 * repository the listing does not contain. `CLAUDE.md` is explicit that
 * anything owned by another user answers 404 and never 403, and nothing here
 * changes that: an expired credential of your OWN leaks nothing by being named.
 */
export type UnreachableReason = "unauthorized" | "unavailable";

interface UnreachableProps {
  reason: UnreachableReason;
  host: string;
}

const EXPLANATION: Record<UnreachableReason, { title: string; lede: string }> = {
  unauthorized: {
    title: "That connection needs reconnecting",
    // The same sentence `connection-list.tsx` shows, deliberately: a reader who
    // arrives here and then opens Connections should meet one explanation, not
    // two that have to be reconciled.
    lede: "The credential expired or was revoked. Reconnect to use it again — the design is still there, and nothing has been lost.",
  },
  unavailable: {
    title: "That server could not answer",
    lede: "The provider did not respond — a rate limit, an outage, or a bad gateway. Nothing is wrong with the design, and trying again shortly is usually enough.",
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
