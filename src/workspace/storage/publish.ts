import { type RepositoryId, type RepositoryOrigin } from "@/workspace/repository";
import { readCurrentBranch } from "@/workspace/storage/branches";
import { pushBranch } from "@/workspace/storage/remote";
import { recordOrigin } from "@/workspace/storage/working-copy";
import { forgetRepository } from "@/workspace/storage/workspace";

/**
 * Giving a repository with no remote somewhere to go.
 *
 * **Publishing is a push, and that stayed true while everything under it
 * changed.** It used to mean replaying every commit through the provider port
 * one REST write at a time, under the message each was written with, so this
 * module read the whole history out and handed it over as data. It is one
 * packfile now, so the module's job is the two facts git cannot infer — where
 * this is going, and that the local copy has served its purpose.
 *
 * **"Partly published" stopped existing, and its absence is worth naming.** A
 * replay could land four commits of eleven, so there was a state where some
 * work was on the remote and some was only here, a toast that said so, and a
 * rule about when it was safe to discard the local copy. A push is one
 * exchange: it lands or it throws, and there is no half.
 */

export interface Published {
  /** The branch the commits landed on. */
  branch: string;
}

/**
 * Send this repository to a remote it has never had, and let go of it.
 *
 * **The local copy is discarded on purpose.** A repository holds MANY designs,
 * so renaming this directory to the one the address maps to would produce "the
 * working copy of acme/platform" containing a single design — and where
 * somebody already had a copy of that repository, two working copies of one
 * repository side by side. The commits are on the remote when this returns, so
 * the design is now an ordinary design in an ordinary repository, and its
 * working copy gets built the way every other one is: cloned, when it is
 * opened.
 *
 * **Nothing is lost, and now that is provable rather than argued.** The old
 * version said the local shas differed from the replayed ones and nothing
 * compared them, which was true and asked for trust. The shas are the same
 * number on both sides now.
 */
export const publishTo = async (
  workspaceId: string,
  id: RepositoryId,
  origin: RepositoryOrigin,
  defaultBranch: string,
): Promise<Published> => {
  const branch = (await readCurrentBranch(workspaceId, id)) ?? defaultBranch;

  // The origin first, because `push` reads `remote.origin.url` to know where
  // it is going — recording the address IS the configuration step.
  await recordOrigin(workspaceId, id, origin);
  await pushBranch(workspaceId, id, branch);
  await forgetRepository(workspaceId, id);

  return { branch };
};
