import "client-only";

import { toDesignName } from "kzkt/design/format/discover";
import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { type RepositoryOrigin, toRepositoryId } from "@/workspace/repository";
import { commit } from "@/workspace/storage/history";
import { pushBranch } from "@/workspace/storage/remote";
import { writeFile } from "@/workspace/storage/working-tree";
import { ensureClone } from "@/workspace/storage/workspace";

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
  origin: RepositoryOrigin;
  branch: string;
  /** Where the new design's file goes. */
  designPath: string;
  /** What it is called on the canvas. */
  title: string;
  author: { name: string; email: string };
}): Promise<{ design: string }> => {
  const repositoryId = toRepositoryId(origin);

  // Clones when this browser has never seen it, and does nothing when it has.
  await ensureClone(workspaceId, repositoryId, origin, branch);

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
  await commit(workspaceId, repositoryId, `Add design: ${design.title}`, author);
  await pushBranch(workspaceId, repositoryId, branch);

  return { design: toDesignName(designPath) };
};
