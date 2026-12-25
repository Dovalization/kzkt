import { AppFailure } from "@/shared/errors/app-failure";

export interface WriteQueue {
  /** Work that nobody waits for. Its failure goes to the queue's own reporter. */
  enqueue: (work: () => Promise<void>) => Promise<void>;
  /**
   * Work that somebody asked for and waits for. It takes its turn as any write does, and its caller
   * is told where it fails: the queue would swallow that, and the caller say it was done.
   */
  runInQueue: (work: () => Promise<void>) => Promise<void>;
  /** A step of git: `runInQueue`, at a time when no other tab makes one in this repository. */
  runGitStep: (step: () => Promise<void>) => Promise<void>;
  /** An answer of the conflict dialog takes more than one turn, and `stop` waits for all of them. */
  addAnswer: <T>(answer: Promise<T>) => Promise<T>;
  /** Ends when the work in it is done. What comes after it changes no file. */
  stop: () => Promise<void>;
  isStopped: () => boolean;
}

/**
 * The order in which one binding works on the files.
 *
 * Writes are chained rather than fired. Two edits in flight at once could land in either order, and
 * the loser would be the file left on disk — a last-write-wins race where "last" is whichever
 * IndexedDB transaction finished second.
 */
export const createWriteQueue = (
  onFailure: (error: unknown) => void,
  runInTurn: (step: () => Promise<void>) => Promise<void>,
): WriteQueue => {
  const state = { tail: Promise.resolve(), isStopped: false };
  const answers = new Set<Promise<unknown>>();

  const enqueue = (work: () => Promise<void>): Promise<void> => {
    // The files are another binding's now, or another tab's.
    if (state.isStopped) return state.tail;
    // Swallowed on purpose: throwing here breaks the chain for every LATER write, and the previous
    // file is still intact either way.
    state.tail = state.tail.then(work).catch(onFailure);
    return state.tail;
  };

  const stop = async (): Promise<void> => {
    const { tail } = state;
    await Promise.allSettled([tail, ...answers]);
    if (state.tail !== tail || answers.size > 0) {
      await stop();
      return;
    }
    state.isStopped = true;
  };

  const runInQueue = async (work: () => Promise<void>): Promise<void> => {
    if (state.isStopped) throw new AppFailure("change-in-progress");
    const outcome: { refusal?: Error } = {};
    await enqueue(async () => {
      try {
        await work();
      } catch (error) {
        outcome.refusal = error instanceof Error ? error : new Error(String(error));
      }
    });
    if (outcome.refusal !== undefined) throw outcome.refusal;
  };

  return {
    enqueue,
    runInQueue,
    runGitStep: (step) => runInQueue(() => runInTurn(step)),
    addAnswer: (answer) => {
      answers.add(answer);
      return answer.finally(() => answers.delete(answer));
    },
    stop,
    isStopped: () => state.isStopped,
  };
};
