import { type RepositoryId, type RepositoryOrigin } from "@/workspace/repository";
import { readCurrentBranch } from "@/workspace/storage/branches";
import { readUnpushed } from "@/workspace/storage/push";
import { markPushed, recordOrigin } from "@/workspace/storage/working-copy";
import { forgetRepository } from "@/workspace/storage/workspace";

import type { PendingCommit } from "@/workspace/storage/push";

/**
 * Giving a repository with no remote somewhere to go.
 *
 * **Publishing is a push, and that is the claim worth proving.** There is no
 * separate upload path: the repository gets an origin, and then every commit in
 * it replays through the provider port under the message it was written with —
 * the same loop `docs/MILESTONE-33.md` built for the ordinary case. If a local
 * design with eleven commits arrives as eleven commits on GitHub, replay works.
 *
 * **The client half only.** Talking to a provider needs a credential, which
 * lives on the server; this prepares what to send and records what came back.
 */

/** What is about to travel, and where it is going. */
export interface Publication {
  origin: RepositoryOrigin;
  branch: string;
  commits: PendingCommit[];
}

/**
 * Everything this repository would send, or why it would send nothing.
 *
 * Read before the origin is recorded, deliberately: a repository with no remote
 * has no tracking pair, which is what makes `readUnpushed` answer with its whole
 * history. Recording the origin first would not change that — the pair is
 * written by a push, not by an address — but reading first keeps the order
 * honest, since nothing has been decided until the provider agrees.
 */
export const readPublication = async (
  workspaceId: string,
  id: RepositoryId,
  origin: RepositoryOrigin,
  branch: string,
): Promise<Publication | undefined> => {
  const current = (await readCurrentBranch(workspaceId, id)) ?? branch;
  const work = await readUnpushed(workspaceId, id, current);
  if (work.kind !== "pending") return undefined;

  return { origin, branch: current, commits: work.commits };
};

export interface Published {
  /** Whether the local copy was taken out of this browser. */
  discarded: boolean;
}

/**
 * Let go of the local repository, now that the remote has its history.
 *
 * **A repository holds MANY designs, and that is what makes discarding right.**
 * The first version renamed the directory to the one the address maps to, so
 * the local copy became "the working copy of acme/platform" — with one design
 * in it. Every other design that repository holds would have been missing from
 * a copy claiming to be it, and where somebody already HAD a copy the rename
 * refused and left two working copies of one repository side by side.
 *
 * Neither is what publishing means. The commits are on the remote by the time
 * this runs, so the design is now an ordinary design in an ordinary repository,
 * and the working copy for that repository is built the way every other one is:
 * from the remote, when it is opened. The scratch repository was the means, and
 * it has served its purpose.
 *
 * **Nothing is lost.** The local shas differ from the replayed ones and nothing
 * compares them; the messages and the content are what travelled, and they are
 * on the provider.
 *
 * **Only when everything landed.** A partial push leaves commits that exist
 * here and nowhere else, and discarding then would delete them — so the copy
 * stays, with its remote recorded, and an ordinary push sends the rest.
 */
export const recordPublication = async (
  workspaceId: string,
  id: RepositoryId,
  publication: Publication,
  landed: { localOid: string; sha: string },
  isComplete: boolean,
): Promise<Published> => {
  await recordOrigin(workspaceId, id, publication.origin);
  await markPushed(workspaceId, id, publication.branch, landed.localOid, landed.sha);

  if (!isComplete) return { discarded: false };

  await forgetRepository(workspaceId, id);
  return { discarded: true };
};
