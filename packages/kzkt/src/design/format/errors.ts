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
 * A file from a build newer than this one — FORMAT §8.1 rule 2.
 *
 * Its own class rather than a `code` field, because the one caller that has to
 * tell it apart is an exit code: a colleague's newer file arriving in an older
 * CLI is the tool being unable to do its job, not the design being wrong, and a
 * pipeline that cannot distinguish those tells its user the wrong thing.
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
