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
