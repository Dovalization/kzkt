import { type RepositoryId, toRepositoryRoot, toWorkspacePath } from "@/workspace/repository";
import { type FileChange, type FileVersions, toChanges } from "@/workspace/status";
import {
  flushWorkspace,
  getWorkspaceFilesystem,
  isMissingPathError,
  orWhenMissing,
} from "@/workspace/storage/filesystem";

export const loadGit = async () => await import("isomorphic-git");

/**
 * A repository, on disk, that git would recognise.
 *
 * Idempotent by `isomorphic-git`'s own contract — `init` on an existing
 * repository leaves its objects and refs alone — so a caller that cannot easily
 * tell whether it has run does not have to.
 *
 * `main` is stated rather than defaulted: `isomorphic-git` uses `master`, and a
 * repository whose first branch disagrees with the remote it will be pushed to
 * is a papercut somebody hits once and blames on us.
 */
export const initRepository = async (workspaceId: string, id: RepositoryId): Promise<void> => {
  const { init } = await loadGit();
  await init({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    defaultBranch: "main",
  });
  await flushWorkspace(workspaceId);
};

/**
 * Write a file into the working tree. This is what "save" means now.
 *
 * Creates the directories above it, because a design path has directories in it
 * — `systems/checkout.design.yaml` — and a caller that had to `mkdir -p` first
 * would grow its own copy of this loop.
 */
export const writeFile = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
  text: string,
): Promise<void> => {
  const fs = getWorkspaceFilesystem(workspaceId).promises;
  const full = toWorkspacePath(id, path);

  const segments = full.split("/").slice(1, -1);
  await segments.reduce(async (made, segment) => {
    const parent = await made;
    const directory = `${parent}/${segment}`;
    // `EEXIST` is the normal case on every write after the first.
    await fs.mkdir(directory).catch((error: unknown) => {
      if ((error as { code?: string }).code !== "EEXIST") throw error;
    });
    return directory;
  }, Promise.resolve(""));

  await fs.writeFile(full, text, "utf8");
  await flushWorkspace(workspaceId);
};

/**
 * Take a file out of the working tree and out of the index.
 *
 * The unlink is what `readChanges` sees, because it compares HEAD with the disk.
 * The `remove` stages the deletion, so the index agrees with the disk before a
 * commit. A file that is already gone from the disk is not an error.
 */
export const removeFile = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<void> => {
  const { remove } = await loadGit();
  const fs = getWorkspaceFilesystem(workspaceId);

  await fs.promises.unlink(toWorkspacePath(id, path)).catch((error: unknown) => {
    if (!isMissingPathError(error)) throw error;
  });
  await remove({ fs, dir: toRepositoryRoot(id), filepath: path });
  await flushWorkspace(workspaceId);
};

/** A file's old path, its new path, and the text to write there. */
export interface FileMove {
  from: string;
  to: string;
  text: string;
}

/**
 * Move a design to a new path: the text at `to`, and `from` gone.
 *
 * **The text is the caller's**, not the bytes at `from`: a rename writes what
 * the store holds after the binding has drained. The write comes first, so a
 * failure between the two leaves two files rather than none.
 *
 * **It commits nothing.** Whether a move is a commit belongs to the caller.
 *
 * It refuses a move onto its own path, which would write the file and then
 * remove it, and a move onto a file that exists, which would overwrite it.
 */
export const moveFile = async (
  workspaceId: string,
  id: RepositoryId,
  { from, to, text }: FileMove,
): Promise<void> => {
  if (from === to) throw new Error(`moveFile: ${from} is already where it is`);
  if ((await readFile(workspaceId, id, to)) !== undefined) {
    throw new Error(`moveFile: ${to} exists already`);
  }

  await writeFile(workspaceId, id, to, text);
  await removeFile(workspaceId, id, from);
};

/** The text of a file, or `undefined` where there is none. It throws where the read failed. */
export const readFile = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<string | undefined> => {
  const contents = await getWorkspaceFilesystem(workspaceId)
    .promises.readFile(toWorkspacePath(id, path), "utf8")
    .catch(orWhenMissing(undefined));
  if (contents === undefined) return undefined;

  // The overload returns `Uint8Array` without an encoding; with one it is a
  // string, and the declaration is wide enough to cover both.
  return typeof contents === "string" ? contents : new TextDecoder().decode(contents);
};

/**
 * Which branches hold this path, for offering somewhere to go.
 *
 * Walked per branch rather than kept anywhere, and only asked when a design
 * turns out to be absent — `refresh` runs on every edit and this is N tree
 * walks, which is the wrong cost to pay for a question nobody usually has.
 */
