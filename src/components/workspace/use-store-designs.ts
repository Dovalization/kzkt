"use client";

import { useEffect, useState } from "react";

import { toDesignPath } from "kzkt/design/format/discover";
import { tryParseDesignText } from "kzkt/design/format/text";

import { isLeavingAfterSignOut } from "@/components/auth/open-home-after-sign-out";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { readLog } from "@/workspace/storage/history";
import { readFile } from "@/workspace/storage/working-tree";
import { readRepositories } from "@/workspace/storage/workspace";
import { subscribeToWorkspaceChanged } from "@/workspace/storage/workspace-changed";

import type { AppError } from "@/shared/errors/app-error";
import type { WorkspaceRepository } from "@/workspace/workspace";

/** A design in a store, or a repository whose files are sealed with another key. */
export type StoreDesignRow =
  | {
      kind: "design";
      repository: WorkspaceRepository;
      design: string;
      /** The title the file gives, or the design's name when it gives none or cannot be read. */
      title: string;
      /** Absent when the file cannot be read. */
      nodeCount: number | undefined;
      /** The repository's last commit. Absent before the first one. */
      editedAtMs: number | undefined;
    }
  | { kind: "sealed"; repository: WorkspaceRepository };

/** What the read produced, or that it has not finished. */
export type StoreDesigns =
  | { kind: "reading" }
  | { kind: "read"; rows: StoreDesignRow[]; readAtMs: number }
  | { kind: "failed"; error: AppError };

const readDesignRow = async (
  workspaceId: string,
  repository: WorkspaceRepository,
  design: string,
  editedAtMs: number | undefined,
): Promise<StoreDesignRow> => {
  const designPath = toDesignPath(design);
  const text = await readFile(workspaceId, repository.repository.id, designPath).catch(
    () => undefined,
  );
  const parsed = text === undefined ? undefined : tryParseDesignText(text);
  const document = parsed?.kind === "parsed" ? parsed.document : undefined;
  const fileTitle = document?.title.trim() ?? "";
  const nodeCount = document === undefined ? undefined : Object.keys(document.nodes).length;

  return {
    kind: "design",
    repository,
    design,
    title: fileTitle === "" ? design : fileTitle,
    nodeCount,
    editedAtMs,
  };
};

const readRepositoryRows = async (
  workspaceId: string,
  repository: WorkspaceRepository,
): Promise<StoreDesignRow[]> => {
  if (!repository.isReadable) return [{ kind: "sealed", repository }];

  const [lastCommit] = await readLog(workspaceId, repository.repository.id, 1);
  return await Promise.all(
    repository.designs.map((design) =>
      readDesignRow(workspaceId, repository, design, lastCommit?.authoredAtMs),
    ),
  );
};

const toRowTitle = (row: StoreDesignRow): string =>
  row.kind === "design" ? row.title : row.repository.repository.name;

const toEditedAtMs = (row: StoreDesignRow): number =>
  row.kind === "design" ? (row.editedAtMs ?? 0) : 0;

/** Newest first. A row with no edit time goes last, and a tie goes by title. */
const compareRows = (first: StoreDesignRow, second: StoreDesignRow): number =>
  toEditedAtMs(second) - toEditedAtMs(first) || toRowTitle(first).localeCompare(toRowTitle(second));

/**
 * Every design a store holds that lives only in this browser.
 *
 * A repository with a remote is listed under its host.
 */
export const readStoreDesigns = async (workspaceId: string): Promise<StoreDesignRow[]> => {
  const repositories = await readRepositories(workspaceId);
  const local = repositories.filter(({ origin }) => origin === undefined);
  const rows = await Promise.all(local.map((each) => readRepositoryRows(workspaceId, each)));
  return rows.flat().sort(compareRows);
};

/** `readStoreDesigns`, read again each time the workspace changes. */
export const useStoreDesigns = (workspaceId: string): StoreDesigns => {
  const [listing, setListing] = useState<StoreDesigns>({ kind: "reading" });

  useEffect(() => {
    // The read is async, and the component can unmount before it lands.
    const mounted = { isCurrent: true };
    const read = () => {
      void readStoreDesigns(workspaceId)
        .then((rows) => ({ kind: "read" as const, rows, readAtMs: Date.now() }))
        .catch((error: unknown) => {
          // A sign-out takes the key from a read that is under way. The page leaves, so the
          // failure has no reader.
          if (isLeavingAfterSignOut()) return undefined;
          return { kind: "failed" as const, error: readCaughtError(error) };
        })
        .then((next) => {
          if (next !== undefined && mounted.isCurrent) setListing(next);
        });
    };

    read();
    const unsubscribe = subscribeToWorkspaceChanged(read);
    return () => {
      mounted.isCurrent = false;
      unsubscribe();
    };
  }, [workspaceId]);

  return listing;
};
