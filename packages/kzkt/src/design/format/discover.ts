/**
 * Which files in a tree are designs — FORMAT §2, minus the walking.
 *
 * **Nothing here touches a disk, and that is the whole shape of it.** The
 * context is fenced against `node:*`, and a Git provider adapter reads a tree
 * over HTTP rather than off a filesystem anyway, so a module that globbed would
 * be unusable by half the callers it is for. What is genuinely ours is the
 * RULE: given a listing of paths and their contents, which of them are designs.
 * The caller supplies the listing.
 *
 * Phase 19 left this at its gate — it was in that milestone's shape and in none
 * of its steps, and not buildable where the shape put it. `kzkt check` is the
 * first caller that walks a tree, so it lands here, as the pure half.
 */

/**
 * The extension, and it is a double one on purpose.
 *
 * `.design.yaml` reads as what the file is, where a `.kzkt.yaml` would read as
 * branding — and every editor and schema-mapping already keys off `.yaml`, so
 * the part in front is a name rather than a format nobody handles. It replaced
 * a fixed design.yaml inside a directory when a design stopped needing
 * sidecars to keep together. Phase 31.5.
 */
export const DESIGN_EXTENSION = ".design.yaml";

/**
 * A path a caller should read, by NAME alone.
 *
 * The `length >` is not defensive noise: a file called exactly `.design.yaml`
 * ends with the extension and names the empty design, which §3 has no way to
 * spell — its identity would be `""`, and two of them in one repository would
 * be one design.
 */
export const isDesignPath = (path: string): boolean =>
  path.length > DESIGN_EXTENSION.length && path.endsWith(DESIGN_EXTENSION);

/** The design a path names — the path without its extension. §3. */
export const toDesignName = (path: string): string => path.slice(0, -DESIGN_EXTENSION.length);

/** And back. The two are exact inverses, which is what lets a name be a URL. */
export const toDesignPath = (name: string): string => `${name}${DESIGN_EXTENSION}`;

/** A candidate the caller found: a path that ends in the extension, and its text. */
export interface DesignCandidate {
  /** Relative to whatever root the caller walked. Used verbatim in reports. */
  path: string;
  text: string;
}

/** One design found in a listing. */
export interface DiscoveredDesign {
  designPath: string;
}

/**
 * Content-based, never name-based.
 *
 * The extension is a prefilter and the schema line is the answer — another tool
 * may own a `.design.yaml`, and nothing but the line inside can say whether a
 * file is ours. Read off the raw text rather than through the parser: a
 * candidate that is somebody else's file should be skipped in silence, and
 * running it through Zod first would turn "not ours" into a parse failure to
 * explain away.
 *
 * Deliberately lax about the rest of the document. This answers "is this ours",
 * and a file that claims to be ours and then does not parse is a REPORTED
 * failure — the caller needs those two outcomes to stay separate.
 */
// `sdc/design@N` too: an old file is ours, and its reader refuses it by name (§2).
// Column 0, because a top-level key of a block mapping is the only line that starts there.
const TOP_LEVEL_DESIGN_SCHEMA =
  /^schema:[ \t]*(["']?)(?:kzkt|sdc)\/design@[1-9][0-9]*\1(?:[ \t]+#.*)?[ \t]*$/;
const DOCUMENT_START = /^---(?:[ \t]|$)/;
const DOCUMENT_END = /^\.\.\.(?:[ \t]|$)/;
const PREAMBLE_LINE = /^(?:[ \t]*(?:#.*)?|%.*)$/;

const readFirstDocumentLines = (text: string): string[] => {
  const lines = text.split(/\r\n|\r|\n/);
  const firstContentLine = lines.find((line) => !PREAMBLE_LINE.test(line)) ?? "";
  const bodyStartIndex = DOCUMENT_START.test(firstContentLine)
    ? lines.indexOf(firstContentLine) + 1
    : 0;
  const body = lines.slice(bodyStartIndex);
  const bodyEndIndex = body.findIndex(
    (line) => DOCUMENT_START.test(line) || DOCUMENT_END.test(line),
  );

  return bodyEndIndex === -1 ? body : body.slice(0, bodyEndIndex);
};

export const claimsToBeADesign = (text: string): boolean =>
  readFirstDocumentLines(text).some((line) => TOP_LEVEL_DESIGN_SCHEMA.test(line));

/** The candidates that are ours. */
export const discoverDesigns = (candidates: readonly DesignCandidate[]): DiscoveredDesign[] =>
  candidates
    .filter((candidate) => claimsToBeADesign(candidate.text))
    .map((candidate) => ({
      designPath: candidate.path,
    }));
