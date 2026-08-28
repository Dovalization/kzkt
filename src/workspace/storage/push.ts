import { type RepositoryId, repositoryRoot } from "@/workspace/repository";
import { workspaceFilesystem } from "@/workspace/storage/filesystem";
import { git } from "@/workspace/storage/working-tree";

/**
 * What this branch owes the remote.
 *
 * **All that is left of a 219-line module, and the deletion is the phase.**
 * This used to answer with the commits themselves — each one's message, the
 * files it changed against its parent, the paths it deleted, and the remote sha
 * to build the first of them on — because pushing meant replaying commits one
 * REST write at a time and something had to assemble them. A packfile needs
 * none of that: `git.push` reads the objects itself. `docs/MILESTONE-39.5.md`
 *
 * What survives is the arithmetic, because a count on a button and a mark on a
 * log row are not things git offers.
 */

/**
 * Every commit the remote is known to hold, across all of its branches.
 *
 * **The union rather than one branch's tracking ref**, and the difference is a
 * behaviour the old substrate had to fake. A branch started here has no
 * upstream until it is pushed, so asking only for ITS ref would report a branch
 * identical to `main` as owing its entire history — which is why there used to
 * be an `inheritRemoteTracking` that copied a fork point onto a new branch so
 * its first push would be small. Git does not need telling: an object the
 * remote has on any branch is an object it has.
 *
 * Reachability, not ref equality, because that is what a push negotiates over.
 */
export const remoteHeldOids = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<Set<string>> => {
  const { listRefs, log } = await git();
  const at = { fs: workspaceFilesystem(workspaceId), dir: repositoryRoot(id) };

  const refs = await listRefs({ ...at, filepath: "refs/remotes/origin" }).catch(() => []);
  const histories = await Promise.all(
    refs.map(
      async (ref) => await log({ ...at, ref: `refs/remotes/origin/${ref}` }).catch(() => []),
    ),
  );

  return new Set(histories.flat().map((entry) => entry.oid));
};

/**
 * How many commits this branch has that the remote does not.
 *
 * **Counted against the objects rather than against a recorded boundary**,
 * which is the difference true shas make. The old version walked to a tracking
 * ref holding a LOCAL oid and had a third answer — `no-base`, for a boundary
 * that was no longer in the branch's history and so could not be used. There is
 * no such state now: a diverged branch simply answers with the commits that are
 * only here, which is both the true count and what a push would send.
 */
export const countUnpushed = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<number> => {
  const { log } = await git();

  const mine = await log({
    fs: workspaceFilesystem(workspaceId),
    dir: repositoryRoot(id),
    ref: branch,
  }).catch(() => []);
  if (mine.length === 0) return 0;

  const held = await remoteHeldOids(workspaceId, id);
  return mine.filter((entry) => !held.has(entry.oid)).length;
};
