import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * A design as a file, in both directions.
 *
 * Lifted out of `repository-binding.ts` when that file hit its line budget, and
 * it is a seam rather than a shelf: everything else there is stateful — a
 * queue, a snapshot, a subscription — and this pair is a pure codec that
 * happens to be called from all of it. `docs/FORMAT.md` is what it implements.
 */

/**
 * The document a working-tree file holds, or nothing when there is none to
 * hold — the file is absent, or it does not parse.
 *
 * Both answer the same way because both mean the same thing to a caller: do
 * not touch the board. Absence arrives here since `readFile` stopped throwing
 * for it, which is what stopped it being reported as a storage failure.
 */
export const readDesignFile = (
  text: string | undefined,
): { design: Design; workload: WorkloadInput | undefined } | undefined => {
  if (text === undefined) return undefined;

  try {
    const parsed = parseDesignText(text);
    return {
      design: fromDesignDocument(parsed.document),
      workload: toWorkload(parsed.document),
    };
  } catch {
    return undefined;
  }
};

/** The bytes a working tree should hold for this document. */
export const writeDesignFile = (design: Design, workload: WorkloadInput): string =>
  toDesignText(toDesignDocument(design, workload));
