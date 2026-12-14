"use client";

import { useEffect, useState } from "react";

import { DesignIcon } from "@/components/ui/icons";
import { List, ListRow, RowSecondary, RowTitle } from "@/components/ui/list-row";
import { PageSection } from "@/components/ui/page-shell";
import { DesignListSkeleton } from "@/components/ui/skeletons";
import { useDesignHref } from "@/components/workspace/design-href";
import { toStoreTitle } from "@/workspace/local-store";
import { readRecentDesigns } from "@/workspace/storage/recent";
import { readRepositories } from "@/workspace/storage/workspace";
import { subscribeToWorkspaceChanged } from "@/workspace/storage/workspace-changed";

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
  /** Every store whose opens are listed, newest first across all of them. */
  stores: LocalStore[];
  /** How many to show. The sections below hold the rest. */
  count?: number;
}

interface RecentRowProps {
  opened: Opened;
}

/** A design, resolved against the workspace of the store that holds it. */
interface Opened {
  store: LocalStore;
  repository: WorkspaceRepository;
  design: string;
  openedAtMs: number;
}

type Listing = { kind: "reading" } | { kind: "read"; designs: Opened[] };

/** A store's last opens whose design is still in its workspace. */
const readOpened = async (store: LocalStore, count: number): Promise<Opened[]> => {
  const held = await readRepositories(store.workspaceId);
  const byId = new Map(held.map((each) => [each.repository.id, each]));

  return readRecentDesigns(store.workspaceId, count)
    .map((entry) => {
      const repository = byId.get(entry.repositoryId);
      // Still listed as a design of that repository, rather than trusted:
      // a working copy can lose a file without the history hearing.
      return repository?.isReadable && repository.designs.includes(entry.design)
        ? { store, repository, design: entry.design, openedAtMs: entry.openedAtMs }
        : undefined;
    })
    .filter((each) => each !== undefined);
};

export function RecentDesigns({ stores, count = 5 }: RecentDesignsProps) {
  const [listing, setListing] = useState<Listing>({ kind: "reading" });

  useEffect(() => {
    const mounted = { isCurrent: true };

    const read = () => {
      void Promise.all(stores.map((store) => readOpened(store, count).catch(() => []))).then(
        (perStore) => {
          if (!mounted.isCurrent) return;

          const designs = perStore
            .flat()
            .sort((a, b) => b.openedAtMs - a.openedAtMs)
            .slice(0, count);
          setListing({ kind: "read", designs });
        },
      );
    };

    read();
    const unsubscribe = subscribeToWorkspaceChanged(read);
    return () => {
      mounted.isCurrent = false;
      unsubscribe();
    };
  }, [stores, count]);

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
            key={`${opened.store.workspaceId}:${opened.repository.repository.id}:${opened.design}`}
            opened={opened}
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
function RecentRow({ opened }: RecentRowProps) {
  const href = useDesignHref(opened.repository, opened.design, opened.store);
  const keptIn = opened.repository.origin?.projectPath ?? toStoreTitle(opened.store);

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
