import "client-only";

import { isDesignPath } from "kzkt/design/format/discover";

import { type RepositoryId, toRepositoryRoot } from "@/workspace/repository";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { mergeBase, readHeadOid } from "@/workspace/storage/history";
import {
  listRemoteTrackingBranches,
  readCurrentBranch,
  readRemoteTrackingOid,
} from "@/workspace/storage/refs";
import { listWorkingPaths, loadGit, readFile, readFileAt } from "@/workspace/storage/working-tree";

/** What a list says of a design that is not as the default branch of the provider has it. */
export interface DesignStanding {
  /** Changes here that are in no commit, or in one that the provider does not have. */
  work: "uncommitted" | "not-pushed" | undefined;
  place: "at-provider" | "deleted-at-provider" | "only-here";
  /** A branch that is not the default one and has this design. */
  branch: string | undefined;
  /** The branch that an address has to name, so that the version of this row opens. */
  openOn: string | undefined;
}

export interface ListedDesign extends DesignStanding {
  path: string;
  text: string;
}

type DesignBlobs = ReadonlyMap<string, string>;
const NONE: DesignBlobs = new Map();
const FILE_TYPE = 0o170000;
const LINK_TYPE = 0o120000;

/** The design files of a commit, each with the name that git gives its content. A link is none. */
const readDesignBlobs = async (
  workspaceId: string,
  id: RepositoryId,
  commitOid: string | undefined,
): Promise<DesignBlobs> => {
  if (commitOid === undefined) return NONE;
  const { TREE, walk } = await loadGit();
  const blobs = new Map<string, string>();
  await walk({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    trees: [TREE({ ref: commitOid })],
    map: async (path, [entry]) => {
      if (!entry || !isDesignPath(path)) return undefined;
      const isBlob = (await entry.type()) === "blob";
      const isLink = ((await entry.mode()) & FILE_TYPE) === LINK_TYPE;
      if (isBlob && !isLink) blobs.set(path, await entry.oid());
      return undefined;
    },
  });
  return blobs;
};

/** The designs of this copy as they are on disk. */
const readDesignsHere = async (workspaceId: string, id: RepositoryId) => {
  const { hashBlob } = await loadGit();
  const paths = (await listWorkingPaths(workspaceId, id)).filter(isDesignPath);
  const read = await Promise.all(
    paths.map(async (path) => {
      const text = (await readFile(workspaceId, id, path)) ?? "";
      const { oid } = await hashBlob({ object: new TextEncoder().encode(text) });
      return [path, { text, oid }] as const;
    }),
  );
  return new Map(read);
};

/** The branch of the provider that has the design, the one of this copy first. */
const findBranchWith = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
  current: string | undefined,
): Promise<string | undefined> => {
  const branches = await listRemoteTrackingBranches(workspaceId, id);
  const ordered = [...branches].sort((a, b) => Number(b === current) - Number(a === current));
  for (const branch of ordered) {
    const oid = await readRemoteTrackingOid(workspaceId, id, branch);
    if ((await readDesignBlobs(workspaceId, id, oid)).has(path)) return branch;
  }
  return undefined;
};

/**
 * The designs of a repository: what the default branch of the provider had at the last fetch, and what
 * is only in this copy. It asks nobody and moves no file.
 */
export const readListedDesigns = async (
  workspaceId: string,
  id: RepositoryId,
  defaultBranch: string,
): Promise<ListedDesign[]> => {
  const [current, head, theirOid] = await Promise.all([
    readCurrentBranch(workspaceId, id),
    readHeadOid(workspaceId, id),
    readRemoteTrackingOid(workspaceId, id, defaultBranch),
  ]);
  const sentOid =
    current === undefined ? undefined : await readRemoteTrackingOid(workspaceId, id, current);
  const findBase = async (oid: string | undefined) =>
    head === undefined || oid === undefined
      ? undefined
      : await mergeBase(workspaceId, id, [head, oid]);
  // A branch that nobody sent has everything since the default branch as its own.
  const [sentBase, defaultBase] = await Promise.all([
    findBase(sentOid ?? theirOid),
    findBase(theirOid),
  ]);
  const [theirs, committed, sent, before, here] = await Promise.all([
    readDesignBlobs(workspaceId, id, theirOid),
    readDesignBlobs(workspaceId, id, head),
    readDesignBlobs(workspaceId, id, sentBase),
    readDesignBlobs(workspaceId, id, defaultBase),
    readDesignsHere(workspaceId, id),
  ]);

  const openOn = current === defaultBranch ? undefined : current;
  const toListed = async (path: string): Promise<ListedDesign | undefined> => {
    const mine = here.get(path);
    const isUncommitted = mine !== undefined && mine.oid !== committed.get(path);
    const isNotPushed = mine !== undefined && committed.get(path) !== sent.get(path);
    const committedWork = isNotPushed ? "not-pushed" : undefined;
    const work: DesignStanding["work"] = isUncommitted ? "uncommitted" : committedWork;
    const isMine = mine !== undefined && work !== undefined;

    if (theirs.has(path) && !isMine) {
      const text = (await readFileAt(workspaceId, id, theirOid ?? "", path)) ?? "";
      return {
        path,
        text,
        work: undefined,
        place: "at-provider",
        branch: undefined,
        openOn: undefined,
      };
    }
    if (mine === undefined) return undefined;

    const row = { path, text: mine.text, work, openOn };
    if (theirs.has(path)) return { ...row, place: "at-provider", branch: openOn };

    const branch = await findBranchWith(workspaceId, id, path, current);
    // On a branch that this copy is not on, and with nothing of mine, it is no design of this list.
    const isListedThere = isMine || branch === current;
    if (branch !== undefined && isListedThere) {
      return { ...row, place: "at-provider", branch };
    }
    if (!before.has(path)) return { ...row, place: "only-here", branch: openOn };
    // The provider had it, and somebody deleted it there. Without work of mine it is gone here too.
    if (work === undefined) return undefined;
    return { ...row, place: "deleted-at-provider", branch: openOn };
  };

  const listed = await Promise.all([...new Set([...theirs.keys(), ...here.keys()])].map(toListed));
  return listed.filter((design) => design !== undefined);
};
