import { z } from "zod";

/**
 * A path on this site, where a sign-in may return to.
 *
 * An absolute or protocol-relative URL would make sign-in an open redirect. Browsers read a
 * backslash as a slash and strip tabs and line breaks, so `/\host` and `/<tab>/host` both become
 * `//host`. A path here holds neither, and no encoded slash or backslash either.
 */
export const LocalPath = z
  .string()
  .refine(
    (value) =>
      value.startsWith("/") &&
      !value.startsWith("//") &&
      !/[\s\\]/.test(value) &&
      !/%(?:2f|5c)/i.test(value),
  );
