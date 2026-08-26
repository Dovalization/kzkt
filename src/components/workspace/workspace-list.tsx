"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { ArrowUp, GitBranch, HardDrive } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { Spinner } from "@/components/ui/spinner";
import { TEXT_TONE } from "@/shared/lib/colours";
import { readRepositories } from "@/workspace/storage/workspace";

import type { WorkspaceRepository } from "@/workspace/workspace";

/**
 * What this browser is holding, and how much of it is only here.
 *
 * **The one surface that answers a question nothing else can.** A design's own
 * status bar says where THAT design stands; this says it for every repository
 * at once, including the ones nobody has open — which is the case the risk
 * actually lives in. A browser can clear its storage, and work that is only
 * here goes with it. `docs/MILESTONE-33.md`
 *
 * **A client component, and it has to be.** The answer is in IndexedDB, so no
 * server render can produce it: the list arrives after mount. That is the shape
 * Phase 35 makes ordinary when designs leave Postgres — this is the first place
 * it is true.
 *
 * It reads no provider API at all, which is what makes it a different thing
 * from `/repositories`. That one asks GitHub what exists; this one asks the
 * disk. `docs/MILESTONE-30.md` declined merging them, and the reason stands:
 * a merged list needs an index cache and the webhooks to invalidate it.
 */

/** What the read produced, or that it has not finished. */
type Listing = { kind: "reading" } | { kind: "read"; repositories: WorkspaceRepository[] };

interface WorkspaceListProps {
  /** One per signed-in person, so two accounts never share a disk. */
  workspaceId: string;
}

interface RepositoryRowProps {
  repository: WorkspaceRepository;
}

interface DesignLinkProps {
  repository: WorkspaceRepository;
  design: string;
}

export function WorkspaceList({ workspaceId }: WorkspaceListProps) {
  const [listing, setListing] = useState<Listing>({ kind: "reading" });

  useEffect(() => {
    // A const-owned flag rather than a rebind: the read is async and the
    // component can unmount before it lands, and setting state after that is
    // a warning at best and a leak at worst.
    const mounted = { isCurrent: true };
    void readRepositories(workspaceId).then((repositories) => {
      if (mounted.isCurrent) setListing({ kind: "read", repositories });
    });
    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId]);

  if (listing.kind === "reading") {
    return (
      <p className="flex items-center gap-2 py-6 text-sm leading-relaxed text-muted-foreground">
        <Spinner aria-hidden className="size-4" />
        Reading this browser&rsquo;s storage…
      </p>
    );
  }

  if (listing.repositories.length === 0) {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        Nothing yet. A repository appears here once you have opened a design in it — that is when a
        copy of it is made in this browser.
      </p>
    );
  }

  return (
    <ul className="flex flex-col">
      {listing.repositories.map((each) => (
        <RepositoryRow key={each.repository.id} repository={each} />
      ))}
    </ul>
  );
}

/**
 * One repository: what it is called, where it goes, and what is only here.
 *
 * The marks are the status bar's, deliberately — `main*` and `↑2` mean the same
 * things in both places, and a reader who has learned them once should not have
 * to learn a second vocabulary for the same facts.
 */
function RepositoryRow({ repository }: RepositoryRowProps) {
  const { designs, branch, uncommitted, unpushed } = repository;
  const { name, remote } = repository.repository;

  return (
    <li className="flex flex-col gap-2 border-b border-border py-4 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-mono text-base">{name}</span>

        {branch !== undefined && (
          <span className="flex items-center gap-1.5 font-mono text-sm text-muted-foreground">
            <GitBranch aria-hidden className="size-3.5" />
            {branch}
            {uncommitted > 0 && "*"}
          </span>
        )}

        {unpushed > 0 && (
          <span
            className={`flex items-center gap-1.5 font-mono text-sm ${TEXT_TONE["status-queueing"]}`}
          >
            <ArrowUp aria-hidden className="size-3.5" />
            {unpushed}
          </span>
        )}

        {/*
          "No remote" is a LOUD state rather than a quiet one, which
          `docs/MILESTONE-32.md`'s risk section asks for by name: a repository
          with nowhere to push is the case where clearing this browser's storage
          loses the work outright.
        */}
        {remote === undefined && (
          <span
            className={`flex items-center gap-1.5 text-sm ${TEXT_TONE["status-saturated"]}`}
            title="Nothing outside this browser has a copy of this."
          >
            <HardDrive aria-hidden className="size-3.5" />
            No remote
          </span>
        )}
      </div>

      {designs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No designs in the working tree.</p>
      ) : (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {designs.map((design) => (
            <li key={design}>
              <DesignLink repository={repository} design={design} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * A design, linked back to the canvas it opens on.
 *
 * **A link only where there is somewhere to point.** The design route is keyed
 * by provider, host and project path, and a repository with no remote has none
 * of them — so a `scratch` design has nowhere for this to go until step 3 gives
 * it a route of its own. Named without a link rather than linked somewhere
 * wrong.
 */
function DesignLink({ repository, design }: DesignLinkProps) {
  const { origin } = repository;
  if (!origin) return <span className="font-mono text-sm text-muted-foreground">{design}</span>;

  return (
    <Link
      href={sceneHref.repositoryDesign(origin.gitProvider, origin.host, origin.projectPath, design)}
      className="font-mono text-sm text-primary underline-offset-4 hover:underline"
    >
      {design}
    </Link>
  );
}
