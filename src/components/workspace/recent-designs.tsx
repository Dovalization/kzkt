"use client";

import { useEffect, useState } from "react";

import { List } from "@/components/ui/list-row";
import { PageSection } from "@/components/ui/page-shell";
import { WorkspaceListSkeleton } from "@/components/ui/skeletons";
import { RepositoryRow } from "@/components/workspace/workspace-list";
import { recallRecent } from "@/workspace/storage/recent";
import { readRepositories } from "@/workspace/storage/workspace";

import type { WorkspaceRepository } from "@/workspace/workspace";

/**
 * Where you were, at the top of the page.
 *
 * **The same rows as the list below it, in a different order.** That is the
 * point rather than a duplication to apologise for: a shortcut that rendered
 * its own shape would be a second thing to learn, and the row already says
 * everything — the branch, what is unpushed, which designs are in there.
 * `RepositoryRow` is exported for this and takes no `onForget` here, because
 * removing a repository is managing what this browser holds rather than
 * something to do from a shortcut.
 *
 * **The order comes from `localStorage` and the CONTENT from the workspace**,
 * which is what keeps the two honest. A repository named in the history that is
 * no longer on disk simply does not appear — no stale row, and nothing to prune
 * beyond what `forgetRecent` already does when one is removed.
 *
 * Renders nothing at all until somebody has opened something. A section headed
 * "Recent" over an empty rule is a promise the page has not kept yet.
 */

interface RecentDesignsProps {
  workspaceId: string;
  /** How many repositories to show. The rest are in the list below. */
  count?: number;
}

type Listing = { kind: "reading" } | { kind: "read"; repositories: WorkspaceRepository[] };

export function RecentDesigns({ workspaceId, count = 3 }: RecentDesignsProps) {
  const [listing, setListing] = useState<Listing>({ kind: "reading" });

  useEffect(() => {
    const mounted = { isCurrent: true };

    void readRepositories(workspaceId)
      .then((held) => {
        if (!mounted.isCurrent) return;

        const byId = new Map(held.map((each) => [each.repository.id, each]));
        const recent = recallRecent(workspaceId, count)
          .map((entry) => byId.get(entry.repositoryId))
          .filter((each) => each !== undefined);

        setListing({ kind: "read", repositories: recent });
      })
      .catch(() => {
        // Nothing to show is the honest answer to a workspace that would not
        // open — the list below reports the failure that matters.
        if (mounted.isCurrent) setListing({ kind: "read", repositories: [] });
      });

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, count]);

  /*
   * The section is rendered HERE rather than by the page, because whether there
   * is anything to show is only knowable in the browser — the history is in
   * `localStorage`. A page that wrapped this in a heading would print "Recent"
   * over a rule for somebody who has never opened anything.
   */
  if (listing.kind === "reading") {
    return (
      <PageSection title="Recent">
        <WorkspaceListSkeleton label="Reading recent designs" />
      </PageSection>
    );
  }

  if (listing.repositories.length === 0) return null;

  return (
    <PageSection title="Recent">
      <List>
        {listing.repositories.map((each) => (
          <RepositoryRow key={each.repository.id} repository={each} workspaceId={workspaceId} />
        ))}
      </List>
    </PageSection>
  );
}
