import { AppFailure } from "@/shared/errors/app-failure";
import { toAppError } from "@/shared/errors/to-app-error";
import { createBranch, ensureOnBranch, readCurrentBranch } from "@/workspace/storage/refs";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";

import type { RepositoryProblem } from "./repository-snapshot";
import type { RepositoryId } from "@/workspace/repository";

/**
 * Putting a working copy on the branch its address named.
 *
 * **Lifted out of `repository-binding.ts` when that file needed room for
 * `drain`.** It runs once, when a binding opens a copy that already existed, and
 * it reads nothing the binding holds: the address and the copy answer it. What
 * it has to say comes back as a notice, and the binding publishes it.
 */

/** Where a copy was asked to be. */
export interface ArrivalTarget {
  workspaceId: string;
  repositoryId: RepositoryId;
  /** The branch the page's bytes came from. */
  openedAt: string;
  /** The branch the address named, when the Git provider did not have it. */
  unresolvedBranch: string | undefined;
}

/** What the bar has to say when the copy did not land where the address asked. */
export type ArrivalNotice = { unknownBranch: string } | { failure: RepositoryProblem };

/**
 * Put the working copy on the branch the address named.
 *
 * **A branch this copy already has** is checked out. **A branch it does not have** is created here and
 * given the bytes of the remote as a snapshot commit.
 *
 * **A dirty tree keeps its branch**, and says so rather than being silently obeyed. `ensureOnBranch`
 * refuses it because a checkout rewrites the files, and no address is worth discarding uncommitted
 * work for. But the URL then names a branch that the canvas is not on, which somebody has to be told.
 */
export const arriveAtBranch = async ({
  workspaceId,
  repositoryId,
  openedAt,
  unresolvedBranch,
}: ArrivalTarget): Promise<ArrivalNotice | undefined> => {
  /*
   * The address's branch, which is not always the seed's.
   *
   * `openedAt` is where the BYTES came from. When the address named a branch
   * the provider does not have, the page fell back to the default to have
   * something to seed with and passed the name through — and a branch made
   * here and never pushed is exactly that case while being a real place to
   * be. So this aims at what was asked for, and the working copy answers.
   */
  const wanted = unresolvedBranch ?? openedAt;
  const arrival = await ensureOnBranch(workspaceId, repositoryId, wanted);
  if (arrival === "moved" || arrival === "already") return undefined;

  if (arrival === "missing") {
    /*
     * Nothing has it. Creating it would invent a branch out of a typo, so
     * this reports instead and the canvas stays on the branch it seeded from
     * — except when the address never named one, where a missing `openedAt`
     * IS a branch this copy has not made yet and the seed is what fills it.
     */
    if (unresolvedBranch !== undefined) return { unknownBranch: wanted };

    await runInRepositoryTurn(workspaceId, repositoryId, () =>
      createBranch(workspaceId, repositoryId, openedAt),
    );
    return undefined;
  }

  const branch = await readCurrentBranch(workspaceId, repositoryId);
  return {
    failure: { step: "sync", error: toAppError(new AppFailure("uncommitted-changes", { branch })) },
  };
};
