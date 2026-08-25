import "client-only";

import { pathIn, type RepoId, repoRoot } from "@/workspace/repo";
import { changesFrom, type FileChange, type StatusRow } from "@/workspace/status";
import { workspaceFilesystem } from "@/workspace/storage/fs";

/**
 * git, in the browser, over the workspace filesystem.
 *
 * **Every export here is an operation somebody asked for.** There is no timer,
 * no debounce and no scheduler in this file, and the absence is the deliverable
 * rather than an omission — Phase 31 had to commit in order to make work
 * durable, because there was no disk, and everything that grew around that
 * (WIP-versus-checkpoint, squashing, a 30-second debounce, a floor, an
 * arithmetic of requests per hour) was scaffolding around a missing filesystem.
 * With a working tree, saving is `write` and committing is `commit`, which is
 * the split every editor ever written already has. `docs/MILESTONE-32.md`
 *
 * **`isomorphic-git` is imported lazily, and it is the reason this file is thin.**
 * It is the largest thing that would enter the client bundle, and nothing on the
 * board's path needs it — a design is parsed, solved and drawn without git ever
 * loading. One `await import` per entry point keeps it that way; the module
 * cache means the cost is paid once.
 */
const git = async () => await import("isomorphic-git");

/**
 * Who a commit says wrote it.
 *
 * Phase 29 settled that a commit has to say the USER wrote it rather than a bot,
 * which is Phase 16's authored history translated rather than dropped. A local
 * repository has no token to act under, so the same identity arrives as a value.
 */
export interface CommitAuthor {
  name: string;
  email: string;
}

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
export const initRepository = async (workspaceId: string, id: RepoId): Promise<void> => {
  const { init } = await git();
  await init({
    fs: workspaceFilesystem(workspaceId),
    dir: repoRoot(id),
    defaultBranch: "main",
  });
};

/**
 * Write a file into the working tree. This is what "save" means now.
 *
 * Creates the directories above it, because a design path has directories in it
 * — `systems/checkout.design.yaml` — and a caller that had to `mkdir -p` first
 * would grow its own copy of this loop.
 */
export const writeIntoTree = async (
  workspaceId: string,
  id: RepoId,
  path: string,
  text: string,
): Promise<void> => {
  const fs = workspaceFilesystem(workspaceId).promises;
  const full = pathIn(id, path);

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
};

/** What a design file currently says in the working tree. */
export const readFromTree = async (
  workspaceId: string,
  id: RepoId,
  path: string,
): Promise<string> => {
  const contents = await workspaceFilesystem(workspaceId).promises.readFile(
    pathIn(id, path),
    "utf8",
  );
  // The overload returns `Uint8Array` without an encoding; with one it is a
  // string, and the declaration is wide enough to cover both.
  return typeof contents === "string" ? contents : new TextDecoder().decode(contents);
};

/**
 * Everything the working tree has that HEAD does not.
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
 * the same length, autosave writes on every edit, and the result would be a
 * design somebody cannot commit because the tool says there is nothing to
 * commit. The workdir WALKER shares the shortcut, so `walk` with `WORKDIR()` is
 * no escape either — its `oid()` ends in the same `oid = stage.oid`.
 *
 * So the working tree is hashed here, against HEAD's tree, and the index is not
 * consulted at all. That is what `status.ts` already says the model is, made
 * literal. It costs one hash per file per call, over a handful of small YAML
 * files. `add` is unaffected and does re-hash, which is why committing was
 * always going to write the right bytes — the lie was only ever in the gate that
 * decides whether there is anything to write.
 */
/**
 * What HEAD holds: path to blob oid.
 *
 * Walked with `TREE` alone rather than alongside `WORKDIR`. A union walk over
 * both descends into `.git` — which `statusMatrix` filters out and raw `walk`
 * does not — and the TREE walker then rejects it as an unsafe path. A committed
 * tree cannot contain `.git`, so walking this side by itself has no such case.
 *
 * Empty for a repository with no commits, which is not an error.
 */
