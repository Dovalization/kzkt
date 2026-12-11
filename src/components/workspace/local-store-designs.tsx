"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { sceneHref } from "@/app/scenes";
import { DesignListSkeleton } from "@/components/ui/skeletons";
import { readRepositories } from "@/workspace/storage/workspace";

import type { LocalStore } from "@/workspace/local-store";

/**
 * The designs in one home in this browser, each at its own name. ADR-047
 *
 * **A client component, and it has to be.** The answer is in IndexedDB, so no
 * server render can produce it: the list arrives after mount, the same shape
 * `workspace-list.tsx` has.
 */

/** What the read produced, or that it has not finished. */
type Listing = { kind: "reading" } | { kind: "read"; designs: string[] };

interface LocalStoreDesignsProps {
  store: LocalStore;
}

export function LocalStoreDesigns({ store }: LocalStoreDesignsProps) {
  const [listing, setListing] = useState<Listing>({ kind: "reading" });

  useEffect(() => {
    // A const-owned flag rather than a rebind: the read is async and the
    // component can unmount before it lands, and setting state after that is
    // a warning at best and a leak at worst.
    const mounted = { isCurrent: true };
    void readRepositories(store.workspaceId).then((repositories) => {
      if (!mounted.isCurrent) return;
      // A design in a repository with a remote has the repository's own address.
      const designs = repositories
        .filter(({ origin }) => origin === undefined)
        .flatMap(({ designs: names }) => names)
        .sort();
      setListing({ kind: "read", designs });
    });

    return () => {
      mounted.isCurrent = false;
    };
  }, [store.workspaceId]);

  if (listing.kind === "reading") return <DesignListSkeleton label="Reading this browser" />;

  if (listing.designs.length === 0) {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        No designs here yet. If you cleared this browser&rsquo;s storage, the ones that were here
        went with it.
      </p>
    );
  }

  return (
    <ul className="flex flex-col">
      {listing.designs.map((design) => {
        const designHref = sceneHref.localDesign(store.addressSegment, design);
        return (
          <li key={design}>
            <Link
              href={designHref}
              className="flex py-2 font-mono text-sm text-primary underline-offset-4 transition-colors hover:bg-accent/40 hover:underline"
            >
              {design}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
