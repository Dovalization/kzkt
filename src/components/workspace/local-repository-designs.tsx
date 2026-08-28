"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { sceneHref } from "@/app/scenes";
import { DesignListSkeleton } from "@/components/workspace/skeletons";
import { readRepositories } from "@/workspace/storage/workspace";

import type { WorkspaceRepository } from "@/workspace/workspace";

/**
 * The designs in one repository this browser holds.
 *
 * **The local half of the address chain.** `/designs/<host>/<projectPath>` lists
 * a remote repository's designs; this is the same page one segment over, so
 * truncating a local design's URL walks up to something rather than 404ing.
 * There was no such page before Phase 38 — a local design was reachable only at
 * its full address, which meant reachable only at the moment you made it.
 *
 * **A client component, and it has to be.** The answer is in IndexedDB, so no
 * server render can produce it: the list arrives after mount, the same shape
 * `workspace-list.tsx` has.
 */

/** What the read produced, or that it has not finished. */
type Listing =
  { kind: "reading" } | { kind: "read"; repository: WorkspaceRepository } | { kind: "absent" };

interface LocalRepositoryDesignsProps {
  /** One per signed-in person, so two accounts never share a disk. */
  workspaceId: string;
  repositoryId: string;
}

export function LocalRepositoryDesigns({ workspaceId, repositoryId }: LocalRepositoryDesignsProps) {
  const [listing, setListing] = useState<Listing>({ kind: "reading" });

  useEffect(() => {
    // A const-owned flag rather than a rebind: the read is async and the
    // component can unmount before it lands, and setting state after that is
    // a warning at best and a leak at worst.
    const mounted = { isCurrent: true };
    void readRepositories(workspaceId).then((repositories) => {
      if (!mounted.isCurrent) return;
      const found = repositories.find((each) => each.repository.id === repositoryId);
      setListing(found ? { kind: "read", repository: found } : { kind: "absent" });
    });

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, repositoryId]);

  if (listing.kind === "reading") return <DesignListSkeleton label="Reading this repository" />;

  /*
   * Not `notFound()`, which a client component cannot reach usefully here: the
   * server never knew whether this repository exists, so a 404 would have to be
   * rendered after mount anyway. Saying it in words also says WHY — a cleared
   * profile is the ordinary cause, and it is not a broken link.
   */
  if (listing.kind === "absent") {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        This browser is not holding that repository. It may have been removed, or this
        browser&rsquo;s storage cleared.{" "}
        <Link href={sceneHref.designs()} className="underline underline-offset-4">
          All designs
        </Link>
      </p>
    );
  }

  const { designs } = listing.repository;

  if (designs.length === 0) {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">No designs in it yet.</p>
    );
  }

  return (
    <ul className="flex flex-col">
      {designs.map((design) => (
        <li key={design}>
          <Link
            href={sceneHref.localDesign(listing.repository.repository.id, design)}
            className="flex py-2 font-mono text-sm text-primary underline-offset-4 transition-colors hover:bg-accent/40 hover:underline"
          >
            {design}
          </Link>
        </li>
      ))}
    </ul>
  );
}
