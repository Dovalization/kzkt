"use client";

import { useEffect, useState } from "react";

import { readRecentDesigns } from "@/workspace/storage/recent";
import { readRepositories } from "@/workspace/storage/workspace";
import { subscribeToWorkspaceChanged } from "@/workspace/storage/workspace-changed";

import type { LocalStore } from "@/workspace/local-store";
import type { WorkspaceRepository } from "@/workspace/workspace";

/** A design, resolved against the workspace of the store that holds it. */
export interface OpenedDesign {
  store: LocalStore;
  repository: WorkspaceRepository;
  design: string;
  openedAtMs: number;
}

/** One design among the opened ones, across stores. */
export const toOpenedKey = (opened: OpenedDesign): string =>
  `${opened.store.workspaceId}:${opened.repository.repository.id}:${opened.design}`;

export type RecentListing = { kind: "reading" } | { kind: "read"; designs: OpenedDesign[] };

/**
 * Every design that a store holds, for a browser whose history of opens names none: another account
 * used it, or a preference was cleared. They have no time of an open.
 */
const readHeld = async (store: LocalStore): Promise<OpenedDesign[]> =>
  (await readRepositories(store.workspaceId))
    .filter((repository) => repository.isReadable)
    .flatMap((repository) =>
      repository.designs.map((design) => ({ store, repository, design, openedAtMs: 0 })),
    );

/** A store's last opens whose design is still in its workspace. */
const readOpened = async (store: LocalStore, count: number): Promise<OpenedDesign[]> => {
  const held = await readRepositories(store.workspaceId);
  const byId = new Map(held.map((each) => [each.repository.id, each]));

  return readRecentDesigns(store.workspaceId, count)
    .map((entry) => {
      const repository = byId.get(entry.repositoryId);
      // Still listed as a design of that repository, rather than trusted:
      // a working copy can lose a file without the history hearing.
      return repository?.isReadable && repository.designs.includes(entry.design)
        ? { store, repository, design: entry.design, openedAtMs: entry.openedAtMs }
        : undefined;
    })
    .filter((each) => each !== undefined);
};

/**
 * The designs most recently opened in these stores, newest first across all of them. Where no open
 * names a design that is there, the designs that the stores hold.
 *
 * Reads the disk after mount, so the first listing is `reading` on the server and in the first
 * paint. It reads again whenever the workspace changes.
 */
export const useRecentDesigns = (stores: LocalStore[], count: number): RecentListing => {
  const [listing, setListing] = useState<RecentListing>({ kind: "reading" });

  useEffect(() => {
    const mounted = { isCurrent: true };

    const listDesigns = async (): Promise<OpenedDesign[]> => {
      const perStore = await Promise.all(
        stores.map((store) => readOpened(store, count).catch(() => [])),
      );
      const opened = perStore.flat().sort((a, b) => b.openedAtMs - a.openedAtMs);
      if (opened.length > 0) return opened.slice(0, count);

      const held = await Promise.all(stores.map((store) => readHeld(store).catch(() => [])));
      return held.flat().slice(0, count);
    };
    const read = () => {
      void listDesigns().then((designs) => {
        if (mounted.isCurrent) setListing({ kind: "read", designs });
      });
    };

    read();
    const unsubscribe = subscribeToWorkspaceChanged(read);
    return () => {
      mounted.isCurrent = false;
      unsubscribe();
    };
  }, [stores, count]);

  return listing;
};
