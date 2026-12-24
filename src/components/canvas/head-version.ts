import { toCanonicalJson } from "kzkt/design/canonical-form";
import { diffDesigns } from "kzkt/design/diff";

import { TRAFFIC_CHANGE } from "@/design/merge-beside";
import { readBlobAt } from "@/workspace/storage/working-tree";

import { describeChanges } from "./describe-changes";
import { type DesignFile, parseDesignFile } from "./design-file";
import { components } from "./registry";

import type { RepositoryHome } from "@/app/scenes";
import type { DesignStore } from "@/design/store";

export interface HeadVersion {
  /** Reads the design at a commit, once for each commit: an edit moves none. */
  loadCommit: (commitOid: string | undefined) => Promise<void>;
  /** The name that git gives the file there, or nothing where the commit has none. */
  readBlobOid: () => string | undefined;
  /** What the next commit changes, in the words of the commit log. */
  listDraftLines: () => string[];
}

/** The design as the last commit has it, which a status and a draft message compare the board with. */
export const createHeadVersion = (
  store: DesignStore,
  { workspaceId, repositoryId, designPath }: RepositoryHome,
): HeadVersion => {
  const head: { oid: string | undefined; blobOid: string | undefined; file: DesignFile } = {
    oid: undefined,
    blobOid: undefined,
    file: undefined,
  };

  return {
    loadCommit: async (oid) => {
      if (oid === head.oid) return;
      const blob =
        oid === undefined
          ? undefined
          : await readBlobAt(workspaceId, repositoryId, oid, designPath);
      Object.assign(head, { oid, blobOid: blob?.oid, file: parseDesignFile(blob?.text) });
    },
    readBlobOid: () => head.blobOid,
    listDraftLines: () => {
      if (head.file === undefined) return [];

      const { design, workload } = store.getState();
      const isTrafficSame = toCanonicalJson(head.file.workload) === toCanonicalJson(workload);
      return [
        ...describeChanges(
          diffDesigns(head.file.design, design),
          head.file.design,
          design,
          components,
          workload.requestClasses,
        ),
        // The workload is in the file and not in the design (invariant 4), so the diff cannot see it.
        ...(isTrafficSame ? [] : [TRAFFIC_CHANGE]),
      ];
    },
  };
};
