/**
 * Every way this format can refuse a value, and all of them say where.
 *
 * `docs/FORMAT.md` requires a refusal to name the path that caused it, so that
 * is the constructor rather than a convention: a reader told "a number here is
 * not finite" without being told which number has been told nothing. The path
 * is kept as a field as well as folded into the message, because a report
 * renders it beside the value and a thrown message does not.
 *
 * **It does not name the FILE, and used to.** The format layer never knows a
 * path — it is handed text — so the file it named was the constant
 * `design.yaml`, which every caller then printed a second time in front of a
 * path it actually knew. The one consumer that read the field instead of the
 * message put that constant into a SARIF location, so a stranger's annotation
 * pointed at a file at the repository root rather than at their design.
 */
export class FormatError extends Error {
  constructor(
    readonly path: string,
    readonly reason: string,
  ) {
    super(path === "" ? reason : `${path} — ${reason}`);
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
    readonly declared: string,
    readonly supported: string,
    reason: string,
  ) {
    super("schema", reason);
    this.name = "UnsupportedVersionError";
  }
}
