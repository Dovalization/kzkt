import { toDesignPath } from "kzkt/design/format/discover";
import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { type RepositoryId } from "@/workspace/repository";
import { commit, type CommitAuthor } from "@/workspace/storage/history";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";
import { findDesignRepository } from "@/workspace/storage/workspace";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * A design that starts with no remote.
 *
 * **`git init`, and nothing else is special.** Phase 32 settled
 * that a design without a remote is a repository rather than an absence, on the grounds that
 * every operation in this folder takes a repository id and never asks whether
 * it has a remote — only push does. This is what that decision predicted:
 * creating one is init, write, commit, and the rest of the app cannot tell.
 *
 * **It is durable in ONE browser and nowhere else**, which is the risk
 * Phase 32 names and the reason the surfaces that show one say so
 * loudly. Giving it a remote is what makes the work travel; the bundle is what
 * makes it portable without one.
 */

/** What a design without a remote needs to exist: a name, and somebody to author it. */
export interface DesignWithoutRemote {
  title: string;
  author: CommitAuthor;
  /** Distinct per design, so two of them are two repositories. */
  createId: () => string;
}

/**
 * The document a caller already has, and who is committing it.
 *
 * **A pair, for the reason `createDesign`/`createDesignFrom` were a pair**: an
 * entry point that starts from something other than a bare seed — an import, or
 * a dialog that asks for a traffic rate — has a design in hand already, and
 * making it hand over a title so this can throw that design away would be a
 * conversion nobody wants. Seeding is one caller's business; writing the
 * repository is this module's.
 */
export interface DocumentWithoutRemote {
  design: Design;
  workload: WorkloadInput | undefined;
  author: CommitAuthor;
  /** Distinct per design, so two of them are two repositories. */
  createId: () => string;
}

export interface CreatedDesign {
  repositoryId: RepositoryId;
  /** The design's identity — its path without the extension. §3 */
  design: string;
}

/**
 * Create a repository with one design in it, and no remote.
 *
 * **One repository per design, which is not what a remote-backed design does.**
 * A repository somebody already has is a place their designs go together; one
 * created here has no such shape to fit, and giving each design its own is what
 * lets any of them be published to a different repository later. Merging them
 * afterwards is a thing git does; splitting one is not.
 *
 * The file name comes from the title the way `design-path.ts` derives one for a
 * remote design — the same rules, so a design published later lands where a
 * user would expect.
 */
export const createDesignWithoutRemote = async (
  workspaceId: string,
  designRequest: DesignWithoutRemote,
): Promise<CreatedDesign> => {
  const title = designRequest.title.trim() || "Untitled design";
  const design = buildSeedDesign(designRequest.createId, title);

  return await createDesignWithoutRemoteFrom(workspaceId, {
    design,
    workload: buildDefaultWorkload(design.nodes[0]?.id ?? "any"),
    author: designRequest.author,
    createId: designRequest.createId,
  });
};

/**
 * A repository holding a design somebody already has, and no remote.
 *
 * The title comes off the document rather than beside it, because a design
 * carries its own name and two sources for one fact is one that drifts.
 */
export const createDesignWithoutRemoteFrom = async (
  workspaceId: string,
  documentRequest: DocumentWithoutRemote,
): Promise<CreatedDesign> => {
  const { design, workload } = documentRequest;
  const title = design.title.trim() || "Untitled design";

  const name = toSlug(title);
  const designPath = toDesignPath(name);
  // A design in this browser is addressed by its name, so two with one name would be one address.
  if ((await findDesignRepository(workspaceId, name)) !== undefined) {
    throw new Error(
      `This browser already has a design called ${name}. Give this one another name.`,
    );
  }
  const repositoryId = `local-${documentRequest.createId()}`;

  await initRepository(workspaceId, repositoryId);
  await writeFile(
    workspaceId,
    repositoryId,
    designPath,
    toDesignText(toDesignDocument(design, workload)),
  );
  // An authored message rather than a generated one, because this IS an event
  // somebody will meet in a log: the design started here.
  await commit(workspaceId, repositoryId, `Add design: ${title}`, documentRequest.author);

  return { repositoryId, design: name };
};

/**
 * A design's name from its title.
 *
 * Kept here rather than imported from `git-provider/design-path.ts`, and that
 * is the fence rather than a preference: this context may not reach that one.
 * The rules are the same and deliberately simple — anything a path and a URL
 * both take, which is what makes the two agree without sharing code.
 */
const MAX_SLUG_LENGTH = 60;

const toSlug = (title: string): string => {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH);

  return slug === "" ? "design" : slug;
};