const blobsInHead = async (
  fs: ReturnType<typeof workspaceFilesystem>,
  dir: string,
): Promise<Map<string, string>> => {
  const { TREE, walk } = await git();

  const entries = (await walk({
    fs,
    dir,
    trees: [TREE({ ref: "HEAD" })],
    map: async (path, nodes) => {
      const [entry = null] = nodes ?? [];
      if (path === "." || entry === null || (await entry.type()) !== "blob") return undefined;
      return [path, await entry.oid()] as const;
    },
  }).catch(() => [])) as (readonly [string, string] | undefined)[];

  return new Map(entries.filter((entry) => entry !== undefined));
};

/** Every file actually on disk, hashed as git would hash it. */
const blobsInWorkingTree = async (
  workspaceId: string,
  id: RepoId,
): Promise<Map<string, string>> => {
  const { hashBlob } = await git();
  const fs = workspaceFilesystem(workspaceId).promises;

  const filesUnder = async (prefix: string): Promise<string[]> => {
    const names = await fs.readdir(prefix === "" ? repoRoot(id) : pathIn(id, prefix));
    const nested = await Promise.all(
      names.map(async (name) => {
        const relative = prefix === "" ? name : `${prefix}/${name}`;
        // The repository's own storage is not part of its working tree.
        if (relative === ".git") return [];
        const stats = await fs.stat(pathIn(id, relative));
        return stats.isDirectory() ? await filesUnder(relative) : [relative];
      }),
    );
    return nested.flat();
  };

  const paths = await filesUnder("").catch(() => []);
  const hashed = await Promise.all(
    paths.map(async (path) => {
      const contents = await fs.readFile(pathIn(id, path));
      return [path, (await hashBlob({ object: contents })).oid] as const;
    }),
  );

  return new Map(hashed);
};

export const changesIn = async (workspaceId: string, id: RepoId): Promise<FileChange[]> => {
  const fs = workspaceFilesystem(workspaceId);
  const dir = repoRoot(id);

  const [committed, working] = await Promise.all([
    blobsInHead(fs, dir),
    blobsInWorkingTree(workspaceId, id),
  ]);

  const paths = [...new Set([...committed.keys(), ...working.keys()])];
  const rows = paths.map((path): StatusRow => {
    const head = committed.get(path);
    const tree = working.get(path);

    if (tree === undefined) return [path, 1, 0, 0];
    if (head === undefined) return [path, 0, 2, 0];
    return [path, 1, head === tree ? 1 : 2, 0];
  });

  return changesFrom(rows);
};

/**
 * Commit the working tree, whole.
 *
 * Stages every change first — including deletions, which `add` does not handle
 * and `remove` does. Nothing here stages selectively, which is what makes the
 * changes panel honest: what somebody saw listed is what lands.
 *
 * Returns the new commit's oid, or `undefined` when there was nothing to commit
 * — an empty commit is not a thing a person meant to make.
 */
export const commitTree = async (
  workspaceId: string,
  id: RepoId,
  message: string,
  author: CommitAuthor,
): Promise<string | undefined> => {
  const { add, commit, remove } = await git();
  const fs = workspaceFilesystem(workspaceId);
  const dir = repoRoot(id);

  const changes = await changesIn(workspaceId, id);
  if (changes.length === 0) return undefined;

  await changes.reduce(async (done, change) => {
    await done;
    return change.kind === "deleted"
      ? await remove({ fs, dir, filepath: change.path })
      : await add({ fs, dir, filepath: change.path });
  }, Promise.resolve());

  return await commit({ fs, dir, message, author });
};

export interface RepoCommit {
  oid: string;
  message: string;
  author: CommitAuthor;
  /** Seconds since the epoch, which is what git stores. */
  timestamp: number;
}

/**
 * The log, newest first.
 *
 * Returns `[]` for a repository with no commits rather than throwing, which is
 * what `isomorphic-git` does when `HEAD` resolves to nothing — a repository
 * somebody just created is an ordinary state, not an error.
 */
export const logOf = async (
  workspaceId: string,
  id: RepoId,
  depth?: number,
): Promise<RepoCommit[]> => {
  const { log } = await git();
  const entries = await log({
    fs: workspaceFilesystem(workspaceId),
    dir: repoRoot(id),
    ...(depth === undefined ? {} : { depth }),
  }).catch(() => []);

  return entries.map((entry) => ({
    oid: entry.oid,
    message: entry.commit.message,
    author: { name: entry.commit.author.name, email: entry.commit.author.email },
    timestamp: entry.commit.author.timestamp,
  }));
};
