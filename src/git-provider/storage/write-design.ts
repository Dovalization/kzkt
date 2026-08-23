import "server-only";

import { DESIGN_FILE, toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";

import type { CommitFile } from "@/git-provider/port";
import type { Design } from "kzkt/design/design";
import type { WorkloadSpec } from "kzkt/simulation/workload";

/**
 * A design, as the file a commit carries.
 *
 * The mirror of `read-design.ts`, and the reason both exist server-side: this
 * is where a `Design` becomes bytes somebody will review in a pull request, so
 * `docs/FORMAT.md` is the contract rather than "whatever the YAML library
 * did". Everything about how those bytes look is `format/text.ts`'s; this only
 * decides which file it is.
 *
 * **A list of one, and it stays a list.** `writeCommit` takes a file set
 * because a commit carries a tree — that was true before a design needed three
 * files and is true now that it needs one. What went with the merge is the
 * ORDERING rule this function used to carry: `design.yaml` had to be first,
 * because GitHub cannot create a repository's first commit through the Git
 * Data API and the Contents API bootstrap writes `files[0]` alone, so a reader
 * arriving between the two commits would otherwise have seen a layout naming
 * nodes that did not exist yet. One file, one write, and the window is gone.
 */
export function designFiles(
  directory: string,
  design: Design,
  workload: WorkloadSpec,
): CommitFile[] {
  // `""` for a design at the repository root, where a joined path must not
  // start with a slash — git has no leading slash on a tree path.
  const at = directory === "" ? "" : `${directory.replace(/\/$/, "")}/`;

  return [{ path: `${at}${DESIGN_FILE}`, text: toDesignText(toDesignDocument(design, workload)) }];
}
