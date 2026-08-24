import { commitDesign } from "@/app/repositories/actions";
import { draftCheckpointMessage } from "@/git-provider/commit-message";
import { syncStateFrom } from "@/git-provider/sync-state";
import { startAutosave } from "@/storage/design/autosave";

import type { RepositoryHome } from "@/app/scenes";
import type { DraftMessage } from "@/git-provider/commit-message";
import type { CommitResult } from "@/git-provider/port";
import type { SyncState } from "@/git-provider/sync-state";
import type { DesignStore } from "kzkt/design/store";

/**
 * The sink that turns edits into commits.
 *
 * `startAutosave` unchanged, with a different `save` — which is the whole
 * reason it takes one as a parameter, and the reason this phase adds a sink
 * rather than a second scheduler. What differs is the cadence and what a
 * failure means.
 *
 * **Thirty seconds, with a floor.** `docs/MILESTONE-31.md` has the arithmetic
 * and it is per REQUEST rather than per commit: an atomic three-file commit is
 * three of GitHub's 500 content-generating requests an hour, so 120 commits an
 * hour is 360 of them. Twenty seconds would have been over the limit.
 */

/** Everything the indicator draws, in one value. */
export interface SyncSnapshot {
  state: SyncState;
  lastResult: CommitResult | undefined;
  droppedOnRebase: number;
  /** The commit the next write will be built on. Moves with every commit. */
  basedOn: string;
}

export const initialSnapshot = (headSha: string): SyncSnapshot => ({
  state: "clean",
  lastResult: undefined,
  droppedOnRebase: 0,
  basedOn: headSha,
});

export interface Committer {
  stop(): void;
  /**
   * Commit now, with an authored message, whatever the debounce is waiting for.
   *
   * The escape hatch that makes a thirty-second window acceptable: a person has
   * a way to say "make this durable", and it is the same gesture that writes a
   * message somebody will meet in a log.
   */
  checkpoint(message: string): Promise<void>;
  /** The message a checkpoint opens with, drafted from what was done. */
  draftMessage(): DraftMessage;
  /** Adopt a head this client did not write — a refresh brought a newer one. */
  rebasedOnto(sha: string): void;
  /** The commit the next write builds on, so a refresh can tell if it moved. */
  basedOn(): string;
}

const COMMIT_DEBOUNCE_MS = 30_000;

export function createCommitter(
  store: DesignStore,
  home: RepositoryHome,
  report: (snapshot: SyncSnapshot) => void,
): Committer {
  /*
   * The one piece of mutable state here, held in a const-owned object rather
   * than in bindings that reassign. It is genuinely mutable: the parent for the
   * next commit is whatever the last one produced, and there is no render to
   * hang it off — the sink outlives any particular one.
   */
  const at: SyncSnapshot = initialSnapshot(home.headSha);

  const target = {
    gitProvider: home.gitProvider,
    host: home.host,
    projectPath: home.projectPath,
    designPath: home.designPath,
    branch: home.branch,
  };

  const publish = (over: Partial<SyncSnapshot>, isCommitting = false) => {
    Object.assign(at, over);
    report({
      ...at,
      state: syncStateFrom({
        hasUnsavedWork: store.getState().persistedThrough < tipOf(store),
        isCommitting,
        lastResult: at.lastResult,
        droppedOnRebase: at.droppedOnRebase,
      }),
    });
  };

  const write = async (
    design: unknown,
    workload: unknown,
    entries: Parameters<typeof commitDesign>[4],
    message?: string,
  ) => {
    publish({}, true);

    const answer = await commitDesign(target, design, workload, at.basedOn, entries, message);

    if (!answer.success) {
      publish({ lastResult: { outcome: "failed", reason: answer.message } });
      return null;
    }

    const { result, sha } = answer.data;
    publish({ lastResult: result, ...(sha === undefined ? {} : { basedOn: sha }) });

    /*
     * Rows only when the commit landed. `null` leaves every entry pending, so
     * the next flush carries them again — which is exactly right for `stale`
     * (the work still has to go somewhere) and for a failure (it never went).
     */
    if (result.outcome !== "committed") return null;
    return entries.map((entry) => ({
      logPosition: entry.logPosition,
      // The repository has no clock this side can read, and nothing displays
      // this for a repo-backed design — the git log is the record now.
      createdAt: new Date().toISOString(),
    }));
  };

  const stop = startAutosave(
    store,
    (document) => write(document.design, document.workload, document.history),
    {
      debounceMs: COMMIT_DEBOUNCE_MS,
      floorMs: COMMIT_DEBOUNCE_MS,
      onlyWhenLogPending: true,
    },
  );

  /*
   * `dirty` is a state BETWEEN writes, so it cannot be published by writing.
   *
   * The first build only republished inside `write`, which meant the indicator
   * said "Committed" for the entire thirty seconds during which the work was
   * not committed — the exact window the indicator exists to cover, showing the
   * exact opposite of the truth. Found by editing a real design and watching
   * the header not change.
   *
   * So the store is subscribed to directly, the same way `startAutosave` is and
   * for the same reason: a background fact about the document should not depend
   * on a render happening.
   *
   * **`persistedThrough` is in the test for the mirror-image reason**, and that
   * one shipped: `markPersisted` runs in `startAutosave`'s `.then`, strictly
   * AFTER `save` resolves — so `write`'s last `publish` reads a
   * `persistedThrough` that is still behind the tip and reports `dirty` on a
   * commit that landed. Nothing published again, because a commit changes
   * neither `design` nor `workload`, and the indicator stuck on "Uncommitted"
   * until the next edit. Found by committing a real design to a real repository
   * and reading the header against the git log.
   */
  const unsubscribe = store.subscribe((state, previous) => {
    if (
      state.design === previous.design &&
      state.workload === previous.workload &&
      state.persistedThrough === previous.persistedThrough
    ) {
      return;
    }
    publish({});
  });

  return {
    stop: () => {
      unsubscribe();
      stop();
    },

    async checkpoint(message: string) {
      const state = store.getState();
      await write(state.design, state.workload, pendingOf(store), message);
    },

    draftMessage: () => draftCheckpointMessage(pendingOf(store)),

    basedOn: () => at.basedOn,

    rebasedOnto(sha: string) {
      // A refresh brought a document this client did not write. The next commit
      // is built on THAT, and whatever refused before is no longer the story.
      publish({ basedOn: sha, lastResult: undefined });
    },
  };
}

/** One past the last entry the store holds, which is what "has work" compares. */
const tipOf = (store: DesignStore): number => {
  const state = store.getState();
  return state.history.at(-1)?.logPosition ?? state.basePosition;
};

const pendingOf = (store: DesignStore) => {
  const state = store.getState();
  return state.history.filter((entry) => entry.logPosition > state.persistedThrough);
};
