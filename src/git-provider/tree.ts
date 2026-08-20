import { DESIGN_FILE_NAME } from "kzkt/design/format/discover";

import type { TreeEntry, TreeListing } from "@/git-provider/port";

/**
 * Which paths in a tree are worth reading.
 *
 * **The name is a prefilter and never an answer.** `discoverDesigns` decides by
 * the `schema:` line inside the file, because `design.yaml` is a generic enough
 * name for another tool to own one — and it takes `{ path, text }`, so knowing
 * whether a repository holds a design means READING the candidates, not listing
 * them.
 *
 * That is the shape of the cost, stated once: one tree call finds the
 * name-matches, and every match is a read. Fine for a repository of designs,
 * and something to watch on a monorepo — `docs/MILESTONE-30.md` files it as a
 * gate question rather than pretending it is free.
 */

/** A blob whose file name is ours, wherever in the tree it sits. */
const isCandidate = (entry: TreeEntry): boolean =>
  entry.type === "blob" &&
  (entry.path === DESIGN_FILE_NAME || entry.path.endsWith(`/${DESIGN_FILE_NAME}`));

/**
 * Sorted, because the order a provider returns a tree in is not a promise it
 * makes, and a list that reshuffles between visits reads as a bug.
 */
export const designCandidatePaths = (listing: TreeListing): string[] =>
  listing.entries
    .filter(isCandidate)
    .map((entry) => entry.path)
    .sort();

/**
 * What a truncated tree means for the answer, as a value rather than a caveat
 * somebody remembers to print.
 *
 * `complete: false` is not an error and must not be rendered as one — the
 * designs found are real designs. What it says is that the list is a floor, and
 * the surface owes the reader that sentence rather than a number it cannot
 * stand behind.
 */
export interface CandidateScan {
  paths: string[];
  complete: boolean;
}

export const scanForDesigns = (listing: TreeListing): CandidateScan => ({
  paths: designCandidatePaths(listing),
  complete: !listing.truncated,
});
