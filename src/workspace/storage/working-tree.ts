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
 * The first part of a path that is a link. A link can name a place outside its repository, and the
 * filesystem follows one, so each step that takes a path from a repository asks here first.
 */
export const findLinkOn = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<string | undefined> => {
  const fs = getWorkspaceFilesystem(workspaceId).promises;
  const names = path.replace(/^\/+/, "").split("/");
  for (const index of names.keys()) {
    const part = names.slice(0, index + 1).join("/");
    const stats = await fs.lstat(toWorkspacePath(id, part)).catch(orWhenMissing(undefined));
    if (stats === undefined) return undefined;
    if (stats.isSymbolicLink()) return part;
  }
  return undefined;
};

export const assertNoLinkOn = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<void> => {
  const link = await findLinkOn(workspaceId, id, path);
  if (link !== undefined) throw new Error(`A link is not followed: ${link}`);
};

/**
 * Write a file into the working tree. This is what "save" means now.
 *
 * Creates the directories above it, because a design path has directories in it
 * — `systems/checkout.design.yaml` — and a caller that had to `mkdir -p` first
 * would grow its own copy of this loop.
 *
 * It refuses a path with a link on it, also where the link is the file.
 */
export const writeFile = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
  text: string,
): Promise<void> => {
  await assertNoLinkOn(workspaceId, id, path);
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
 * commit. A file that is already gone from the disk is not an error, and a path with a link on it is.
 */
export const removeFile = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<void> => {
  await assertNoLinkOn(workspaceId, id, path);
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
  if (await isPathTaken(workspaceId, id, to)) {
    throw new Error(`moveFile: ${to} exists already`);
  }

  await writeFile(workspaceId, id, to, text);
  await removeFile(workspaceId, id, from);
};

/**
 * The text of a file, or `undefined` where there is none. It throws where the read failed. A link is
 * no file of the repository, and neither is anything behind one.
 */
export const readFile = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<string | undefined> => {
  if ((await findLinkOn(workspaceId, id, path)) !== undefined) return undefined;
  const contents = await getWorkspaceFilesystem(workspaceId)
    .promises.readFile(toWorkspacePath(id, path), "utf8")
    .catch(orWhenMissing(undefined));
  if (contents === undefined) return undefined;

  // The overload returns `Uint8Array` without an encoding; with one it is a
  // string, and the declaration is wide enough to cover both.
  return typeof contents === "string" ? contents : new TextDecoder().decode(contents);
};

/** Whether a new file cannot go there: a file has the path, or a link is on it. */
export const isPathTaken = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<boolean> =>
  (await findLinkOn(workspaceId, id, path)) !== undefined ||
  (await readFile(workspaceId, id, path)) !== undefined;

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

/** What git calls a file with this text. */
export const toBlobOid = async (text: string): Promise<string> => {
  const { hashBlob } = await loadGit();
  return (await hashBlob({ object: new TextEncoder().encode(text) })).oid;
};

/** A file at a commit, with the name that git gives its content. `undefined` where the commit has none. */
export const readBlobAt = async (
  workspaceId: string,
  id: RepositoryId,
  commitOid: string,
  path: string,
): Promise<{ oid: string; text: string } | undefined> => {
  const { Errors, readBlob } = await loadGit();
  const found = await readBlob({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    oid: commitOid,
    filepath: path,
  }).catch((error: unknown) => {
    if (error instanceof Errors.NotFoundError) return undefined;
    throw error;
  });
  return found === undefined
    ? undefined
    : { oid: found.oid, text: new TextDecoder().decode(found.blob) };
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

interface CommittedBlob {
  oid: string;
  isLink: boolean;
}

/**
 * What a commit holds: path to blob. Walked with `TREE` alone: a union walk over `TREE` and
 * `WORKDIR` descends into `.git`, and the TREE walker then rejects it as an unsafe path. Empty for a ref
 * that resolves to nothing, which is not an error.
 */
const readBlobsAt = async (
  workspaceId: string,
  id: RepositoryId,
  ref: string,
): Promise<Map<string, CommittedBlob>> => {
  const { TREE, walk } = await loadGit();

  const entries = (await walk({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: toRepositoryRoot(id),
    trees: [TREE({ ref })],
    map: async (path, nodes) => {
      const [entry = null] = nodes ?? [];
      if (path === "." || entry === null || (await entry.type()) !== "blob") return undefined;
      const isLink = ((await entry.mode()) & 0o170000) === 0o120000;
      return [path, { oid: await entry.oid(), isLink }] as const;
    },
  }).catch(() => [])) as (readonly [string, CommittedBlob] | undefined)[];

  return new Map(entries.filter((entry) => entry !== undefined));
};

interface WorkingEntry {
  path: string;
  isLink: boolean;
}

/** Every file and every link in the working tree. A link is an entry, whatever it points to. */
const listWorkingEntries = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<WorkingEntry[]> => {
  const fs = getWorkspaceFilesystem(workspaceId).promises;

  const listEntriesUnder = async (prefix: string): Promise<WorkingEntry[]> => {
    const names = await fs.readdir(
      prefix === "" ? toRepositoryRoot(id) : toWorkspacePath(id, prefix),
    );
    const nested = await Promise.all(
      names.map(async (name) => {
        const path = prefix === "" ? name : `${prefix}/${name}`;
        // The repository's own storage is not part of its working tree.
        if (path === ".git") return [];
        const stats = await fs.lstat(toWorkspacePath(id, path));
        if (stats.isDirectory()) return await listEntriesUnder(path);
        return [{ path, isLink: stats.isSymbolicLink() }];
      }),
    );
    return nested.flat();
  };

  return await listEntriesUnder("").catch(orWhenMissing<WorkingEntry[]>([]));
};

/**
 * Every file in the working tree, by path, relative to the repository root. A link is none.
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
export const listWorkingPaths = async (workspaceId: string, id: RepositoryId): Promise<string[]> =>
  (await listWorkingEntries(workspaceId, id))
    .filter(({ isLink }) => !isLink)
    .map(({ path }) => path);

/**
 * In place of the hash of a link. LightningFS writes a target in another form (`a` as `./a`), so its
 * text on disk says nothing. No screen changes a link, so one that is there is as the commit has it,
 * where the commit has a link.
 */
const LINK = "link";

/** Every file actually on disk, hashed as git would hash it. */
const readWorkingBlobs = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<Map<string, string>> => {
  const { hashBlob } = await loadGit();
  const fs = getWorkspaceFilesystem(workspaceId).promises;

  const entries = await listWorkingEntries(workspaceId, id);
  const hashed = await Promise.all(
    entries.map(async ({ path, isLink }) => {
      if (isLink) return [path, LINK] as const;
      const contents = await fs.readFile(toWorkspacePath(id, path));
      return [path, (await hashBlob({ object: contents })).oid] as const;
    }),
  );

  return new Map(hashed);
};

/** Whether one file differs from the last commit, with no look at any other. A link never does. */
export const readChangesOf = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<FileChange[]> => {
  if ((await findLinkOn(workspaceId, id, path)) !== undefined) return [];
  const { resolveRef } = await loadGit();
  const disk = { fs: getWorkspaceFilesystem(workspaceId), dir: toRepositoryRoot(id) };
  const head = await resolveRef({ ...disk, ref: "HEAD" }).catch(() => undefined);
  const [blob, text] = await Promise.all([
    head === undefined ? undefined : readBlobAt(workspaceId, id, head, path),
    readFile(workspaceId, id, path),
  ]);
  const working = text === undefined ? undefined : await toBlobOid(text);
  return toChanges([{ path, committed: blob?.oid, working }]);
};

export const readChanges = async (workspaceId: string, id: RepositoryId): Promise<FileChange[]> => {
  const [committed, working] = await Promise.all([
    readBlobsAt(workspaceId, id, "HEAD"),
    readWorkingBlobs(workspaceId, id),
  ]);

  const paths = [...new Set([...committed.keys(), ...working.keys()])];
  const versions = paths.map((path): FileVersions => {
    const blob = committed.get(path);
    const onDisk = working.get(path);
    const isSameLink = onDisk === LINK && blob?.isLink === true;
    return { path, committed: blob?.oid, working: isSameLink ? blob.oid : onDisk };
  });

  return toChanges(versions);
};
