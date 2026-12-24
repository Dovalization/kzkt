"use client";

import { useLayoutEffect } from "react";

import { PageHeading } from "@/components/ui/page-shell";
import { useRecentDesigns } from "@/components/workspace/use-recent-designs";
import { HAS_DESIGNS_ATTRIBUTE } from "@/shared/lib/has-designs";
import { hasRecentDesigns } from "@/workspace/storage/recent";

import type { LocalStore } from "@/workspace/local-store";

interface StartHeadingProps {
  /** Every store of the session that reads the page, and no other. */
  stores: LocalStore[];
}

/**
 * The title of the start page: a question for a person with no design, and "Your designs" for one
 * who has a design.
 *
 * Both are on the page, and the mark on the root element shows one. The head script sets the mark
 * before the first paint; this sets it again on a way in without a load, and after the disk is read.
 */
export function StartHeading({ stores }: StartHeadingProps) {
  const listing = useRecentDesigns(stores, 1);
  const isFound = listing.kind === "read" ? listing.designs.length > 0 : undefined;

  useLayoutEffect(() => {
    const isOwn = isFound ?? stores.some(({ workspaceId }) => hasRecentDesigns(workspaceId));
    document.documentElement.toggleAttribute(HAS_DESIGNS_ATTRIBUTE, isOwn);
  }, [isFound, stores]);

  return (
    <>
      <div className="in-data-[has-designs]:hidden">
        <PageHeading
          title="How much traffic can your system take?"
          lede="Build it on a board, turn the traffic up, and see what gives way first."
        />
      </div>
      <div className="hidden in-data-[has-designs]:block">
        <PageHeading title="Your designs" />
      </div>
    </>
  );
}
