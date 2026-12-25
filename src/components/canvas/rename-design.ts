"use client";

import { toDesignName, toDesignPath } from "kzkt/design/format/discover";

import { buildDesignFile } from "@/components/canvas/design-file";
import {
  type BoundRepository,
  useDesignStore,
  useRepositoryBinding,
} from "@/components/canvas/design-provider";
import { toMoveError } from "@/components/canvas/move-error";
import { toFileName } from "@/git-provider/design-path";
import { moveRememberedBranch } from "@/workspace/storage/last-branch";
import { renameRecent } from "@/workspace/storage/recent";
import { moveFile } from "@/workspace/storage/working-tree";
import { findDesignRepository } from "@/workspace/storage/workspace";

import type { RepositoryHome } from "@/app/scenes";
import type { AppError } from "@/shared/errors/app-error";

export type RenameResult =
  | { kind: "renamed"; address: string }
  | { kind: "retitled" }
  /** A fault of the title, which another title clears. */
  | { kind: "title-taken"; reason: string }
  | { kind: "failed"; error: AppError };

const LOCAL_DESIGN_ADDRESS = /^\/designs\/local\/[^/]+\/[^/]+$/;

/** The same address with `to` as its last segment, when the address names the design `from`. */
const toRenamedAddress = (pathname: string, from: string, to: string): string | undefined => {
  if (!LOCAL_DESIGN_ADDRESS.test(pathname)) return undefined;
  const cut = pathname.lastIndexOf("/");
  if (decodeURIComponent(pathname.slice(cut + 1)) !== from) return undefined;
  return `${pathname.slice(0, cut + 1)}${encodeURIComponent(to)}`;
};

interface LocalRename {
  repository: BoundRepository;
  home: RepositoryHome;
  from: string;
  to: string;
  address: string;
}

/** What a rename moves, for a design in this browser with no remote, at its own address. */
const findLocalRename = (
  repository: BoundRepository | null,
  title: string,
): LocalRename | undefined => {
  if (repository === null || repository.home.remote !== undefined) return undefined;
  const from = toDesignName(repository.home.designPath);
  if (from.includes("/")) return undefined;

  const to = toFileName(title);
  const address = toRenamedAddress(window.location.pathname, from, to);
  return address === undefined
    ? undefined
    : { repository, home: repository.home, from, to, address };
};

/**
 * Renames the design on the board. A design in this browser with no remote changes its title, its file
 * and its address together, with no reload. Any other design changes its title only.
 */
export const useRenameDesign = (): ((title: string) => Promise<RenameResult>) => {
  const store = useDesignStore();
  const repository = useRepositoryBinding();

  return async (title) => {
    const setTitle = (next: string) => {
      store
        .getState()
        .dispatch({ op: "setTitle", title: next }, "renamed design", { skipUndo: true });
    };
    const previousTitle = store.getState().design.title;
    const rename = findLocalRename(repository, title);
    if (rename === undefined || rename.from === rename.to) {
      setTitle(title);
      return { kind: "retitled" };
    }
    const { home, from, to, address } = rename;

    if ((await findDesignRepository(home.workspaceId, to)) !== undefined) {
      return {
        kind: "title-taken",
        reason: `There is already a design called ${to} here. Give this one another title.`,
      };
    }

    // Inside the move rather than before it: the move first waits out the writes queued for the old
    // home, and the first of them, on a design opened a moment ago, loads the file into the store.
    const toPath = toDesignPath(to);
    const moveFiles = async (fromHome: RepositoryHome) => {
      setTitle(title);
      const { design, workload } = store.getState();
      const { workspaceId, repositoryId } = fromHome;
      await moveFile(workspaceId, repositoryId, {
        from: fromHome.designPath,
        to: toPath,
        text: buildDesignFile(design, workload),
      });
      renameRecent(workspaceId, repositoryId, { from, to });
      moveRememberedBranch(
        { workspaceId, repositoryId, designPath: fromHome.designPath },
        { workspaceId, repositoryId, designPath: toPath },
      );
      window.history.replaceState(null, "", `${address}${window.location.search}`);
    };
    const outcome = await rename.repository.moveToStore("rename", {
      findTarget: (fromHome) => ({ ...fromHome, designPath: toPath }),
      moveFiles,
    });

    if (outcome.kind === "moved") return { kind: "renamed", address };
    if (store.getState().design.title !== previousTitle) setTitle(previousTitle);
    return { kind: "failed", error: toMoveError(outcome) };
  };
};
