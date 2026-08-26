import "server-only";

import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";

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

/**
 * A design file re-emitted from what its text parses as, or `undefined` when it
 * is not a design at all.
 *
 * **What a replayed commit sends.** A push carries the bytes a local commit
 * holds, and a Server Action must not put a client's bytes into somebody's
 * repository unread — so the text is parsed as a design and written back out by
 * the emitter above. The format is deterministic, so a file this app wrote
 * comes back byte-identical and git stores no change; anything else is refused
 * here rather than committed. `docs/MILESTONE-33.md`
 *
 * **The workload is passed through as present or absent, never defaulted.**
 * `designFile` above requires one because its caller holds a live pair and
 * forgetting it would delete somebody's traffic. This caller holds a FILE, where
 * having no `workload:` section is a state the format allows on purpose — and
 * inventing one would put a section in a commit that nobody wrote.
 *
 * `parseDesignText` throws on anything that is not a valid document, which is
 * the validation: it is a Zod parse of `DesignDocument` under the hood.
 */
export const canonicalDesignFile = (path: string, text: string): CommitFile | undefined => {
  try {
    const parsed = parseDesignText(text);
    return {
      path,
      text: toDesignText(
        toDesignDocument(fromDesignDocument(parsed.document), toWorkload(parsed.document)),
      ),
    };
  } catch {
    return undefined;
  }
};
