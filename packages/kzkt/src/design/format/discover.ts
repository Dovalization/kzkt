import { DESIGN_FILE, LAYOUT_FILE, WORKLOAD_FILE } from "./document";

/**
 * Which files in a tree are designs — `docs/FORMAT.md` §2, minus the walking.
 *
 * **Nothing here touches a disk, and that is the whole shape of it.** The
 * context is fenced against `node:*`, and a forge adapter reads a tree over
 * HTTP rather than off a filesystem anyway, so a module that globbed would be
 * unusable by half the callers it is for. What is genuinely ours is the RULE:
 * given a listing of paths and their contents, which of them are designs and
 * what sits beside each one. The caller supplies the listing.
 *
 * Phase 19 left this at its gate — it was in that milestone's shape and in none
 * of its steps, and not buildable where the shape put it. `kzkt check` is the
 * first caller that walks a tree, so it lands here, as the pure half.
 */

/** A candidate the caller found: a path ending in `design.yaml`, and its text. */
export interface DesignCandidate {
  /** Relative to whatever root the caller walked. Used verbatim in reports. */
  path: string;
  text: string;
}

/** One design directory, with the sidecar paths that would sit beside it. */
export interface DiscoveredDesign {
  /** The directory holding the three files, `""` for a design at the root. */
  directory: string;
  designPath: string;
  layoutPath: string;
  workloadPath: string;
}

/**
 * Content-based, never name-based.
 *
 * `design.yaml` is a generic enough name for another tool to own one, and the
 * schema line is the only thing that can answer whether a file is ours. Read
 * off the raw text rather than through the parser: a candidate that is somebody
 * else's file should be skipped in silence, and running it through Zod first
 * would turn "not ours" into a parse failure to explain away.
 *
 * Deliberately lax about the rest of the document. This answers "is this ours",
 * and a file that claims to be ours and then does not parse is a REPORTED
 * failure — the caller needs those two outcomes to stay separate.
 */
const DESIGN_SCHEMA_LINE = /^[ \t]*schema:[ \t]*["']?sdc\/design@(?:0|[1-9][0-9]*)["']?[ \t]*$/m;

export const claimsToBeADesign = (text: string): boolean => DESIGN_SCHEMA_LINE.test(text);

/** The directory a path sits in, `""` at the root, with no `node:path` to hand. */
const directoryOf = (path: string): string => {
  const cut = path.lastIndexOf("/");
  return cut === -1 ? "" : path.slice(0, cut);
};

const join = (directory: string, name: string): string =>
  directory === "" ? name : `${directory}/${name}`;

/**
 * The candidates that are ours, each with the paths its sidecars would take.
 *
 * Sidecars are named rather than resolved, because whether they EXIST is a
 * question about the caller's tree. §1 says both are found in the same
 * directory and nowhere else, which is what makes this derivable at all.
 */
export const discoverDesigns = (candidates: readonly DesignCandidate[]): DiscoveredDesign[] =>
  candidates
    .filter((candidate) => claimsToBeADesign(candidate.text))
    .map((candidate) => {
      const directory = directoryOf(candidate.path);
      return {
        directory,
        designPath: candidate.path,
        layoutPath: join(directory, LAYOUT_FILE),
        workloadPath: join(directory, WORKLOAD_FILE),
      };
    });

/** What a caller globs for. One name, because §1 fixes it. */
export const DESIGN_FILE_NAME = DESIGN_FILE;
