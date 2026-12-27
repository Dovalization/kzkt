"use client";

import { useState } from "react";

import { type FailureTitle, showFailure } from "@/components/workspace/show-failure";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { removeClosedRepository } from "@/workspace/storage/workspace";

import type { RepositoryId } from "@/workspace/repository";

interface RepositoryRemoval {
  /** The repositories whose removal waits or runs. */
  removingIds: ReadonlySet<RepositoryId>;
  /** `title` is for a removal that did not work. */
  remove: (id: RepositoryId, title: FailureTitle) => void;
}

/** Removes a repository from a list, and offers to try again where that did not work. */
export const useRepositoryRemoval = (
  workspaceId: string,
  onRemoved: (id: RepositoryId) => void,
): RepositoryRemoval => {
  const [removingIds, setRemovingIds] = useState<ReadonlySet<RepositoryId>>(new Set());

  const remove = (id: RepositoryId, title: FailureTitle): void => {
    const tryAgain = () => {
      remove(id, title);
    };
    setRemovingIds((current) => new Set([...current, id]));
    void removeClosedRepository(workspaceId, id)
      .then(() => {
        onRemoved(id);
      })
      .catch((error: unknown) => {
        showFailure({
          title,
          error: readCaughtError(error),
          steps: { retry: { children: "Try again", onClick: tryAgain } },
        });
      })
      .finally(() => {
        setRemovingIds((current) => new Set([...current].filter((each) => each !== id)));
      });
  };

  return { removingIds, remove };
};
