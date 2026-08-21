import "server-only";

import {
  DESIGN_FILE,
  LAYOUT_FILE,
  toDesignDocument,
  toLayoutDocument,
  toWorkloadDocument,
  WORKLOAD_FILE,
} from "kzkt/design/format/document";
import { toDesignText, toLayoutText, toWorkloadText } from "kzkt/design/format/text";

import type { CommitFile } from "@/git-provider/port";
import type { Design } from "kzkt/design/design";
import type { WorkloadSpec } from "kzkt/simulation/workload";

/**
 * A design, as the files a commit carries.
 *
 * The mirror of `read-design.ts`, and the reason both exist server-side: this
 * is where a `Design` becomes bytes somebody will review in a pull request, so
 * `docs/FORMAT.md` is the contract rather than "whatever the YAML library
 * did". Everything about how those bytes look is `format/text.ts`'s; this only
 * decides which files there are.
 */

/**
 * Every file a write of this design touches.
 *
 * **`design.yaml` is FIRST, and the order is load-bearing rather than tidy.**
 * GitHub cannot create a repository's first commit through the Git Data API —
 * it answers 409 on an empty repository — so the adapter bootstraps one through
 * the Contents API, which writes a single file: `files[0]`. A reader who
 * arrives between that commit and the one carrying the sidecars sees a design
 * with no layout and no workload, which invariants 5 and 4 both call complete.
 * Put the layout first and that same reader sees one referencing nodes that do
 * not exist.
 *
 * **`layout.yaml` is absent when the design has no layout, and its absence
 * means "unchanged" rather than "empty".** Invariant 5 says deleting `layout`
 * entirely must leave a valid, simulable design, so a design with none is
 * complete — and a commit that omitted the file while an old one sat in the
 * repository leaves the old one alone. That is deliberate for this phase:
 * removing a file needs a tree entry with a null sha, which is a deletion path
 * with no caller yet, and a stale layout entry keyed by a node id that no
 * longer exists is read by nothing.
 */
export function designFiles(
  directory: string,
  design: Design,
  workload: WorkloadSpec,
): CommitFile[] {
  // `""` for a design at the repository root, where a joined path must not
  // start with a slash — git has no leading slash on a tree path.
  const at = directory === "" ? "" : `${directory.replace(/\/$/, "")}/`;

  const layout = toLayoutDocument(design);

  return [
    { path: `${at}${DESIGN_FILE}`, text: toDesignText(toDesignDocument(design)) },
    { path: `${at}${WORKLOAD_FILE}`, text: toWorkloadText(toWorkloadDocument(workload)) },
    ...(layout === undefined ? [] : [{ path: `${at}${LAYOUT_FILE}`, text: toLayoutText(layout) }]),
  ];
}
