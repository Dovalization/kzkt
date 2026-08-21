import "server-only";

import { claimsToBeADesign, discoverDesigns } from "kzkt/design/format/discover";
import {
  fromDesignDocument,
  fromWorkloadDocument,
  LAYOUT_FILE,
  WORKLOAD_FILE,
} from "kzkt/design/format/document";
import { parseDesignText, parseLayoutText, parseWorkloadText } from "kzkt/design/format/text";

import { directoryOf } from "@/git-provider/design-path";
import { NOT_MODIFIED } from "@/git-provider/port";
import { scanForDesigns } from "@/git-provider/tree";

import type { GitProviderPort } from "@/git-provider/port";
import type { Provenance } from "@/git-provider/provenance";
import type { Repository } from "@/git-provider/repository";
import type { Design } from "kzkt/design/design";
import type { WorkloadSpec } from "kzkt/simulation/workload";

/**
 * A repository's designs, and one design's contents.
 *
 * The two halves of "read", kept together because they share the walk: finding
 * what is there means reading it, since `discoverDesigns` decides by the
 * `schema:` line inside the file rather than by the name outside it.
 */

/** One design found in a repository, as a list row. */
export interface FoundDesign {
  /** The directory holding the three files, `""` at the repository root. */
  directory: string;
  designPath: string;
  title: string;
  /** True when the file claims to be ours and then does not parse. */
  broken: boolean;
}

export interface RepositoryScan {
  designs: FoundDesign[];
  /**
   * False when the provider truncated the tree. **Not an error** — the designs
   * found are real; the list is a floor rather than a count.
   */
  complete: boolean;
}

/**
 * Every design in a repository at a ref.
 *
 * The cost shape, stated where it is paid: one tree call, then one read per
 * path named `design.yaml`. `docs/MILESTONE-30.md` files "what this costs on a
 * monorepo" as a gate question rather than pretending the reads are free.
 *
 * Reads run concurrently because they are independent and a serial walk of
 * twenty files is twenty round trips end to end. The rate limiter is the
 * provider's; this is the read budget, which is the generous one.
 */
export async function scanRepository(
  port: GitProviderPort,
  repository: Repository,
  ref: string,
): Promise<RepositoryScan | undefined> {
  const listing = await port.listTree(repository, ref);
  // Nothing to scan is not an empty scan. A repository that does not exist, or
  // that this credential cannot see, must not render as one holding no designs.
  if (!listing) return undefined;

  const scan = scanForDesigns(listing);

  const candidates = await Promise.all(
    scan.paths.map(async (path) => {
      const file = await port.readFile(repository, ref, path);
      // `NOT_MODIFIED` is unreachable here — no etag was sent — and is narrowed
      // rather than cast, because the union is the port's and this is the
      // caller that has to prove it read it.
      if (file === null || file === NOT_MODIFIED) return undefined;
      return { path, text: file.text };
    }),
  );

  const present = candidates.filter((candidate) => candidate !== undefined);

  // Two filters, and the order is the point. `claimsToBeADesign` decides
  // whether a file is OURS — somebody else's `design.yaml` is skipped in
  // silence. Only after that does a parse failure become a thing to report,
  // because a file that claims to be ours and then does not parse is a broken
  // design rather than a stranger's file.
  const ours = present.filter((candidate) => claimsToBeADesign(candidate.text));
  const discovered = discoverDesigns(ours.map(({ path, text }) => ({ path, text })));

  const textByPath = new Map(ours.map((candidate) => [candidate.path, candidate.text]));

  return {
    complete: scan.complete,
    designs: discovered.map((design) => {
      const text = textByPath.get(design.designPath) ?? "";
      const parsed = safeParseDesign(text);

      return {
        directory: design.directory,
        designPath: design.designPath,
        // The path is the fallback rather than "Untitled": a broken file still
        // has a location, and that is what somebody needs to go fix it.
        title: parsed?.document.title ?? design.designPath,
        broken: parsed === undefined,
      };
    }),
  };
}

/** A design opened from a repository, with what its file said about itself. */
export interface OpenedDesign {
  design: Design;
  workload: WorkloadSpec | undefined;
  provenance: Provenance;
}

/**
 * One design, from its three files.
 *
 * `layout.yaml` and `workload.yaml` are optional and their absence is not a
 * failure: invariant 5 says deleting `layout` entirely must leave a valid,
 * simulable design, and invariant 4 keeps the workload out of the document
 * altogether. A directory with only `design.yaml` in it is a complete design.
 *
 * The three are read concurrently rather than in sequence — they are one
 * logical read, and the atomicity that matters is on the WRITE side, where
 * Phase 31's `writeCommit` takes a file set so a reader cannot see a layout
 * referencing nodes that do not exist yet.
 */
export async function openDesign(
  port: GitProviderPort,
  repository: Repository,
  ref: string,
  designPath: string,
): Promise<OpenedDesign | undefined> {
  // Through the same helper the write path uses, so a design read from a
  // directory and written back to one cannot disagree about where that is.
  const directory = directoryOf(designPath);
  const at = directory === "" ? "" : `${directory}/`;

  const [designFile, layoutFile, workloadFile] = await Promise.all([
    port.readFile(repository, ref, designPath),
    port.readFile(repository, ref, `${at}${LAYOUT_FILE}`),
    port.readFile(repository, ref, `${at}${WORKLOAD_FILE}`),
  ]);

  if (designFile === null || designFile === NOT_MODIFIED) return undefined;

  const parsed = safeParseDesign(designFile.text);
  if (!parsed) return undefined;

  const layout =
    layoutFile === null || layoutFile === NOT_MODIFIED
      ? undefined
      : safeParse(() => parseLayoutText(layoutFile.text))?.document;

  const workload =
    workloadFile === null || workloadFile === NOT_MODIFIED
      ? undefined
      : safeParse(() => parseWorkloadText(workloadFile.text))?.document;

  return {
    design: fromDesignDocument(parsed.document, layout),
    workload: workload === undefined ? undefined : fromWorkloadDocument(workload),
    // Read off the DOCUMENT, because `fromDesignDocument` drops both fields on
    // the way into the model — `provenance.ts` has the reasoning.
    provenance: {
      writtenBy: parsed.document.meta?.writtenBy,
      migratedFrom: parsed.migratedFrom,
    },
  };
}

/**
 * The parsers throw on a malformed file, which is right for a CLI that should
 * exit non-zero and wrong for a page that should say which file is broken. One
 * boundary, converted once.
 */
const safeParse = <T>(parse: () => T): T | undefined => {
  try {
    return parse();
  } catch {
    return undefined;
  }
};

const safeParseDesign = (text: string) => safeParse(() => parseDesignText(text));
