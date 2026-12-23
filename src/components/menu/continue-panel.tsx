"use client";

import Link from "next/link";

import { FolderOpen } from "lucide-react";

import { MenuPanel } from "@/components/menu/menu-panel";
import { useDesignTitles } from "@/components/menu/use-design-titles";
import { Skeleton } from "@/components/ui/skeleton";
import { useDesignHref } from "@/components/workspace/design-href";
import { StoreName } from "@/components/workspace/store-icon";
import { toOpenedKey, useRecentDesigns } from "@/components/workspace/use-recent-designs";

import type { OpenedDesign } from "@/components/workspace/use-recent-designs";
import type { LocalStore } from "@/workspace/local-store";

interface ContinuePanelProps {
  /** Every store of the session that reads the page, and no other. */
  stores: LocalStore[];
  /** Where every design is listed. */
  allDesignsHref: string;
}

interface ContinueCellProps {
  opened: OpenedDesign;
  /** The title of its file, once read. Until then the cell says the file's name. */
  title: string | undefined;
}

const SHOWN_COUNT = 3;
const NO_DESIGNS: OpenedDesign[] = [];

/** One height for all three states, so the page does not move when the designs arrive. */
const BODY_CLASS = "grid min-h-16 sm:grid-cols-3";

/**
 * The last designs opened in this browser, for the session that reads the page.
 *
 * It reads the disk after mount, so the server and the first paint show a skeleton of the same
 * height as the cells.
 */
export function ContinuePanel({ stores, allDesignsHref }: ContinuePanelProps) {
  const listing = useRecentDesigns(stores, SHOWN_COUNT);
  const titles = useDesignTitles(listing.kind === "read" ? listing.designs : NO_DESIGNS);

  const allDesigns = (
    <Link
      href={allDesignsHref}
      className="rounded-md text-sm text-primary underline-offset-4 hover:underline focus-ring"
    >
      All designs
    </Link>
  );

  return (
    <MenuPanel
      icon={FolderOpen}
      title="Continue"
      helper="Your last three designs."
      actions={allDesigns}
    >
      {listing.kind === "reading" && (
        <div
          role="status"
          className={BODY_CLASS}
          aria-busy="true"
          aria-label="Reading recent designs"
        >
          {[0, 1, 2].map((cell) => (
            <div key={cell} className="flex flex-col gap-1 px-4 py-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
      )}

      {listing.kind === "read" && listing.designs.length === 0 && (
        <p className="flex min-h-16 items-center px-4 text-sm text-muted-foreground">
          No designs yet. Start one below.
        </p>
      )}

      {listing.kind === "read" && listing.designs.length > 0 && (
        <ul className={`${BODY_CLASS} divide-y divide-border sm:divide-x sm:divide-y-0`}>
          {listing.designs.map((opened) => {
            const openedKey = toOpenedKey(opened);
            return <ContinueCell key={openedKey} opened={opened} title={titles[openedKey]} />;
          })}
        </ul>
      )}
    </MenuPanel>
  );
}

/** Its own component because the address is a hook. */
function ContinueCell({ opened, title }: ContinueCellProps) {
  const href = useDesignHref(opened.repository, opened.design, opened.store);
  const keptIn = opened.repository.origin?.projectPath ?? (
    <StoreName store={opened.store} iconClassName="size-3" />
  );

  return (
    <li className="min-w-0">
      <Link
        href={href}
        className="flex h-full min-w-0 flex-col gap-1 px-4 py-3 transition-colors hover:bg-accent/40 focus-ring"
      >
        <span className="truncate text-sm font-medium">{title ?? opened.design}</span>
        <span className="truncate text-xs text-muted-foreground">{keptIn}</span>
      </Link>
    </li>
  );
}
