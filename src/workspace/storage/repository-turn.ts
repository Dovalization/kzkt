import "client-only";

import type { RepositoryId } from "@/workspace/repository";

/** A browser can put a tab to sleep in the middle of a step, and nobody waits for ever for that one. */
const LONGEST_WAIT_MS = 10_000;

/** The last step of each repository in this tab, for a browser with no Web Locks. */
const lastSteps = new Map<string, Promise<unknown>>();

const runAfterLastStep = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
  const step = (lastSteps.get(name) ?? Promise.resolve()).then(work, work);
  lastSteps.set(name, step);
  try {
    return await step;
  } finally {
    if (lastSteps.get(name) === step) lastSteps.delete(name);
  }
};

/**
 * Runs `work` when no other tab moves a branch of this repository or writes over its files. Without
 * it a commit can take its files from one commit and its parent from the next, and put an old text
 * of another design into the newest version.
 *
 * `work` starts no other step in a turn, because it would wait for itself. Nothing in it waits for
 * the network. A tab that waited too long starts all the same, so each step still reads for itself
 * where the branch is.
 */
export const runInRepositoryTurn = async <T>(
  workspaceId: string,
  repositoryId: RepositoryId,
  work: () => Promise<T>,
): Promise<T> => {
  const name = `kzkt:repository:${workspaceId}/${repositoryId}`;
  // jsdom and some older browsers have no `navigator.locks`, whatever the DOM types say.
  const locks = "locks" in navigator ? navigator.locks : undefined;
  if (locks === undefined) return await runAfterLastStep(name, work);

  const waiting = new AbortController();
  const timer = setTimeout(() => {
    waiting.abort();
  }, LONGEST_WAIT_MS);
  const started = { hasTurn: false };
  try {
    return await locks.request(name, { signal: waiting.signal }, async () => {
      started.hasTurn = true;
      clearTimeout(timer);
      return await work();
    });
  } catch (error) {
    if (started.hasTurn || !waiting.signal.aborted) throw error;
    return await runAfterLastStep(name, work);
  } finally {
    clearTimeout(timer);
  }
};
