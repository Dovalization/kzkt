"use client";

import { useEffect, useState } from "react";

import { readCurrentBranch } from "@/workspace/storage/refs";
import { findRemovalBlocker, type OwnWork, readOwnWork } from "@/workspace/storage/workspace";

import type { WorkspaceRepository } from "@/workspace/workspace";

/** The lock of the other tab is free a moment after somebody comes back from closing it. */
const LOOK_AGAIN_MS = 1000;

export interface RemovalLook extends OwnWork {
  /** Why it cannot be removed now. */
  blocker: string | undefined;
}

interface RemovalQuestion {
  workspaceId: string;
  repository: WorkspaceRepository;
  /** False while nobody needs the answer. */
  isAsked: boolean;
}

const readRemovalLook = async (
  workspaceId: string,
  { repository: { id }, origin, changedFileCount, commitsAhead }: WorkspaceRepository,
): Promise<RemovalLook> => {
  const blocker = await findRemovalBlocker(workspaceId, id);
  const listed = { changedFileCount, commitsAhead };
  if (blocker !== undefined) return { blocker: blocker.message, ...listed };
  // With no remote this is the only copy, whatever is in it.
  if (origin === undefined) return { blocker: undefined, ...listed };

  const branch = await readCurrentBranch(workspaceId, id);
  return { blocker: undefined, ...(await readOwnWork(workspaceId, id, branch)) };
};

/**
 * What the removal of a repository meets and takes with it, read from the disk while somebody
 * decides. The list was read before that, and another tab can have made a commit since then.
 * `undefined` until the first look is back. The caller clears it as the window opens, and not as it
 * closes, because the words would change while the window goes.
 */
export const useRemovalLook = ({
  workspaceId,
  repository,
  isAsked,
}: RemovalQuestion): [look: RemovalLook | undefined, clearLook: () => void] => {
  const [look, setLook] = useState<RemovalLook | undefined>(undefined);

  useEffect(() => {
    if (!isAsked) return;

    const asking: { isCurrent: boolean; timer?: ReturnType<typeof setTimeout> } = {
      isCurrent: true,
    };
    const readLook = async (): Promise<void> => {
      // The removal looks for itself, and says what is wrong.
      const { changedFileCount, commitsAhead } = repository;
      const listed = { blocker: undefined, changedFileCount, commitsAhead };
      const found = await readRemovalLook(workspaceId, repository).catch(() => listed);
      if (!asking.isCurrent) return;
      setLook(found);
      asking.timer = setTimeout(() => void readLook(), LOOK_AGAIN_MS);
    };
    void readLook();
    return () => {
      asking.isCurrent = false;
      clearTimeout(asking.timer);
    };
  }, [workspaceId, repository, isAsked]);

  const clearLook = () => {
    setLook(undefined);
  };
  return [look, clearLook];
};
