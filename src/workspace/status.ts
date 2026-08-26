/**
 * What the working tree has that the last commit does not.
 *
 * The interesting half of `status` is pure, which is why it lives here rather
 * than beside the disk: comparing two sets of blob oids is a reading, not an
 * operation on a filesystem. `storage/working-tree.ts` gathers the two sides;
 * this decides what the difference means.
 *
 * **This spoke `isomorphic-git`'s `StatusRow` tuple until 2026-08-25**, restated
 * locally so the fence would allow it. That was a library shape in the domain
 * layer, and it stopped being even that when `changes` had to stop calling
 * `statusMatrix` — the tuples were being constructed here to feed a reader
 * imitating a call nobody made any more. A blob oid on each side says the same
 * thing in this context's own words.
 */

/**
 * One path, as HEAD has it and as the working tree has it.
 *
 * `undefined` on a side means the file is not there — which is how a file that
 * was added and one that was deleted are told apart, and why this is two
 * optional oids rather than a pair of strings and a flag.
 */
export interface FileVersions {
  path: string;
  /** The blob oid the last commit holds, or `undefined` if it had no such file. */
  committed: string | undefined;
  /** The blob oid the file on disk hashes to, or `undefined` if there is none. */
  working: string | undefined;
}

export type ChangeKind = "added" | "modified" | "deleted";

export interface FileChange {
  path: string;
  kind: ChangeKind;
}

const toChangeKind = (versions: FileVersions): ChangeKind | undefined => {
  const { committed, working } = versions;

  if (committed === undefined && working !== undefined) return "added";
  if (committed !== undefined && working === undefined) return "deleted";
  if (committed !== working) return "modified";
  // Identical on both sides, or absent from both — neither is a change.
  return undefined;
};

/**
 * The working tree against the last commit, with the index left out of it.
 *
 * **Nothing here stages selectively, and that is a product decision rather than
 * an omission.** Committing takes the working tree whole, so a half-completed
 * `git add` is a state this product cannot produce — reading the index would
 * only invent a distinction no surface can show. It is also what keeps the
 * changes panel honest: what somebody saw listed is what lands.
 *
 * Order is by path, so a panel listing changes does not reshuffle between two
 * reads of an unchanged working tree.
 */
export const toChanges = (files: readonly FileVersions[]): FileChange[] =>
  files
    .flatMap((versions): FileChange[] => {
      const kind = toChangeKind(versions);
      return kind === undefined ? [] : [{ path: versions.path, kind }];
    })
    .sort((left, right) => left.path.localeCompare(right.path));

/** Whether there is anything to commit. */
export const hasChanges = (changes: readonly FileChange[]): boolean => changes.length > 0;
