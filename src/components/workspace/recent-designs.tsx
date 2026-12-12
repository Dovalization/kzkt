"use client";

import { useEffect, useState } from "react";

import { DesignIcon } from "@/components/ui/icons";
import { List, ListRow, RowSecondary, RowTitle } from "@/components/ui/list-row";
import { PageSection } from "@/components/ui/page-shell";
import { DesignListSkeleton } from "@/components/ui/skeletons";
import { useDesignHref } from "@/components/workspace/design-href";
import { SHARED_STORE } from "@/workspace/local-store";
import { readRecentDesigns } from "@/workspace/storage/recent";
import { readRepositories } from "@/workspace/storage/workspace";

import type { LocalStore } from "@/workspace/local-store";
import type { WorkspaceRepository } from "@/workspace/workspace";

/**
 * The designs opened last, wherever they live.
 *
 * **Designs rather than the repositories holding them**, which was the first
 * shape and answered the wrong question. This exists to get somebody back to
 * what they were working ON; a repository is where a design happens to be kept.
 * Listing repositories also made this a reordering of the list below it, which
 * is a duplicate rather than a shortcut — and now the two sections show
 * different KINDS of thing, so neither repeats the other.
 *
 * **The order comes from `localStorage` and the design from the workspace.** A
 * design named in the history whose repository has left this browser simply
 * does not render — no stale row, and nothing to prune beyond what
 * `removeRecentDesigns` already does.
 *
 * Renders nothing until something has been opened. A heading over an empty rule
 * is a promise the page has not kept yet.
 */

interface RecentDesignsProps {
  store: LocalStore;
  /** How many to show. The repositories below hold the rest. */
  count?: number;
}

interface RecentRowProps {
  opened: Opened;
  store: LocalStore;
}

/** A design, resolved against the workspace that holds it. */
interface Opened {
  repository: WorkspaceRepository;
  design: string;
}

type Listing = { kind: "reading" } | { kind: "read"; designs: Opened[] };

export function RecentDesigns({ store, count = 5 }: RecentDesignsProps) {
  const { workspaceId } = store;
  const [listing, setListing] = useState<Listing>({ kind: "reading" });

  useEffect(() => {
    const mounted = { isCurrent: true };

    void readRepositories(workspaceId)
      .then((held) => {
        if (!mounted.isCurrent) return;

        const byId = new Map(held.map((each) => [each.repository.id, each]));
        const designs = readRecentDesigns(workspaceId, count)
          .map((entry) => {
            const repository = byId.get(entry.repositoryId);
            // Still listed as a design of that repository, rather than trusted:
            // a working copy can lose a file without the history hearing.
            return repository && repository.designs.includes(entry.design)
              ? { repository, design: entry.design }
              : undefined;
          })
          .filter((each) => each !== undefined);

        setListing({ kind: "read", designs });
      })
      .catch(() => {
        if (mounted.isCurrent) setListing({ kind: "read", designs: [] });
      });

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, count]);

  if (listing.kind === "reading") {
    return (
      <PageSection title="Recent">
        <DesignListSkeleton label="Reading recent designs" />
      </PageSection>
    );
  }

  if (listing.designs.length === 0) return null;

  return (
    <PageSection title="Recent">
      <List>
        {listing.designs.map((opened) => (
          <RecentRow
            key={`${opened.repository.repository.id}:${opened.design}`}
            opened={opened}
            store={store}
          />
        ))}
      </List>
    </PageSection>
  );
}

/**
 * Its own component because the href is a hook, and a hook cannot be called in
 * a `map` callback inside another component.
 */
function RecentRow({ opened, store }: RecentRowProps) {
  const href = useDesignHref(opened.repository, opened.design, store);
  const isShared = store.workspaceId === SHARED_STORE.workspaceId;
  const keptIn =
    opened.repository.origin?.projectPath ?? (isShared ? "Shared in this browser" : "This browser");

  return (
    <ListRow
      href={href}
      icon={<DesignIcon aria-hidden className="size-4" />}
      title={<RowTitle>{opened.design}</RowTitle>}
      // Where it is kept, because two places can hold a design of one name. The repository's own
      // name is the design's for a design in this browser, so it said the title twice.
      secondary={<RowSecondary>{keptIn}</RowSecondary>}
    />
  );
}
