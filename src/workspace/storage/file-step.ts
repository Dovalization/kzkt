import { type RepositoryId, toWorkspacePath } from "@/workspace/repository";
import { getWorkspaceFilesystem, orWhenMissing } from "@/workspace/storage/filesystem";
import { toDisk } from "@/workspace/storage/tree-files";
import { assertNoLinkOn, findLinkOn, loadGit } from "@/workspace/storage/working-tree";

import type { TreeDelta, TreeFile } from "@/workspace/storage/tree-files";

/**
 * The files of the working copy, moved from one commit to another. The checkout of isomorphic-git does
 * not do for it: it leaves a folder that became a file and says nothing, and it refuses a submodule or
 * a link that became something else.
 */

const LINK_MODE = "120000";
const RUNNABLE_MODE = "100755";

/** What is at a path on disk. A submodule is an empty folder there. */
export const readKind = async (
  workspaceId: string,
  fullPath: string,
): Promise<"file" | "folder" | "link" | "nothing"> => {
  const stat = await getWorkspaceFilesystem(workspaceId)
    .promises.lstat(fullPath)
    .catch(orWhenMissing(undefined));
  if (stat === undefined) return "nothing";
  if (stat.isDirectory()) return "folder";
  return stat.isSymbolicLink() ? "link" : "file";
};

/** In place of the name of a file on disk: a link that is not committed is a change like any other. */
export const LINK = "link";

/** What git would call the file on disk, or `undefined` where there is none. */
export const readFileOid = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<string | undefined> => {
  const link = await findLinkOn(workspaceId, id, path);
  // Behind a link is no file of this repository.
  if (link !== undefined) return link === path ? LINK : undefined;
  const fullPath = toWorkspacePath(id, path);
  if ((await readKind(workspaceId, fullPath)) !== "file") return undefined;
  const { hashBlob } = await loadGit();
  const content = await getWorkspaceFilesystem(workspaceId).promises.readFile(fullPath);
  return (await hashBlob({ object: content })).oid;
};

/** Whether a folder holds other folders only, at any depth. Git knows none of them. */
const isEmptyFolder = async (workspaceId: string, fullPath: string): Promise<boolean> => {
  if ((await readKind(workspaceId, fullPath)) !== "folder") return false;
  const names = await getWorkspaceFilesystem(workspaceId).promises.readdir(fullPath);
  const inside = names.map((name) => isEmptyFolder(workspaceId, `${fullPath}/${name}`));
  return (await Promise.all(inside)).every(Boolean);
};

/** Takes a folder away with the folders in it, and leaves one that holds anything else as it is. */
const removeEmptyFolder = async (workspaceId: string, fullPath: string): Promise<void> => {
  if (!(await isEmptyFolder(workspaceId, fullPath))) return;
  const disk = getWorkspaceFilesystem(workspaceId).promises;
  for (const name of await disk.readdir(fullPath)) {
    await removeEmptyFolder(workspaceId, `${fullPath}/${name}`);
  }
  await disk.rmdir(fullPath);
};

/** Takes a file away, and the folders that have nothing in them after it. */
const deleteFile = async (workspaceId: string, id: RepositoryId, path: string): Promise<void> => {
  const link = await findLinkOn(workspaceId, id, path);
  if (link !== undefined && link !== path) return;
  const disk = getWorkspaceFilesystem(workspaceId).promises;
  const fullPath = toWorkspacePath(id, path);
  const kind = await readKind(workspaceId, fullPath);
  if (kind === "folder") {
    // As git does: the folder of a submodule stays where somebody put files in it.
    await removeEmptyFolder(workspaceId, fullPath);
  } else if (kind !== "nothing") {
    await disk.unlink(fullPath);
  }
  const folders = path.split("/").slice(0, -1);
  while (folders.length > 0) {
    const folder = toWorkspacePath(id, folders.join("/"));
    const names = await disk.readdir(folder).catch(orWhenMissing(["gone"]));
    if (names.length > 0) return;
    await disk.rmdir(folder);
    folders.pop();
  }
};

const createFile = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
  { oid, mode }: TreeFile,
): Promise<void> => {
  const { readBlob } = await loadGit();
  const disk = getWorkspaceFilesystem(workspaceId).promises;
  const folders = path.split("/").slice(0, -1);
  if (folders.length > 0) await assertNoLinkOn(workspaceId, id, folders.join("/"));
  for (const index of folders.keys()) {
    const folder = toWorkspacePath(id, folders.slice(0, index + 1).join("/"));
    await disk.mkdir(folder).catch((error: unknown) => {
      if ((error as { code?: string }).code !== "EEXIST") throw error;
    });
  }
  const fullPath = toWorkspacePath(id, path);
  const { blob } = await readBlob({ ...toDisk(workspaceId, id), oid });
  const kind = await readKind(workspaceId, fullPath);
  if (kind === "folder") await removeEmptyFolder(workspaceId, fullPath);
  // A write to a link goes to the file that it points to.
  const isLinkNext = kind === "file" && mode === LINK_MODE;
  if (kind === "link" || isLinkNext) await disk.unlink(fullPath);
  if (mode === LINK_MODE) {
    await disk.symlink(new TextDecoder().decode(blob), fullPath);
    return;
  }
  await disk.writeFile(fullPath, blob, { mode: mode === RUNNABLE_MODE ? 0o777 : 0o666 });
};

/** Git keeps no file for a submodule, so the one that was there goes. */
const removeFileForSubmodule = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<void> => {
  const kind = await readKind(workspaceId, toWorkspacePath(id, path));
  if (kind === "file" || kind === "link") await deleteFile(workspaceId, id, path);
};

/**
 * Puts the files of the working copy, and the index, where the new commit has them. The next commit is
 * built from the index, so each file is in it with its mode, and a submodule too.
 */
export const writeFiles = async (
  workspaceId: string,
  id: RepositoryId,
  delta: TreeDelta,
  keptPaths: ReadonlySet<string>,
): Promise<void> => {
  const { add, updateIndex } = await loadGit();
  const disk = toDisk(workspaceId, id);
  for (const { path, file } of delta) {
    if (file !== undefined) continue;
    if (!keptPaths.has(path)) await deleteFile(workspaceId, id, path);
    await updateIndex({ ...disk, filepath: path, remove: true, force: true });
  }
  const plainFiles: string[] = [];
  for (const { path, file } of delta) {
    if (file === undefined) continue;
    if (file.type === "blob") await createFile(workspaceId, id, path, file);
    else await removeFileForSubmodule(workspaceId, id, path);
    if (file.type === "blob" && file.mode !== LINK_MODE) {
      plainFiles.push(path);
      continue;
    }
    const mode = Number.parseInt(file.mode, 8);
    await updateIndex({ ...disk, filepath: path, oid: file.oid, mode, add: true });
  }
  // All at once, because each call writes the whole index. A link is not in it: LightningFS gives its
  // target in another form.
  if (plainFiles.length > 0) await add({ ...disk, filepath: plainFiles, force: true });
};
