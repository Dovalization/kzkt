import { toDesignPath } from "kzkt/design/format/discover";

/**
 * Where a design sits in a repository, as arithmetic both sides need.
 *
 * Pure and in its own module because **both ends use it and neither can import
 * the other**: the server writes the file, and the dialog that names a design
 * shows the path before it is written. It cannot live beside the writer, which
 * is `server-only`, and it cannot live in the Server Action that creates one,
 * because a `"use server"` module may export nothing but async functions —
 * Turbopack refuses the build, which is how the first draft of this was found.
 *
 * It used to carry a `directoryOf` as well, for a design that was three files
 * in a directory. A design is one file, so the path IS the design and the write
 * path takes it whole.
 */

/**
 * A file name from a title, safe for a git path and readable in a URL.
 *
 * Lower-case ASCII, hyphens for runs of anything else. **Deliberately lossy for
 * a non-Latin title**, which is why the fallback exists rather than an error: a
 * design called "決済" gets a name it did not choose, and losing the name in a
 * PATH is better than refusing to create the design. The TITLE is untouched,
 * and the title is what every surface shows.
 */
export const MAX_SLUG_LENGTH = 60;

export const toFileName = (title: string): string => {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/^-+|-+$/g, "");

  return slug === "" ? "design" : slug;
};

/** The full path a new design gets, from its title. */
export const toDesignPathFromTitle = (title: string): string => toDesignPath(toFileName(title));
