import { DESIGN_FILE_NAME } from "kzkt/design/format/discover";

/**
 * Where a design's files sit in a repository, as arithmetic both sides need.
 *
 * Pure and in its own module because **both ends use it and neither can import
 * the other**: the server writes the files, and the dialog that names a design
 * shows the path before it is written. It cannot live beside the writer, which
 * is `server-only`, and it cannot live in the Server Action that creates one,
 * because a `"use server"` module may export nothing but async functions —
 * Turbopack refuses the build, which is how the first draft of this was found.
 */

/**
 * The directory holding a design, from the path of its `design.yaml`.
 *
 * `""` at the repository root, and no trailing slash otherwise. One function so
 * a read from `a/b/design.yaml` and a write back to it cannot disagree about
 * whether the slash is included — a disagreement that would put a second copy
 * of the design one directory up.
 */
export const directoryOf = (designPath: string): string => {
  const cut = designPath.lastIndexOf("/");
  return cut === -1 ? "" : designPath.slice(0, cut);
};

/**
 * A directory name from a title, safe for a git path and readable in a URL.
 *
 * Lower-case ASCII, hyphens for runs of anything else. **Deliberately lossy for
 * a non-Latin title**, which is why the fallback exists rather than an error: a
 * design called "決済" gets a directory it did not choose, and losing the name
 * in a PATH is better than refusing to create the design. The TITLE is
 * untouched, and the title is what every surface shows.
 */
export const directoryNameFrom = (title: string): string => {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

  return slug === "" ? "design" : slug;
};

/** The full path a new design's `design.yaml` gets, from its title. */
export const designPathFor = (title: string): string =>
  `${directoryNameFrom(title)}/${DESIGN_FILE_NAME}`;
