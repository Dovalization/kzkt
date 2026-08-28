import { claimsToBeADesign, discoverDesigns, toDesignName } from "kzkt/design/format/discover";
import { parseDesignText } from "kzkt/design/format/text";

/**
 * What a repository's files say about the designs in them.
 *
 * **Pure, and that is why it is its own module.** It was the second half of a
 * `server-only` module that read files through the provider's REST API; the
 * reading moved into the browser at Phase 39.5, and the deciding did not have
 * to move anywhere — it never needed a credential, a network or a `fetch`, only
 * a list of paths and their contents. `docs/MILESTONE-39.5.md`
 */

export interface FoundDesign {
  designPath: string;
  /** Its identity, and what a link carries: the path without its extension. */
  name: string;
  title: string;
  /** True when the file claims to be ours and then does not parse. */
  broken: boolean;
}

export interface RepositoryScan {
  designs: FoundDesign[];
  /**
   * False when the listing was cut short. **Not an error** — the designs found
   * are real; the list is a floor rather than a count.
   *
   * It was the provider truncating a tree response, and a clone cannot truncate:
   * the files are simply there. Kept because the shape is what
   * `designs-in-repository.tsx` renders honesty from, and because a listing
   * that CAN be partial may return — a shallow clone would be one.
   */
  complete: boolean;
}

/**
 * `parseDesignText` throws on a malformed file, which is right for a CLI that
 * should exit non-zero and wrong for a page that should say which file is
 * broken. One boundary, converted once.
 */
const safeParseDesign = (text: string) => {
  try {
    return parseDesignText(text);
  } catch {
    return undefined;
  }
};

/**
 * The designs among these files.
 *
 * **Two filters, and the order is the point.** `claimsToBeADesign` decides
 * whether a file is OURS — somebody else's `*.design.yaml` is skipped in
 * silence. Only after that does a parse failure become a thing to report,
 * because a file that claims to be ours and then does not parse is a broken
 * design rather than a stranger's file.
 */
export const scanDesigns = (
  files: readonly { path: string; text: string }[],
  complete = true,
): RepositoryScan => {
  const ours = files.filter((file) => claimsToBeADesign(file.text));
  const discovered = discoverDesigns(ours.map(({ path, text }) => ({ path, text })));
  const textByPath = new Map(ours.map((file) => [file.path, file.text]));

  return {
    complete,
    designs: discovered.map((design) => {
      const parsed = safeParseDesign(textByPath.get(design.designPath) ?? "");

      return {
        designPath: design.designPath,
        name: toDesignName(design.designPath),
        // The path is the fallback rather than "Untitled": a broken file still
        // has a location, and that is what somebody needs to go fix it.
        title: parsed?.document.title ?? design.designPath,
        broken: parsed === undefined,
      };
    }),
  };
};
