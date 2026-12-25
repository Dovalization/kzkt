import { toCanonicalDesignForm, toCanonicalJson } from "kzkt/design/canonical-form";
import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText, toDesignText, tryParseDesignText } from "kzkt/design/format/text";

import { AppFailure } from "@/shared/errors/app-failure";

import type { Design } from "kzkt/design/design";
import type { FileSlip } from "kzkt/design/format/slips";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * A design as a file, in both directions.
 *
 * Lifted out of `repository-binding.ts` when that file hit its line budget, and
 * it is a seam rather than a shelf: everything else there is stateful — a
 * queue, a snapshot, a subscription — and this pair is a pure codec that
 * happens to be called from all of it. FORMAT is what it implements.
 */

interface ParsedDesignFile {
  design: Design;
  workload: WorkloadInput | undefined;
  /** What the file says and nothing reads. */
  slips: readonly FileSlip[];
}

/**
 * The document a working-tree file holds, or nothing when there is none to
 * hold — the file is absent, or it does not parse.
 *
 * Both answer the same way because both mean the same thing to a caller: do
 * not touch the board. Absence arrives here since `readFile` stopped throwing
 * for it, which is what stopped it being reported as a storage failure.
 */
export const parseDesignFile = (text: string | undefined): ParsedDesignFile | undefined => {
  if (text === undefined) return undefined;

  try {
    const parsed = parseDesignText(text);
    return {
      design: fromDesignDocument(parsed.document),
      workload: toWorkload(parsed.document),
      slips: parsed.slips,
    };
  } catch {
    return undefined;
  }
};

/**
 * Throws where a version has the design and this build cannot read it, before that version replaces
 * anything. A board that stays as it was over such a file writes the old design over it.
 */
export const assertReadableVersion = (text: string | undefined, branch: string): void => {
  if (text === undefined) return;
  const parsed = tryParseDesignText(text);
  if (parsed.kind === "unreadable") {
    throw new AppFailure("version-unreadable", { branch }, parsed.reason);
  }
};

/** The bytes a working tree should hold for this document. */
export const buildDesignFile = (design: Design, workload: WorkloadInput): string =>
  toDesignText(toDesignDocument(design, workload));

export type DesignFile = ParsedDesignFile | undefined;

/**
 * Whether two files differ in their sidecars and nowhere else.
 *
 * `layout` and `routes` are what `canonicalDesignForm` leaves out (invariant
 * 5), so a move or a redrawn edge is the whole of the difference when the
 * forms agree. The workload is in the file too, so it has to agree as well.
 * A file that is absent or does not parse differs in more than a sidecar.
 */
export const isSidecarOnlyDifference = (before: DesignFile, after: DesignFile): boolean =>
  before !== undefined &&
  after !== undefined &&
  toCanonicalDesignForm(before.design) === toCanonicalDesignForm(after.design) &&
  toCanonicalJson(before.workload) === toCanonicalJson(after.workload);

/** A design under another design's sidecars, so a move survives taking a version. */
export const withSidecars = (design: Design, sidecars: Design): Design => ({
  ...design,
  ...(sidecars.layout === undefined ? {} : { layout: sidecars.layout }),
  ...(sidecars.routes === undefined ? {} : { routes: sidecars.routes }),
});
