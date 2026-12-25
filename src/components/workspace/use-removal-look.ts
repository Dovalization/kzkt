"use client";

import { useEffect, useState } from "react";

import { findRemovalBlocker, hasOwnWork } from "@/workspace/storage/workspace";

import type { WorkspaceRepository } from "@/workspace/workspace";

/** The lock of the other tab is free a moment after somebody comes back from closing it. */
const LOOK_AGAIN_MS = 1000;

export interface RemovalLook {
  /** Why it cannot be removed now. */
  blocker: string | undefined;
  /** Nothing else has some of the work in it, as far as anybody can say. */
  isOnlyCopy: boolean;
}

/** The removal looks for itself, and says what is wrong. Until then nobody can say what is lost. */
const FAILED_LOOK: RemovalLook = { blocker: undefined, isOnlyCopy: true };

interface RemovalQuestion {
  workspaceId: string;
  repository: WorkspaceRepository;
  /** False while nobody needs the answer. */
  isAsked: boolean;
}

const readRemovalLook = async (
  workspaceId: string,
  { repository: { id }, origin }: WorkspaceRepository,
): Promise<RemovalLook> => {
  const blocker = await findRemovalBlocker(workspaceId, id);
  // With no remote this is the only copy, whatever is in it.
  const isOnlyCopy = origin === undefined || (await hasOwnWork(workspaceId, id));
  return { blocker: blocker?.message, isOnlyCopy };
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
      const found = await readRemovalLook(workspaceId, repository).catch(() => FAILED_LOOK);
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
