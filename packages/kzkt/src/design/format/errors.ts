/**
 * Every way this format can refuse a value, and all of them say where.
 *
 * `docs/FORMAT.md` requires a refusal to name the file and the path that caused
 * it, so that is the constructor rather than a convention: a reader told "a
 * number here is not finite" without being told which number has been told
 * nothing. The path is kept as a field as well as folded into the message,
 * because a report renders it beside the value and a thrown message does not.
 */
export class FormatError extends Error {
  constructor(
    readonly file: string,
    readonly path: string,
    reason: string,
  ) {
    super(path === "" ? `${file}: ${reason}` : `${file}: ${path} — ${reason}`);
    this.name = "FormatError";
  }
}

/**
 * A file from a build newer than this one — `docs/FORMAT.md` §8.1 rule 2.
 *
 * Its own class rather than a `code` field, because the one caller that has to
 * tell it apart is an exit code: a colleague's newer file arriving in an older
 * CLI is the tool being unable to do its job, not the design being wrong, and a
 * pipeline that cannot distinguish those tells its reader the wrong thing.
 */
export class UnsupportedVersionError extends FormatError {
  constructor(
    file: string,
    readonly declared: string,
    readonly supported: string,
    reason: string,
  ) {
    super(file, "schema", reason);
    this.name = "UnsupportedVersionError";
  }
}
