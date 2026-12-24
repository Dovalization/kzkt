import { type RepositoryId, toRepositoryRoot, toWorkspacePath } from "@/workspace/repository";
import {
  flushWorkspace,
  getWorkspaceFilesystem,
  isMissingPathError,
  orWhenMissing,
} from "@/workspace/storage/filesystem";
import { mergeBase, readHeadOid } from "@/workspace/storage/history";
import { readRemoteTrackingOid } from "@/workspace/storage/refs";
import { loadGit, readChanges } from "@/workspace/storage/working-tree";

interface TreeFile {
  oid: string;
  mode: string;
}

type Files = ReadonlyMap<string, TreeFile>;

/** What one commit did to the files. A file that it took out has no `file`. */
type Delta = readonly { path: string; file: TreeFile | undefined }[];

export interface RebasePlan {
  kind: "clean";
  branch: string;
  /** The files of the branch now, and the ones of the remote. */
  before: Files;
  theirs: Files;
  theirOid: string;
  /** The commits that only this copy has, oldest first. */
  commits: readonly { oid: string; delta: Delta }[];
}

export type RebaseOutlook =
  | RebasePlan
  /** Files that both sides changed. */
  | { kind: "conflict"; paths: readonly string[] }
  /** Two histories with no one commit in common, so nobody can say who changed what. */
  | { kind: "unrelated" };

const toDisk = (workspaceId: string, id: RepositoryId) => ({
  fs: getWorkspaceFilesystem(workspaceId),
  dir: toRepositoryRoot(id),
});

const readFilesAt = async (workspaceId: string, id: RepositoryId, oid: string): Promise<Files> => {
  const { TREE, walk } = await loadGit();
  const files = new Map<string, TreeFile>();
  await walk({
    ...toDisk(workspaceId, id),
    trees: [TREE({ ref: oid })],
    map: async (path, [entry]) => {
      if (!entry || (await entry.type()) !== "blob") return undefined;
      files.set(path, { oid: await entry.oid(), mode: (await entry.mode()).toString(8) });
      return undefined;
    },
  });
  return files;
};

const listDelta = (before: Files, after: Files): Delta =>
  [...new Set([...before.keys(), ...after.keys()])]
    .filter((path) => {
      const [left, right] = [before.get(path), after.get(path)];
      return left?.oid !== right?.oid || left?.mode !== right?.mode;
    })
    .map((path) => ({ path, file: after.get(path) }));

/** What git would call the file on disk, or `undefined` where there is none. */
const readFileOid = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<string | undefined> => {
  const { hashBlob } = await loadGit();
  const content = await getWorkspaceFilesystem(workspaceId)
    .promises.readFile(toWorkspacePath(id, path))
    .catch(orWhenMissing(undefined));
  return content === undefined ? undefined : (await hashBlob({ object: content })).oid;
};

/**
 * What it takes to put the work of this copy on top of the version of the remote, file by file. It
 * changes nothing. `exceptPath` is a file that the caller settles, so mine is left out.
 */
export const planRebase = async (
  workspaceId: string,
  id: RepositoryId,
  branch: string,
  exceptPath?: string,
): Promise<RebaseOutlook> => {
  const { log } = await loadGit();
  const [head, theirOid] = await Promise.all([
    readHeadOid(workspaceId, id),
    readRemoteTrackingOid(workspaceId, id, branch),
  ]);
  if (head === undefined || theirOid === undefined) return { kind: "unrelated" };
  const base = await mergeBase(workspaceId, id, [head, theirOid]);
  if (base === undefined) return { kind: "unrelated" };

  const history = await log({ ...toDisk(workspaceId, id), ref: head });
  const baseIndex = history.findIndex(({ oid }) => oid === base);
  const own = history.slice(0, Math.max(baseIndex, 0));
  // One line of commits, each on the one before it. Any other shape goes on top as one commit.
  const isOneLine =
    baseIndex >= 0 &&
    own.every(
      ({ commit }, index) =>
        commit.parent.length === 1 && commit.parent[0] === history[index + 1]?.oid,
    );
  const ownOids = isOneLine ? own.map(({ oid }) => oid).reverse() : [head];
  const oldestFirst = [base, ...ownOids];
  const trees = await Promise.all(oldestFirst.map((oid) => readFilesAt(workspaceId, id, oid)));
  const commits = oldestFirst.slice(1).map((oid, index) => ({
    oid,
    delta: listDelta(trees[index] ?? new Map(), trees[index + 1] ?? new Map()).filter(
      ({ path }) => path !== exceptPath,
    ),
  }));

  const [baseFiles, before] = [trees[0] ?? new Map(), trees.at(-1) ?? new Map()];
  const theirs = await readFilesAt(workspaceId, id, theirOid);
  const uncommitted = await readChanges(workspaceId, id);
  const uncommittedPaths = new Set(
    uncommitted.map(({ path }) => path).filter((path) => path !== exceptPath),
  );
  const minePaths = new Set(commits.flatMap(({ delta }) => delta.map(({ path }) => path)));
  const changedThere = listDelta(baseFiles, theirs).map(({ path }) => path);
  const paths: string[] = [];
  for (const path of changedThere) {
    // Changes that are on disk only are lost where something writes over them. The file can also be
    // theirs already, from a step that the disk refused halfway.
    const mine = uncommittedPaths.has(path)
      ? await readFileOid(workspaceId, id, path)
      : before.get(path)?.oid;
    const isMine = uncommittedPaths.has(path) || minePaths.has(path);
    if (isMine && mine !== theirs.get(path)?.oid) paths.push(path);
  }
  if (paths.length > 0) return { kind: "conflict", paths };
  return { kind: "clean", branch, before, theirs, theirOid, commits };
};

