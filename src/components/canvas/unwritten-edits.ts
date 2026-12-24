import { removeCancelledEntries } from "@/design/reconcile";

import { buildDesignFile } from "./design-file";

import type { DesignFileContent } from "@/design/merge-beside";
import type { DesignStore } from "@/design/store";
import type { WorkloadInput } from "kzkt/simulation/workload";

interface StoreWrite {
  text: string;
  /** Called once the text is on disk. */
  markWritten: () => void;
}

export interface UnwrittenEdits {
  hasAny: () => boolean;
  /** The text of the store now, and the way to say that it arrived. */
  buildWrite: () => StoreWrite;
  /** Puts a file from the disk on the board, under the edits that are not written yet. */
  load: (file: DesignFileContent) => void;
}

interface Mark {
  position: number;
  workload: WorkloadInput | undefined;
}

/**
 * The edits that are on the board and not on disk.
 *
 * A write waits for its turn behind a sync or a switch of branch, and each of those puts another file
 * on the board. An edit made meanwhile is only in the store, so it is made again on the new file.
 * What does not apply there goes to `onNotApplied`, because it is lost work and somebody has to say so.
 */
export const createUnwrittenEdits = (
  store: DesignStore,
  onNotApplied: (labels: readonly string[]) => void,
): UnwrittenEdits => {
  const findMark = (): Mark => {
    const { history, basePosition, workload } = store.getState();
    return { position: history.at(-1)?.logPosition ?? basePosition, workload };
  };
  const written = { mark: findMark() };

  const readUnwritten = () => {
    const { history, workload } = store.getState();
    const { mark } = written;
    return {
      edits: removeCancelledEntries(history.filter((entry) => entry.logPosition > mark.position)),
      hasNewWorkload: workload !== mark.workload,
    };
  };

  return {
    hasAny: () => {
      const { edits, hasNewWorkload } = readUnwritten();
      return edits.length > 0 || hasNewWorkload;
    },

    buildWrite: () => {
      const { design, workload } = store.getState();
      const mark = findMark();
      return {
        text: buildDesignFile(design, workload),
        markWritten: () => {
          written.mark = mark;
        },
      };
    },

    load: (file) => {
      const { edits, hasNewWorkload } = readUnwritten();
      if (edits.length === 0 && !hasNewWorkload) {
        store.getState().load(file.design, file.workload);
        written.mark = findMark();
        return;
      }

      const { workload } = store.getState();
      const keptWorkload = hasNewWorkload ? workload : (file.workload ?? workload);
      const { dropped } = store.getState().replay(file.design, keptWorkload, edits);
      // The disk has the file, so what was made again on it is not written yet.
      written.mark = {
        position: store.getState().basePosition,
        workload: hasNewWorkload ? undefined : store.getState().workload,
      };
      if (dropped.length > 0) onNotApplied(dropped);
    },
  };
};
