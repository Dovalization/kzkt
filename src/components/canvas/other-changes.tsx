"use client";

import { useId } from "react";
import Link from "next/link";

import { isDesignPath, toDesignName } from "kzkt/design/format/discover";

import { sceneHref } from "@/app/scenes";
import { impliedBranch } from "@/components/canvas/branch-address";
import { CHANGE_MARK, CHANGE_TONE } from "@/components/canvas/change-marks";

import type { BoundRepository } from "@/components/canvas/design-provider";

interface OtherChangesProps {
  repository: BoundRepository;
  /** The person left for another design, so a surface over the board closes. */
  onLeave: () => void;
}

/** The designs of this repository that have changes too, each with the way to it. A commit here takes none. */
export function OtherChanges({ repository, onLeave }: OtherChangesProps) {
  const titleId = useId();
  const { home, snapshot } = repository;
  const { otherChanges, branch } = snapshot;
  const { remote } = home;
  if (remote === undefined || otherChanges.length === 0) return null;

  const query = branch === impliedBranch(home) ? "" : `?branch=${encodeURIComponent(branch)}`;
  const rows = otherChanges.map(({ path, kind }) => {
    const isOpenable = isDesignPath(path) && kind !== "deleted";
    const address = sceneHref.repositoryDesign(remote.host, remote.projectPath, toDesignName(path));
    return { path, kind, href: isOpenable ? `${address}${query}` : undefined };
  });

  return (
    <div className="flex flex-col gap-1 px-3 pb-3 text-xs text-muted-foreground">
      <p id={titleId}>Not committed in other designs</p>
      <ul aria-labelledby={titleId} className="flex flex-col gap-0.5 font-mono">
        {rows.map(({ path, kind, href }) => (
          <li key={path} className="flex items-center gap-2">
            <span aria-hidden className={CHANGE_TONE[kind]}>
              {CHANGE_MARK[kind]}
            </span>
            {href !== undefined ? (
              <Link
                href={href}
                onClick={onLeave}
                className="focus-ring truncate rounded-sm hover:text-foreground hover:underline"
              >
                {path}
              </Link>
            ) : (
              <span className="truncate">{path}</span>
            )}
            <span className="sr-only">{kind}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