/** Writes the folders of `files`, and gives the oid of the one that holds all of them. */
const writeFolder = async (
  workspaceId: string,
  id: RepositoryId,
  files: readonly (readonly [string, TreeFile])[],
): Promise<string> => {
  const { writeTree } = await loadGit();
  const here = files.filter(([path]) => !path.includes("/"));
  const folders = new Map<string, (readonly [string, TreeFile])[]>();
  for (const [path, file] of files) {
    const cut = path.indexOf("/");
    if (cut < 0) continue;
    const name = path.slice(0, cut);
    folders.set(name, [...(folders.get(name) ?? []), [path.slice(cut + 1), file]]);
  }
  const written = await Promise.all(
    [...folders].map(async ([path, inside]) => ({
      path,
      mode: "040000",
      type: "tree" as const,
      oid: await writeFolder(workspaceId, id, inside),
    })),
  );
  const tree = [
    ...here.map(([path, { oid, mode }]) => ({ path, mode, oid, type: "blob" as const })),
    ...written,
  ];
  return await writeTree({ ...toDisk(workspaceId, id), tree });
};

const applyDelta = (files: Files, delta: Delta): Files => {
  const next = new Map(files);
  for (const { path, file } of delta) {
    if (file === undefined) next.delete(path);
    else next.set(path, file);
  }
  return next;
};

/** Puts the files of the working copy where the new commit has them, and leaves the uncommitted ones. */
const writeFiles = async (workspaceId: string, id: RepositoryId, delta: Delta): Promise<void> => {
  const { add, readBlob, remove } = await loadGit();
  const disk = toDisk(workspaceId, id);
  for (const { path, file } of delta) {
    const fullPath = toWorkspacePath(id, path);
    if (file === undefined) {
      await disk.fs.promises.unlink(fullPath).catch((error: unknown) => {
        if (!isMissingPathError(error)) throw error;
      });
      await remove({ ...disk, filepath: path });
      continue;
    }
    const { blob } = await readBlob({ ...disk, oid: file.oid });
    const folders = path.split("/").slice(0, -1);
    for (const index of folders.keys()) {
      const folder = toWorkspacePath(id, folders.slice(0, index + 1).join("/"));
      await disk.fs.promises.mkdir(folder).catch((error: unknown) => {
        if ((error as { code?: string }).code !== "EEXIST") throw error;
      });
    }
    await disk.fs.promises.writeFile(fullPath, blob);
    await add({ ...disk, filepath: path });
  }
};

/**
 * Puts the commits of this copy on top of the version of the remote, each with its message and its
 * author. A commit with nothing left in it goes.
 */
export const applyRebase = async (
  workspaceId: string,
  id: RepositoryId,
  { branch, before, theirs, theirOid, commits }: RebasePlan,
): Promise<void> => {
  const { readCommit, writeCommit, writeRef } = await loadGit();
  const disk = toDisk(workspaceId, id);
  const tip = { oid: theirOid, files: theirs };
  for (const { oid, delta } of commits) {
    const files = applyDelta(tip.files, delta);
    if (listDelta(tip.files, files).length === 0) continue;
    const { author, committer, message } = (await readCommit({ ...disk, oid })).commit;
    const tree = await writeFolder(workspaceId, id, [...files]);
    const commit = { author, committer, message, tree, parent: [tip.oid] };
    Object.assign(tip, { oid: await writeCommit({ ...disk, commit }), files });
  }

  // The files first. A tree that is older than its branch reads as a change that takes theirs back.
  const changed = listDelta(before, tip.files);
  await writeFiles(workspaceId, id, changed);
  await writeRef({ ...disk, ref: `refs/heads/${branch}`, value: tip.oid, force: true });
  await flushWorkspace(workspaceId);
};
