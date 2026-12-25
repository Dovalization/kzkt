import "client-only";

import { waitForPendingWrites } from "@/shared/infra/unload-warning";
import { isLocalRepositoryId, type RepositoryId } from "@/workspace/repository";

/** The file of a design in this browser. */
export interface DesignPlace {
  workspaceId: string;
  /** Left out for a design with no remote, whose name is the only one of its store. */
  repositoryId?: RepositoryId | undefined;
  designPath: string;
}

/**
 * The name of the lock of a design. It has no branch, because one browser has one working copy of a
 * repository, and that is on one branch.
 */
export const toDesignLockName = ({
  workspaceId,
  repositoryId,
  designPath,
}: DesignPlace): string => {
  const repository =
    repositoryId === undefined || isLocalRepositoryId(repositoryId) ? "" : repositoryId;
  return `kzkt:design:${workspaceId}/${repository}/${designPath}`;
};

/** A last edit that never lands must not keep somebody waiting for ever. */
const LONGEST_SAVE_MS = 10_000;

const waitAtMost = async (work: Promise<unknown>, limitMs: number): Promise<void> => {
  const limit: { timer?: ReturnType<typeof setTimeout> } = {};
  const isOver = new Promise<void>((resolve) => {
    limit.timer = setTimeout(resolve, limitMs);
  });
  await Promise.race([work, isOver]);
  clearTimeout(limit.timer);
};

export interface OpenDesign {
  designPath: string;
  /** No page has it open, and the last edit that this tab made to it is not on disk. */
  isStillSaving: boolean;
}

/**
 * The designs in this place that a tab has open. This tab lets go of a design only when its last
 * edit is on disk, so one whose page has gone is waited for, unless `isWaiting` is false.
 */
export const listOpenDesigns = async (
  place: Omit<DesignPlace, "designPath">,
  { isWaiting }: { isWaiting: boolean },
): Promise<OpenDesign[]> => {
  // jsdom and some older browsers have no `navigator.locks`, whatever the DOM types say.
  const locks = "locks" in navigator ? navigator.locks : undefined;
  if (locks === undefined) return [];

  const prefix = toDesignLockName({ ...place, designPath: "" });
  const leaving = [...lettingGo].filter(([name]) => name.startsWith(prefix));
  if (isWaiting && leaving.length > 0) {
    await waitAtMost(Promise.all(leaving.map(([, landed]) => landed)), LONGEST_SAVE_MS);
  }

  const { held = [] } = await locks.query();
  return held.flatMap(({ name = "" }) =>
    name.startsWith(prefix)
      ? [{ designPath: name.slice(prefix.length), isStillSaving: lettingGo.has(name) }]
      : [],
  );
};

/** Every visitor and account of a browser shares the attempts. */
export const toAttemptLockName = (scenarioId: string): string => `kzkt:attempt:${scenarioId}`;

type Release = () => void;

/** Holds a lock until the answer is called. `undefined` where `ifAvailable` found it taken. */
const requestLock = (
  locks: LockManager,
  name: string,
  options: LockOptions,
): Promise<Release | undefined> =>
  new Promise((resolve, reject) => {
    const holding = locks.request(name, options, (lock) => {
      if (lock === null) {
        resolve(undefined);
        return undefined;
      }
      return new Promise<void>((release) => {
        resolve(release);
      });
    });
    holding.catch(reject);
  });

const isPageVisible = (): boolean => document.visibilityState === "visible";

const waitForVisiblePage = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (isPageVisible() || signal.aborted) {
      resolve();
      return;
    }
    const listening = new AbortController();
    const handleChange = () => {
      if (!isPageVisible() && !signal.aborted) return;
      listening.abort();
      resolve();
    };
    document.addEventListener("visibilitychange", handleChange, { signal: listening.signal });
    signal.addEventListener("abort", handleChange, { signal: listening.signal });
  });

/**
 * Waits for a lock while somebody looks at this page. A page in the background does not wait: the tab
 * that has the design lets go of it for a moment when it is reloaded, and must get it back.
 */
