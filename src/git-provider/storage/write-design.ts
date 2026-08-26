import "server-only";

import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";

import type { CommitFile } from "@/git-provider/port";
import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * A design, as the file a commit carries.
 *
 * The mirror of `read-design.ts`, and the reason both exist server-side: this
 * is where a `Design` becomes bytes somebody will review in a pull request, so
 * `docs/FORMAT.md` is the contract rather than "whatever the YAML library
 * did". Everything about how those bytes look is `format/text.ts`'s.
 *
 * **The workload is a separate argument because it is a separate thing**
 * (invariant 4), and passing it is not optional here: `fromDesignDocument`
 * leaves it behind on the way in, so a caller that forgot would delete
 * somebody's traffic and call it a save.
 *
 * It returns ONE file, and the caller wraps it. `writeCommit` still takes a
 * set, because a commit carries a tree — a rename, a delete, or a design beside
 * a `.gitattributes` are all one commit touching several paths.
 */
export const designFile = (
  designPath: string,
  design: Design,
  workload: WorkloadInput,
): CommitFile => ({
  path: designPath,
  text: toDesignText(toDesignDocument(design, workload)),
});
