"use client";

import { useEffect, useState } from "react";

import { findOpenDesign } from "@/workspace/storage/workspace";

import type { RepositoryId } from "@/workspace/repository";

/** The lock of the other tab is free a moment after somebody comes back from closing it. */
const LOOK_AGAIN_MS = 1000;

interface OpenDesignQuestion {
  workspaceId: string;
  repositoryId: RepositoryId;
  /** False while nobody needs the answer. */
  isAsked: boolean;
}

/** A design of a repository that a tab has open, until it is closed there. */
export const useOpenDesign = ({
  workspaceId,
  repositoryId,
  isAsked,
}: OpenDesignQuestion): string | undefined => {
  const [openDesign, setOpenDesign] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!isAsked) return;

    const mounted = { isCurrent: true };
    const readOpenDesign = () => {
      void findOpenDesign(workspaceId, repositoryId)
        // The removal looks again, and says what is wrong.
        .catch(() => undefined)
        .then((found) => {
          if (mounted.isCurrent) setOpenDesign(found);
        });
    };
    readOpenDesign();
    const timer = setInterval(readOpenDesign, LOOK_AGAIN_MS);
    return () => {
      mounted.isCurrent = false;
      clearInterval(timer);
    };
  }, [workspaceId, repositoryId, isAsked]);

  return openDesign;
};
