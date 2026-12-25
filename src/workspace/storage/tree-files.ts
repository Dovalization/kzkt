import { type RepositoryId, toRepositoryRoot } from "@/workspace/repository";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { loadGit } from "@/workspace/storage/working-tree";

export interface TreeFile {
  oid: string;
  mode: string;
  /** `commit` is a submodule: git keeps the commit that it is at, and no file. */
  type: "blob" | "commit";
}

/** Every file that a commit has, by its path. */
export type TreeFiles = ReadonlyMap<string, TreeFile>;

/** What changed between two sets of files. A file that went has no `file`. */
export type TreeDelta = readonly { path: string; file: TreeFile | undefined }[];

export const toDisk = (workspaceId: string, id: RepositoryId) => ({
  fs: getWorkspaceFilesystem(workspaceId),
  dir: toRepositoryRoot(id),
});

export const readFilesAt = async (
  workspaceId: string,
  id: RepositoryId,
  oid: string,
): Promise<TreeFiles> => {
  const { TREE, walk } = await loadGit();
  const files = new Map<string, TreeFile>();
  await walk({
    ...toDisk(workspaceId, id),
    trees: [TREE({ ref: oid })],
    map: async (path, [entry]) => {
      const type = await entry?.type();
      const isFile = type === "blob" || type === "commit";
      if (!entry || !isFile) return undefined;
      files.set(path, { oid: await entry.oid(), mode: (await entry.mode()).toString(8), type });
      return undefined;
    },
  });
  return files;
};

export const listDelta = (before: TreeFiles, after: TreeFiles): TreeDelta =>
  [...new Set([...before.keys(), ...after.keys()])]
    .filter((path) => {
      const [left, right] = [before.get(path), after.get(path)];
      return left?.oid !== right?.oid || left?.mode !== right?.mode;
    })
    .map((path) => ({ path, file: after.get(path) }));

export const applyDelta = (files: TreeFiles, delta: TreeDelta): TreeFiles => {
  const next = new Map(files);
  for (const { path, file } of delta) {
    if (file === undefined) next.delete(path);
    else next.set(path, file);
  }
  return next;
};

/** Writes the folders of `files`, and gives the oid of the one that holds all of them. */
export const writeFolder = async (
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
  const tree = [...here.map(([path, file]) => ({ path, ...file })), ...written];
  return await writeTree({ ...toDisk(workspaceId, id), tree });
};
