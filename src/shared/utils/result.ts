/**
 * The one Result shape, as `code-style.md` CS004 enforces it.
 *
 * Server Actions return this rather than throwing. A thrown error crossing the
 * server/client boundary in production is replaced by a generic digest — the
 * message never reaches the caller — so "throw and let the UI show it" quietly
 * becomes "throw and show nothing useful". A returned value survives the
 * serialisation intact.
 *
 * `statusCode` is carried because the distinction between 404 and 403 is a
 * decision, not a detail: see `notFound()` below.
 *
 * `succeed`/`fail` rather than `ok`/`err` is a preference, not a constraint —
 * they read better beside a `success` discriminant. CS004 briefly made it a
 * constraint by flagging any `export function ok`, which was a bug in the rule:
 * what `code-style.md` rules out is the competing `{ ok: true }` *shape*, not a
 * constructor name. The rule is shape-aware now, so `ok()` over this type is
 * fine if anyone prefers it.
 */
export type Result<T> =
  { success: true; data: T } | { success: false; message: string; statusCode: number };

export function succeed<T>(data: T): Result<T> {
  return { success: true, data };
}

export function fail<T>(message: string, statusCode: number): Result<T> {
  return { success: false, message, statusCode };
}

/** Not signed in, or signed in without a usable id. */
export function unauthorized<T>(): Result<T> {
  return fail("You need to be signed in to do that.", 401);
}

/**
 * Deliberately 404 and not 403, for anything owned by someone else.
 *
 * 403 confirms the row exists, which turns a list of guessed ids into an
 * enumeration oracle. "Not found" is both safer and true from the caller's
 * point of view: within their scope, it does not exist.
 */
export function notFound<T>(): Result<T> {
  return fail("That design does not exist.", 404);
}
