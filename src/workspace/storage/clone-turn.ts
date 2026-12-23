import "client-only";

import type { RepositoryId } from "@/workspace/repository";

/**
 * Runs `work` when nobody else clones this working copy, in this tab or in another tab of the
 * browser. Two clones into one directory damage each other: the checkout of the later one can remove
 * a file that was written in between, and a clone that fails removes the whole history.
 */
export const runInCloneTurn = async <T>(
  workspaceId: string,
  repositoryId: RepositoryId,
  work: () => Promise<T>,
): Promise<T> => {
  // jsdom and some older browsers have no `navigator.locks`, whatever the DOM types say.
  const locks = "locks" in navigator ? navigator.locks : undefined;
  if (locks === undefined) return await work();

  return await locks.request(`kzkt:clone:${workspaceId}/${repositoryId}`, work);
};
