import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";

import { openWorkingCopy } from "@/workspace/storage/working-copy";
import { writeFile } from "@/workspace/storage/working-tree";

import type { RepositoryHome } from "@/app/scenes";
import type { DesignStore } from "kzkt/design/store";

/**
 * Edits, into the working tree, as they happen.
 *
 * **This is what "save" means once there is a disk, and it has no timer.**
 * Phase 31 had to commit in order to make work durable, so saving cost three
 * API requests and had to be rationed — thirty seconds, a floor, and an
 * arithmetic of content-generating requests per hour. A local write costs
 * nothing and is not rationed. `docs/MILESTONE-32.md`
 *
 * Subscribed to the store rather than driven by a render, the same way
 * `startAutosave` is and for the same reason: whether work is durable must not
 * depend on a component happening to re-render.
 */

/** The id a design's working copy lives under, stable across reloads. */
export const repositoryIdFor = (home: RepositoryHome): string =>
  `${home.gitProvider}-${home.host}-${home.projectPath}`.replace(/[^a-z0-9-]+/gi, "-");

/**
 * One workspace per signed-in person, so two accounts on one browser do not
 * share a disk.
 */
export const workspaceIdFor = (userId: string): string => userId.replace(/[^a-z0-9-]+/gi, "-");

export interface WorkingTree {
  stop(): void;
  /** Resolves once the working copy exists and the first write has landed. */
  ready: Promise<void>;
}

/**
 * Open this design's working copy and keep it current.
 *
 * **Writes are chained rather than fired.** Two edits in flight at once could
 * land in either order, and the loser would be the file left on disk — a
 * last-write-wins race where the "last" write is whichever IndexedDB
 * transaction finished second. Serialising them makes the file always the most
 * recent state the store was in.
 */
export const startWorkingTree = (
  store: DesignStore,
  home: RepositoryHome,
  workspaceId: string,
  onError: (reason: string) => void,
): WorkingTree => {
  const repositoryId = repositoryIdFor(home);

  const textOf = (): string => {
    const { design, workload } = store.getState();
    return toDesignText(toDesignDocument(design, workload));
  };

  /*
   * The write queue, held in a const-owned object because it genuinely is
   * mutable state that outlives any render: each write chains onto the last.
   */
  const queue = { tail: Promise.resolve() };

  const enqueue = (work: () => Promise<void>): Promise<void> => {
    queue.tail = queue.tail.then(work).catch((error: unknown) => {
      onError(error instanceof Error ? error.message : String(error));
    });
    return queue.tail;
  };

  const ready = enqueue(async () => {
    await openWorkingCopy(workspaceId, repositoryId, home.branch, [
      { path: home.designPath, text: home.text },
    ]);
    // The store may already differ from what the remote had — a refresh that
    // rebased, or a scene seeded from somewhere else — so the first write is
    // unconditional rather than skipped as redundant.
    await writeFile(workspaceId, repositoryId, home.designPath, textOf());
  });

  const unsubscribe = store.subscribe((state, previous) => {
    if (state.design === previous.design && state.workload === previous.workload) return;
    void enqueue(async () => {
      await writeFile(workspaceId, repositoryId, home.designPath, textOf());
    });
  });

  return { stop: unsubscribe, ready };
};
