import { z } from "zod";

/**
 * A path on this site, where a sign-in may return to.
 *
 * An absolute or protocol-relative URL would make sign-in an open redirect. Browsers read `/\` as
 * `//`, so a backslash after the first slash is refused too.
 */
export const LocalPath = z
  .string()
  .refine((value) => value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\"));
