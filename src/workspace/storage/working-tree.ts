import { type RepositoryId, toRepositoryRoot, toWorkspacePath } from "@/workspace/repository";
import { type FileChange, type FileVersions, toChanges } from "@/workspace/status";
import { flushWorkspace, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";

/**
 * The files of a repository: the ones on disk, and what changed.
 *
 * The working tree and the history are a repository's two halves, and they are
 * two modules for the ordinary reason — a change to how files are written is
 * not a change to how commits are made. `history.ts` is the other half and
 * depends on this one, never the reverse: committing has to know what changed,
 * and writing a file does not care that commits exist.
 *
 * Named for the working TREE rather than for git, because git is this whole
 * context's domain and a module named after it would say nothing the folder
 * does not. It also avoids the word this context has to be careful with: a
 * `tree` in git is an object type, so these functions say `file` when they mean
 * a file and the module name carries the rest.
 *
 * **`isomorphic-git` is imported lazily**, here and in `history.ts`. It is the
 * largest thing that would enter the client bundle and nothing on the board's
 * path needs it — a design parses, solves and draws without git ever loading.
 * The module cache means the cost is paid once.
 */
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
const removeFile = async (workspaceId: string, id: RepositoryId, path: string): Promise<void> => {
  const { remove } = await loadGit();
  const fs = getWorkspaceFilesystem(workspaceId);

  await fs.promises.unlink(toWorkspacePath(id, path)).catch((error: unknown) => {
    if ((error as { code?: string }).code !== "ENOENT") throw error;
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

/**
 * What a file currently says in the working tree, or nothing when it is not
 * there.
 *
 * **`undefined` rather than a throw, the way `readFileAt` already answers.** A
 * repository holds many designs and a branch is a different set of them, so
 * "this design is not on this branch" is an ordinary state rather than a
 * failure — and it used to travel as an exception into `repository-binding`'s
 * catch, which calls every throw a storage failure. The status bar then said
 * "Could not write to this browser's storage" about a file that was read and
 * was not there. Phase 37
 */
export const readFile = async (
  workspaceId: string,
  id: RepositoryId,
  path: string,
): Promise<string | undefined> => {
  const contents = await getWorkspaceFilesystem(workspaceId)
    .promises.readFile(toWorkspacePath(id, path), "utf8")
    .catch(() => undefined);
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
 * What a commit holds: path to blob oid.
 *
 * Walked with `TREE` alone rather than alongside `WORKDIR`. A union walk over
 * both descends into `.git` — which `statusMatrix` filters out and raw `walk`
 * does not — and the TREE walker then rejects it as an unsafe path. A committed
 * tree cannot contain `.git`, so walking this side by itself has no such case.
 *
 * Empty for a ref that resolves to nothing, which is not an error: a repository
 * with no commits holds no files, and so does a commit that is not there.
 *
 * Not exported. It was, for a replay that asked the same question of two
 * commits at once — what a commit changed is its blobs against its parent's,
 * which is this map twice with `toChanges` between them. A packfile carries the
 * objects, so nothing outside this file has needed it since Phase 39.5.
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
        const stats = await fs.stat(toWorkspacePath(id, relative));
        return stats.isDirectory() ? await listFilesUnder(relative) : [relative];
      }),
    );
    return nested.flat();
  };

  return await listFilesUnder("").catch(() => []);
};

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
      const contents = await fs.readFile(toWorkspacePath(id, path));
      return [path, (await hashBlob({ object: contents })).oid] as const;
    }),
  );

  return new Map(hashed);
};

/**
 * Everything the working tree has that the last commit does not.
 *
 * **`statusMatrix` cannot be used here, and the reason is a real defect rather
 * than a preference.** It reads a file's oid out of the index whenever the
 * file's stats match the index's — `compareStats`, following git's own
 * racy-git.txt — and it compares mtime at SECOND granularity while implementing
 * none of the "racily clean" re-check that makes that safe in git. So two writes
 * inside one second whose contents are the same LENGTH are invisible: the disk
 * says one thing, status says nothing changed.
 *
 * That is not an edge case in this app. `replicas: 2` becoming `replicas: 3` is
 * the same length, saving writes on every edit, and the result would be a
 * design somebody cannot commit because the tool says there is nothing to
 * commit. The workdir WALKER shares the shortcut, so `walk` with `WORKDIR()` is
 * no escape either — its `oid()` ends in the same `oid = stage.oid`.
 *
 * So both sides are hashed here and the index is not consulted at all, which is
 * what `status.ts` already says the model is. It costs one hash per file per
 * call, over a handful of small YAML files. `add` is unaffected and does
 * re-hash, which is why committing was always going to write the right bytes —
 * the lie was only ever in the gate that decides whether there is anything to
 * write.
 */
export const readChanges = async (workspaceId: string, id: RepositoryId): Promise<FileChange[]> => {
  const [committed, working] = await Promise.all([
    readBlobsAt(workspaceId, id, "HEAD"),
    readWorkingBlobs(workspaceId, id),
  ]);

  const paths = [...new Set([...committed.keys(), ...working.keys()])];
  const versions = paths.map((path): FileVersions => ({
    path,
    committed: committed.get(path),
    working: working.get(path),
  }));

  return toChanges(versions);
};
