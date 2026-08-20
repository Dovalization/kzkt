/**
 * What a file says about where it came from, and when that is worth saying out
 * loud.
 *
 * `docs/MILESTONE-19.md` put `meta.writtenBy` in the format and there was
 * nothing that could read one. **Reading is when you learn a file is foreign**,
 * so the mark lands here — this is the first phase with a file it did not
 * write.
 *
 * The ordering constraint is real rather than stylistic: `fromDesignDocument`
 * DROPS `writtenBy` and `migratedFrom` on the way into a `Design`, because
 * `docs/FORMAT.md` §5.2 says they describe the file and must not be required to
 * survive into a model. So provenance has to be taken off the parsed DOCUMENT,
 * before the model exists. A reader that waits until it holds a `Design` has
 * already thrown the answer away.
 */

export interface Provenance {
  /**
   * `kzkt@1.4.0`, or another tool's name and version.
   *
   * Stamped **on migration only** (`docs/FORMAT.md` §5.2) — an ordinary write
   * must not stamp it, because that would dirty every design file in a
   * repository on every upgrade with a diff carrying no semantic content. So
   * its absence is the common case and says nothing at all.
   */
  writtenBy: string | undefined;
  /** The version the file declared, when this build had to migrate it. */
  migratedFrom: number | undefined;
}

/** How this build identifies itself in a file it migrates. */
export const WRITER_NAME = "kzkt";

/**
 * The tool that last migrated this file, when it was not us.
 *
 * Compared on the part before `@`, because a version is not a different tool —
 * `kzkt@1.3.0` writing a file this build then reads is the ordinary case of an
 * upgrade, and calling it foreign would put a banner on every file in a
 * repository that had been touched by a previous release.
 */
export const foreignWriter = (writtenBy: string | undefined): string | undefined => {
  if (writtenBy === undefined) return undefined;

  const tool = writtenBy.split("@")[0];
  return tool === WRITER_NAME ? undefined : writtenBy;
};

/**
 * Whether anything about this file's provenance is worth a reader's attention.
 *
 * Two different facts, deliberately not collapsed into one flag: a file another
 * tool migrated raises a question about whether that tool agrees with
 * `docs/FORMAT.md`, and a file this build had to migrate raises a different one
 * about a repository holding an older schema. A surface that says only "this
 * file is unusual" has told nobody which.
 */
export const isNoteworthy = (provenance: Provenance): boolean =>
  foreignWriter(provenance.writtenBy) !== undefined || provenance.migratedFrom !== undefined;
