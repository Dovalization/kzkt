import "client-only";

import { toDesignName } from "kzkt/design/format/discover";
import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { waitForPendingWrites } from "@/shared/infra/unload-warning";
import { DesignNameTakenError } from "@/workspace/design-name-taken";
import { type Repository, type RepositoryId, toRepositoryId } from "@/workspace/repository";
import { commit, readHeadOid } from "@/workspace/storage/history";
import {
  countCommitsBehind,
  ensureOnBranch,
  moveBranchTo,
  readCurrentBranch,
} from "@/workspace/storage/refs";
import { pushBranch } from "@/workspace/storage/remote";
import { readFile, removeFile, writeFile } from "@/workspace/storage/working-tree";
import { ensureClone, pullBranch } from "@/workspace/storage/workspace";

/**
 * Puts a copy that this browser had already on `branch`, with what the remote holds now.
 *
 * It refuses where that would lose work: a checkout rewrites the files, and the push of a branch that
 * the remote moved past does not land.
 */
const bringUpToDate = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
): Promise<void> => {
  await waitForPendingWrites();
  const current = await readCurrentBranch(workspaceId, id);
  if ((await ensureOnBranch(workspaceId, id, branch)) === "uncommitted") {
    throw new Error(
      `Commit your changes on ${current ?? "this branch"} first, then create a design.`,
    );
  }

  await pullBranch(workspaceId, id);
  if ((await countCommitsBehind(workspaceId, id, branch)) > 0) {
    throw new Error(
      `${branch} has newer commits in the repository, and work here that it does not have. Open a design in it and sync first.`,
    );
  }
};

/**
 * Starting a design in a repository that has a remote.
 *
 * **`design-without-remote.ts` is the other half**, and the two are separate because almost
 * nothing is shared: a scratch design invents a repository to hold it, and this
 * one lands in a repository that already exists, on a branch, and has to travel.
 *
 * Extracted from the repository page's button so the designs page can offer the
 * same thing without knowing which repository it is going to — a caller there
 * picks one from a list, and both end up here.
 */

export const createDesignInRepository = async ({
  workspaceId,
  origin,
  branch,
  designPath,
  title,
  author,
}: {
  workspaceId: string;
  origin: Repository;
  branch: string;
  /** Where the new design's file goes. */
  designPath: string;
  /** What it is called on the canvas. */
  title: string;
  author: { name: string; email: string };
}): Promise<{ design: string }> => {
  const repositoryId = toRepositoryId(origin);

  const { isCloned } = await ensureClone(workspaceId, repositoryId, origin, branch);
  if (!isCloned) await bringUpToDate(workspaceId, repositoryId, branch);

  if ((await readFile(workspaceId, repositoryId, designPath)) !== undefined) {
    throw new DesignNameTakenError(
      `This repository already has a design called ${toDesignName(designPath)}. Give this one another name.`,
    );
  }

  const design = buildSeedDesign(() => crypto.randomUUID(), title.trim() || "Untitled design");
  const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "any");

  await writeFile(
    workspaceId,
    repositoryId,
    designPath,
    toDesignText(toDesignDocument(design, workload)),
  );
  // An authored message rather than `wip:`, because this one IS an event
  // somebody will meet in a log: the design started here.
  const startedFrom = await readHeadOid(workspaceId, repositoryId);
  await commit(workspaceId, repositoryId, `Add design: ${design.title}`, author);
  try {
    await pushBranch(workspaceId, repositoryId, branch);
  } catch (error) {
    // The person is told that there is no design, so there is none, and its name is free again.
    if (startedFrom !== undefined) {
      await moveBranchTo(workspaceId, repositoryId, branch, startedFrom);
      await removeFile(workspaceId, repositoryId, designPath);
    }
    throw error;
  }

  return { design: toDesignName(designPath) };
};
