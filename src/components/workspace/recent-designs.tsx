"use client";

import { DesignIcon } from "@/components/ui/icons";
import { List, ListRow, RowSecondary, RowTitle } from "@/components/ui/list-row";
import { PageSection } from "@/components/ui/page-shell";
import { DesignListSkeleton } from "@/components/ui/skeletons";
import { useDesignHref } from "@/components/workspace/design-href";
import { StoreName } from "@/components/workspace/store-icon";
import { useRecentDesigns } from "@/components/workspace/use-recent-designs";

import type { OpenedDesign } from "@/components/workspace/use-recent-designs";
import type { LocalStore } from "@/workspace/local-store";

interface RecentDesignsProps {
  /** Every store whose opens are listed, newest first across all of them. */
  stores: LocalStore[];
  /** How many to show. The sections below hold the rest. */
  count?: number;
}

interface RecentRowProps {
  opened: OpenedDesign;
}

export function RecentDesigns({ stores, count = 5 }: RecentDesignsProps) {
  const listing = useRecentDesigns(stores, count);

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
  const keptIn = opened.repository.origin?.projectPath ?? (
    <StoreName store={opened.store} iconClassName="size-3.5" />
  );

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
