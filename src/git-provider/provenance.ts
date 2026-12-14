export interface Provenance {
  writtenBy: string | undefined;
  /** The version the file declared, when this build had to migrate it. */
  migratedFromSchemaVersion: number | undefined;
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
export const getForeignWriter = (writtenBy: string | undefined): string | undefined => {
  if (writtenBy === undefined) return undefined;

  const tool = writtenBy.split("@")[0];
  return tool === WRITER_NAME ? undefined : writtenBy;
};

/**
 * Whether anything about this file's provenance is worth a user's attention.
 *
 * Two different facts, deliberately not collapsed into one flag: a file another
 * tool migrated raises a question about whether that tool agrees with
 * FORMAT, and a file this build had to migrate raises a different one
 * about a repository holding an older schema. A surface that says only "this
 * file is unusual" has told nobody which.
 */
export const isNoteworthy = (provenance: Provenance): boolean =>
  getForeignWriter(provenance.writtenBy) !== undefined ||
  provenance.migratedFromSchemaVersion !== undefined;