export const findBranchesHolding = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
  branches: readonly string[],
): Promise<string[]> => {
  const found = await Promise.all(
    branches.map(async (branch) =>
      (await readBlobsAt(workspaceId, id, branch)).has(path) ? branch : undefined,
    ),
  );
  return found.filter((branch) => branch !== undefined);
};

/**
 * What a file said at a particular commit.
 *
 * `undefined` when that commit does not have the path at all, which a caller
 * comparing two versions needs to tell apart from an empty file.
 */
export const readFileAt = async (
  workspaceId: string,
  id: RepositoryId,
  oid: string,
  path: string,
): Promise<string | undefined> => {
  const { readBlob } = await loadGit();
  const found = await readBlob({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    oid,
    filepath: path,
  }).catch(() => undefined);

  return found === undefined ? undefined : new TextDecoder().decode(found.blob);
};

/**
 * What a commit holds: path to blob oid. Walked with `TREE` alone: a union walk over `TREE` and
 * `WORKDIR` descends into `.git`, and the TREE walker then rejects it as an unsafe path. Empty for a ref
 * that resolves to nothing, which is not an error.
 */
const readBlobsAt = async (
  workspaceId: string,
  id: RepositoryId,
  ref: string,
): Promise<Map<string, string>> => {
  const { TREE, walk } = await loadGit();

  const entries = (await walk({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    trees: [TREE({ ref })],
    map: async (path, nodes) => {
      const [entry = null] = nodes ?? [];
      if (path === "." || entry === null || (await entry.type()) !== "blob") return undefined;
      return [path, await entry.oid()] as const;
    },
  }).catch(() => [])) as (readonly [string, string] | undefined)[];

  return new Map(entries.filter((entry) => entry !== undefined));
};

/**
 * Every file in the working tree, by path, relative to the repository root.
 *
 * Walked rather than read off the index, which is the same reason `readChanges`
 * hashes both sides: the index is not consulted anywhere in this context, and a
 * caller asking what is on disk should be told what is on disk.
 *
 * Exported because the workspace surface asks it of a repository nobody has
 * open — listing which designs a repository holds is a question about its
 * files, and hashing them to answer it would be the expensive way.
 *
 * `[]` for a repository that is not there, which is what a caller enumerating
 * a filesystem needs rather than a throw.
 */
export const listWorkingPaths = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<string[]> => {
  const fs = getWorkspaceFilesystem(workspaceId).promises;

  const listFilesUnder = async (prefix: string): Promise<string[]> => {
    const names = await fs.readdir(
      prefix === "" ? toRepositoryRoot(id) : toWorkspacePath(id, prefix),
    );
    const nested = await Promise.all(
      names.map(async (name) => {
        const relative = prefix === "" ? name : `${prefix}/${name}`;
        // The repository's own storage is not part of its working tree.
        if (relative === ".git") return [];
        // A link is a file to git, and what it points to can be missing.
        const stats = await fs.lstat(toWorkspacePath(id, relative));
        return stats.isDirectory() ? await listFilesUnder(relative) : [relative];
      }),
    );
    return nested.flat();
  };

  return await listFilesUnder("").catch(orWhenMissing<string[]>([]));
};

/**
 * In place of the hash of a link. LightningFS writes a target in another form (`a` as `./a`), so its
 * text on disk says nothing. No screen changes a link, so one that is there is as the commit has it.
 */
const LINK = "link";

/** Every file actually on disk, hashed as git would hash it. */
const readWorkingBlobs = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<Map<string, string>> => {
  const { hashBlob } = await loadGit();
  const fs = getWorkspaceFilesystem(workspaceId).promises;

  const paths = await listWorkingPaths(workspaceId, id);
  const hashed = await Promise.all(
    paths.map(async (path) => {
      const fullPath = toWorkspacePath(id, path);
      if ((await fs.lstat(fullPath)).isSymbolicLink()) return [path, LINK] as const;
      const contents = await fs.readFile(fullPath);
      return [path, (await hashBlob({ object: contents })).oid] as const;
    }),
  );

  return new Map(hashed);
};

export const readChanges = async (workspaceId: string, id: RepositoryId): Promise<FileChange[]> => {
  const [committed, working] = await Promise.all([
    readBlobsAt(workspaceId, id, "HEAD"),
    readWorkingBlobs(workspaceId, id),
  ]);

  const paths = [...new Set([...committed.keys(), ...working.keys()])];
  const versions = paths.map((path): FileVersions => ({
    path,
    committed: committed.get(path),
    working: working.get(path) === LINK ? (committed.get(path) ?? LINK) : working.get(path),
  }));

  return toChanges(versions);
};
