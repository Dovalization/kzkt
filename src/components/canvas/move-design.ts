"use client";

import { toDesignName } from "kzkt/design/format/discover";

import { sceneHref } from "@/app/scenes";
import { buildDesignFile } from "@/components/canvas/design-file";
import { useDesignStore, useRepositoryBinding } from "@/components/canvas/design-provider";
import { moveRememberedBranch } from "@/workspace/storage/last-branch";
import { removeRecentDesigns, writeRecentDesign } from "@/workspace/storage/recent";
import { writeFile } from "@/workspace/storage/working-tree";
import { copyRepository, removeRepository } from "@/workspace/storage/workspace";

import type { LocalStore } from "@/workspace/local-store";

export type StoreChange = "copy" | "move";

export type StoreChangeOutcome =
  | { kind: "copied"; address: string }
  | { kind: "moved"; address: string; isSourceKept: boolean }
  | { kind: "refused"; reason: string };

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
      return {
        kind: "refused",
        reason: "Only a design in this browser with no remote moves here.",
      };
    }
    const { home } = repository;
    if (home.workspaceId === to.workspaceId) {
      return { kind: "refused", reason: "This design is in that store already." };
    }
    // Read from the home that the move is given, which a rename just before may have changed.
    const moved = { isSourceKept: false, address: "" };

    const outcome = await repository.moveToStore(change, async (from) => {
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
      if (change === "copy") return from;

      moveRememberedBranch(
        { workspaceId, repositoryId, designPath },
        { workspaceId: to.workspaceId, repositoryId, designPath },
      );
      window.history.replaceState(null, "", `${address}${window.location.search}`);
      moved.isSourceKept = !(await removeRepository(workspaceId, repositoryId));
      if (!moved.isSourceKept) removeRecentDesigns(workspaceId, repositoryId);
      return { ...from, workspaceId: to.workspaceId };
    });

    if (outcome.kind === "failed") return { kind: "refused", reason: outcome.reason };
    if (outcome.kind === "held") {
      return {
        kind: "refused",
        reason: "Another change to where this design is kept is not finished. Try again.",
      };
    }
    return change === "copy"
      ? { kind: "copied", address: moved.address }
      : { kind: "moved", address: moved.address, isSourceKept: moved.isSourceKept };
  };
};
