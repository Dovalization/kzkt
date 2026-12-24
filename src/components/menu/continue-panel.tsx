"use client";

import { FolderOpen } from "lucide-react";

import { CARD_HEIGHT, ContinueCard } from "@/components/menu/continue-card";
import { MenuPanel } from "@/components/menu/menu-panel";
import { PanelLink } from "@/components/menu/panel-link";
import { useContinueCards } from "@/components/menu/use-continue-cards";
import { Skeleton } from "@/components/ui/skeleton";
import { toOpenedKey, useRecentDesigns } from "@/components/workspace/use-recent-designs";
import { cn } from "@/shared/utils/cn";

import type { OpenedDesign } from "@/components/workspace/use-recent-designs";
import type { LocalStore } from "@/workspace/local-store";

interface ContinuePanelProps {
  /** Every store of the session that reads the page, and no other. */
  stores: LocalStore[];
  /** Where every design is listed. */
  allDesignsHref: string;
}

const SHOWN_COUNT = 3;
const NO_DESIGNS: OpenedDesign[] = [];

const ROW_CLASS = "grid gap-3.5 p-4 sm:grid-cols-3";

/**
 * The last designs opened in this browser, for the session that reads the page.
 *
 * It reads the disk after mount. Until then, a browser with a design shows a skeleton of the same
 * height as the cells, and one without shows the room that "No designs yet" takes.
 */
export function ContinuePanel({ stores, allDesignsHref }: ContinuePanelProps) {
  const listing = useRecentDesigns(stores, SHOWN_COUNT);
  const cards = useContinueCards(listing.kind === "read" ? listing.designs : NO_DESIGNS);

  const allDesigns = <PanelLink href={allDesignsHref} label="All designs" />;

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
          className={cn(ROW_CLASS, "min-h-16 p-0 in-data-[has-designs]:p-4")}
          aria-busy="true"
          aria-label="Reading recent designs"
        >
          {[0, 1, 2].map((card) => (
            <Skeleton
              key={card}
              className={cn("hidden rounded-[10px] in-data-[has-designs]:block", CARD_HEIGHT)}
            />
          ))}
        </div>
      )}

      {listing.kind === "read" && listing.designs.length === 0 && (
        <p className="flex min-h-16 items-center px-4 text-sm text-muted-foreground">
          No designs yet. Start one below.
        </p>
      )}

      {listing.kind === "read" && listing.designs.length > 0 && (
        <ul className={ROW_CLASS}>
          {listing.designs.map((opened) => {
            const openedKey = toOpenedKey(opened);
            return <ContinueCard key={openedKey} opened={opened} content={cards[openedKey]} />;
          })}
        </ul>
      )}
    </MenuPanel>
  );
}
