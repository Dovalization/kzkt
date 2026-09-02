import Link from "next/link";

import { sceneHref } from "@/app/scenes";
import { AccountPanel } from "@/components/auth/account-panel";
import { Button } from "@/components/ui/button";
import { PageHeading, PageShell } from "@/components/ui/page-shell";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Not found",
};

/**
 * The page a `notFound()` reaches, which until now was Next's default.
 *
 * Worth writing because of what it was standing in for. A design opened from
 * the Recent list against an expired credential rendered a bare
 * "404 | This page could not be found" — while `/connections`, at the same
 * moment, said exactly what was wrong and offered the button that fixed it.
 * That specific case is handled where it happens now
 * (`components/git-provider/unreachable.tsx`), and this is what is left: the
 * genuine 404, which should still look like this application rather than like
 * a framework's fallback.
 *
 * **It does not guess why.** A 404 here is deliberately indistinguishable
 * between "no such thing" and "not yours" — `CLAUDE.md` requires that, since a
 * 403 confirms a repository exists. So this offers the two places worth going
 * instead of a reason it must not give.
 */
export default function NotFound() {
  return (
    <PageShell account={<AccountPanel />}>
      <PageHeading
        title="Not found"
        lede="Nothing here answers to that address. It may have been renamed or removed, or it may belong to somebody else."
      />

      <div className="flex gap-2">
        <Button render={<Link href={sceneHref.designs()} />} size="sm">
          All designs
        </Button>
        <Button render={<Link href={sceneHref.connections()} />} size="sm" variant="outline">
          Connections
        </Button>
      </div>
    </PageShell>
  );
}
