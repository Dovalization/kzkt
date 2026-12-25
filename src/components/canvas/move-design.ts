"use client";

import { toDesignName } from "kzkt/design/format/discover";

import { sceneHref } from "@/app/scenes";
import { buildDesignFile } from "@/components/canvas/design-file";
import { useDesignStore, useRepositoryBinding } from "@/components/canvas/design-provider";
import { toMoveError } from "@/components/canvas/move-error";
import { toAppError } from "@/shared/errors/to-app-error";
import { moveRememberedBranch } from "@/workspace/storage/last-branch";
import { removeRecentDesigns, writeRecentDesign } from "@/workspace/storage/recent";
import { writeFile } from "@/workspace/storage/working-tree";
import { copyRepository, removeRepository } from "@/workspace/storage/workspace";

import type { RepositoryHome } from "@/app/scenes";
import type { AppError } from "@/shared/errors/app-error";
import type { LocalStore } from "@/workspace/local-store";

export type StoreChange = "copy" | "move";

export type StoreChangeOutcome =
  | { kind: "copied"; address: string }
  | { kind: "moved"; address: string; isSourceKept: boolean }
  | { kind: "failed"; error: AppError };

/**
 * Copies or moves the design on the board, with its repository and history, to another store of
 * this browser, such as from "Shared in this browser" to "My local designs".
 *
 * A copy leaves the board where it is, and gives the copy's address. A move takes the board to the
 * new store with no reload, and forgets the source only after the copy read back. A source that
 * does not go is kept, and the outcome says so: the design is then in both stores.
 */
export const useChangeDesignStore = (): ((
  to: LocalStore,
  change: StoreChange,
) => Promise<StoreChangeOutcome>) => {
  const store = useDesignStore();
  const repository = useRepositoryBinding();

  return async (to, change) => {
    if (repository === null || repository.home.remote !== undefined) {
      const hasRemote = new Error("Only a design in this browser with no remote moves here.");
      return { kind: "failed", error: toAppError(hasRemote) };
    }
    const { home } = repository;
    if (home.workspaceId === to.workspaceId) {
      const isThere = new Error("This design is in that store already.");
      return { kind: "failed", error: toAppError(isThere) };
    }
    // Read from the home that the move is given, which a rename just before may have changed.
    const moved = { isSourceKept: false, address: "" };

    const moveFiles = async (from: RepositoryHome) => {
      const { workspaceId, repositoryId, designPath } = from;
      const name = toDesignName(designPath);
      const address = sceneHref.localDesign(to.addressSegment, name);
      moved.address = address;
      await copyRepository({
        fromWorkspaceId: workspaceId,
        toWorkspaceId: to.workspaceId,
        id: repositoryId,
      });
      const { design, workload } = store.getState();
      await writeFile(to.workspaceId, repositoryId, designPath, buildDesignFile(design, workload));
      writeRecentDesign(to.workspaceId, repositoryId, name, Date.now());
      if (change === "copy") return;

      moveRememberedBranch(
        { workspaceId, repositoryId, designPath },
        { workspaceId: to.workspaceId, repositoryId, designPath },
      );
      window.history.replaceState(null, "", `${address}${window.location.search}`);
      moved.isSourceKept = !(await removeRepository(workspaceId, repositoryId));
      if (!moved.isSourceKept) removeRecentDesigns(workspaceId, repositoryId);
    };
    const outcome = await repository.moveToStore(change, {
      findTarget: (from) => (change === "copy" ? from : { ...from, workspaceId: to.workspaceId }),
      moveFiles,
    });

    if (outcome.kind !== "moved") return { kind: "failed", error: toMoveError(outcome) };
    return change === "copy"
      ? { kind: "copied", address: moved.address }
      : { kind: "moved", address: moved.address, isSourceKept: moved.isSourceKept };
  };
};
