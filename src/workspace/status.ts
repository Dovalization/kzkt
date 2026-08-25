/**
 * What the working tree has that HEAD does not, and the other way round.
 *
 * The interesting half of `status` is pure, which is why it lives here rather
 * than beside the filesystem: `isomorphic-git` answers with a matrix of small
 * integers, and turning that into "these three files changed, and this one is
 * new" is a reading of the matrix rather than an operation on a disk. The seam
 * in `storage/git.ts` fetches the rows; this decides what they mean.
 */

/**
 * A `StatusRow` from `isomorphic-git`, restated so this module does not import it.
 *
 * The fence forbids it, and the shape is four numbers — copying it costs less
 * than the exception would. `storage/git.ts` passes the real rows straight in,
 * and the compiler checks they still line up because it holds both types at
 * once.
 *
 * Each column names the OLDEST version the file is identical to, with 0 meaning
 * "did not exist": HEAD is version 1, the working directory version 2, the index
 * version 3.
 */
export type StatusRow = readonly [path: string, head: 0 | 1, workdir: 0 | 1 | 2, stage: number];

export type ChangeKind = "added" | "modified" | "deleted";

export interface FileChange {
  path: string;
  kind: ChangeKind;
}

/**
 * The working tree against HEAD, ignoring the index entirely.
 *
 * **The index is not part of the question and never becomes one.** Nothing here
 * stages selectively — committing takes the working tree whole — so a `git add`
 * that half-happened is a state this product cannot produce, and reading the
 * stage column would only invent a distinction the UI has no way to show. That
 * is also what keeps `commit` honest: what somebody saw in the panel is what
 * lands.
 *
 * Order is by path, so a panel listing changes does not reshuffle between two
 * reads of an unchanged tree.
 */
const kindOf = (head: StatusRow[1], workdir: StatusRow[2]): ChangeKind | undefined => {
  if (head === 0 && workdir !== 0) return "added";
  if (head === 1 && workdir === 0) return "deleted";
  if (head === 1 && workdir === 2) return "modified";
  // head 1 / workdir 1 is unchanged, and head 0 / workdir 0 is a file that
  // exists in neither — which `statusMatrix` reports for a path it was asked
  // about explicitly.
  return undefined;
};

export const changesFrom = (rows: readonly StatusRow[]): FileChange[] =>
  rows
    .flatMap(([path, head, workdir]): FileChange[] => {
      const kind = kindOf(head, workdir);
      return kind === undefined ? [] : [{ path, kind }];
    })
    .sort((left, right) => left.path.localeCompare(right.path));

/** Whether there is anything to commit. */
export const hasChanges = (changes: readonly FileChange[]): boolean => changes.length > 0;
