import { type RepositoryId, type RepositoryOrigin, toRepositoryId } from "@/workspace/repository";
import { readCurrentBranch } from "@/workspace/storage/branches";
import { readUnpushed } from "@/workspace/storage/push";
import { markPushed, recordOrigin } from "@/workspace/storage/working-copy";
import { renameRepository } from "@/workspace/storage/workspace";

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
  repositoryId: RepositoryId;
  /** `false` when a working copy of that repository was already here. */
  moved: boolean;
}

/**
 * Record that this repository now has a remote, and that the remote has it.
 *
 * The rename is last and its failure is not fatal: the commits are on the
 * provider by the time this runs, and a copy left under its old directory is
 * findable, current, and pushed — just not where the design route will look.
 * Reporting that is better than undoing a push to tidy a directory name.
 */
export const recordPublication = async (
  workspaceId: string,
  id: RepositoryId,
  publication: Publication,
  landed: { localOid: string; sha: string },
): Promise<Published> => {
  await recordOrigin(workspaceId, id, publication.origin);
  await markPushed(workspaceId, id, publication.branch, landed.localOid, landed.sha);

  const settled = toRepositoryId(publication.origin);
  const renamed = await renameRepository(workspaceId, id, settled);

  return renamed === "occupied"
    ? { repositoryId: id, moved: false }
    : { repositoryId: settled, moved: true };
};
