import { settle, TRAFFIC_CHANGE } from "@/design/merge-beside";
import { findReversalPlace, removeCancelledEntries, type ReplayedEdit } from "@/design/reconcile";

import { buildDesignFile } from "./design-file";

import type { DesignFileContent } from "@/design/merge-beside";
import type { DesignStore } from "@/design/store";
import type { Design } from "kzkt/design/design";
import type { HistoryEntry } from "kzkt/design/history";
import type { WorkloadInput } from "kzkt/simulation/workload";

interface StoreWrite {
  text: string;
  /**
   * Called once the text is on disk, whatever the disk had before. Where the board went on meanwhile,
   * or got another file, `hasAny` says so after it.
   */
  markWritten: () => void;
}

export interface UnwrittenEdits {
  hasAny: () => boolean;
  /** The text of the store now, and the way to say that it arrived. */
  buildWrite: () => StoreWrite;
  /** Puts a file from the disk on the board, under the edits that are not written yet. */
  load: (file: DesignFileContent) => void;
}

/** What of the store is on disk: the log it belongs to, the last entry of it, and the traffic. */
interface Mark {
  base: Design;
  position: number;
  /** A field that somebody types in changes the last entry and keeps its position. */
  entry: HistoryEntry | undefined;
  workload: WorkloadInput;
}

/**
 * The edits that are on the board and not on disk. One for each store, because a store can get a new
 * binding while the last one still writes.
 *
 * A write waits for its turn behind a sync or a switch of branch, and each of those puts another file
 * on the board. An edit made meanwhile is only in the store, so it is made again on the new file.
 * What does not apply there goes to `onNotApplied`, because it is lost work and somebody has to say so.
 */
export const createUnwrittenEdits = (
  store: DesignStore,
  onNotApplied: (labels: readonly string[]) => void = () => undefined,
): UnwrittenEdits => {
  const findMark = (): Mark => {
    const { base, history, basePosition, workload } = store.getState();
    const entry = history.at(-1);
    return { base, position: entry?.logPosition ?? basePosition, entry, workload };
  };
  const written = { mark: findMark() };

  const listEdits = (): ReplayedEdit[] => {
    const state = store.getState();
    const { mark } = written;
    const isSameLog = state.base === mark.base;
    const since = state.history.filter((entry) => !isSameLog || entry.logPosition > mark.position);
    const last = isSameLog
      ? state.history.find((entry) => entry.logPosition === mark.position)
      : undefined;

    // What came after it can take it back or give it back, and each of those needs the entry first.
    const edits =
      last === undefined || last === mark.entry ? removeCancelledEntries(since) : [last, ...since];
    return edits.map(({ command, label, logPosition }) => ({
      command,
      label,
      reversal: findReversalPlace(state, logPosition),
    }));
  };
  const hasNewWorkload = () => store.getState().workload !== written.mark.workload;

  return {
    hasAny: () =>
      store.getState().base !== written.mark.base || listEdits().length > 0 || hasNewWorkload(),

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
      const edits = listEdits();
      if (edits.length === 0 && !hasNewWorkload()) {
        store.getState().load(file.design, file.workload);
        written.mark = findMark();
        return;
      }

      const before = written.mark.workload;
      const theirs = file.workload ?? before;
      const traffic = settle(before, store.getState().workload, theirs);
      const isTrafficDropped = traffic.mine === "dropped";
      // A request class is in the traffic, so its edits go where the traffic goes.
      const classEdits = edits.filter(
        ({ reversal }) => isTrafficDropped && reversal?.requestClasses !== undefined,
      );
      const kept = edits.filter((edit) => !classEdits.includes(edit));

      const { dropped } = store.getState().replay(file.design, traffic.value, kept);
      // The disk has the file, so what was made again on it is not written yet.
      const { base, basePosition } = store.getState();
      written.mark = { base, position: basePosition, entry: undefined, workload: theirs };

      const droppedTraffic =
        classEdits.length > 0 ? classEdits.map(({ label }) => label) : [TRAFFIC_CHANGE];
      const lost = [...(isTrafficDropped ? droppedTraffic : []), ...dropped];
      if (lost.length > 0) onNotApplied(lost);
    },
  };
};