const waitForLock = async (
  locks: LockManager,
  name: string,
  signal: AbortSignal,
): Promise<Release | undefined> => {
  await waitForVisiblePage(signal);
  if (signal.aborted) return undefined;

  const waiting = new AbortController();
  const listening = new AbortController();
  const stopWaiting = () => {
    if (!isPageVisible() || signal.aborted) waiting.abort();
  };
  document.addEventListener("visibilitychange", stopWaiting, { signal: listening.signal });
  signal.addEventListener("abort", stopWaiting, { signal: listening.signal });
  try {
    return await requestLock(locks, name, { signal: waiting.signal });
  } catch (error) {
    if (!waiting.signal.aborted) throw error;
    return await waitForLock(locks, name, signal);
  } finally {
    listening.abort();
  }
};

/** Locks that this tab lets go of when its last writes are on disk. They are not of another tab. */
const lettingGo = new Map<string, Promise<void>>();

export interface NextTurn {
  /** The files are there. The old name is free. */
  keep: () => void;
  /** The files stayed. The new name is free. */
  release: () => void;
}

export interface DesignTurn {
  /** Resolves when this tab has the design: true, or false where `signal` ended it. */
  take: (name: string, waiting: { signal: AbortSignal; onWaiting: () => void }) => Promise<boolean>;
  /**
   * Takes the name that the design is about to get, before its files move. `taken` where another tab
   * has a design of that name: both would write to one file.
   */
  takeNext: (name: string) => Promise<NextTurn | "taken">;
  /** Work that has to end before another tab gets the design. */
  keepUntil: (work: Promise<unknown>) => void;
  /** Lets go of the design when the last write is on disk. A `take` of the same name takes it back. */
  release: () => void;
}

/**
 * The turn of this tab with a design. A design is open in one tab at a time, because each tab writes
 * the whole file, and the later one would write over the edits of the other.
 *
 * A browser with no Web Locks opens a design in each tab, as before.
 */
export const createDesignTurn = (): DesignTurn => {
  // jsdom and some older browsers have no `navigator.locks`, whatever the DOM types say.
  const locks = "locks" in navigator ? navigator.locks : undefined;
  const state: {
    held: { name: string; release: Release } | undefined;
    work: Promise<unknown>[];
    isLeaving: boolean;
  } = { held: undefined, work: [], isLeaving: false };

  const keep = (name: string, release: Release) => {
    const before = state.held;
    state.held = { name, release };
    before?.release();
  };

  return {
    take: async (name, { signal, onWaiting }) => {
      state.isLeaving = false;
      if (locks === undefined || state.held?.name === name) return true;

      await lettingGo.get(name);
      if (signal.aborted) return false;
      const release =
        (await requestLock(locks, name, { ifAvailable: true })) ??
        (await (async () => {
          onWaiting();
          return await waitForLock(locks, name, signal);
        })());
      if (release === undefined) return false;
      if (signal.aborted) {
        release();
        return false;
      }
      keep(name, release);
      return true;
    },

    takeNext: async (name) => {
      const isOtherName = state.held !== undefined && state.held.name !== name;
      if (locks === undefined || !isOtherName) {
        return { keep: () => undefined, release: () => undefined };
      }
      const release = await requestLock(locks, name, { ifAvailable: true });
      if (release === undefined) return "taken";
      return {
        keep: () => {
          keep(name, release);
        },
        release,
      };
    },

    keepUntil: (work) => {
      state.work.push(work);
    },

    release: () => {
      state.isLeaving = true;
      const { held } = state;
      if (held === undefined) return;

      const releaseLater = async () => {
        // The page goes from the outside in, so its work is announced after this call.
        await Promise.resolve();
        if (!state.isLeaving) return;
        await Promise.allSettled(state.work.splice(0));
        await waitForPendingWrites();
        if (!state.isLeaving) return;
        // Not `held`: a move that ended meanwhile gave the design another name.
        const last = state.held;
        state.held = undefined;
        last?.release();
      };
      const leaving = releaseLater().finally(() => {
        if (lettingGo.get(held.name) === leaving) lettingGo.delete(held.name);
      });
      lettingGo.set(held.name, leaving);
    },
  };
};
