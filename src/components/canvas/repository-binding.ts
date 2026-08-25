import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";

import { commitDesign } from "@/app/repositories/actions";
import { draftCommitMessage } from "@/git-provider/commit-message";
import {
  type LocalRepositoryState,
  localRepositoryStateFrom,
  type PushOutcome,
} from "@/workspace/local-repository-state";
import { commit, head } from "@/workspace/storage/history";
import { markPushed, openWorkingCopy, remoteBaseOf } from "@/workspace/storage/working-copy";
import { changes, writeFile } from "@/workspace/storage/working-tree";

import type { RepositoryHome } from "@/app/scenes";
import type { DraftMessage } from "@/git-provider/commit-message";
import type { CommitOutcome } from "@/git-provider/port";
import type { FileChange } from "@/workspace/status";
import type { DesignStore } from "kzkt/design/store";

/**
 * What binds a design on the board to the repository it lives in.
 *
 * **Replaces Phase 31's commit sink, and the shape changed as much as the
 * name.** A "sink" was dataflow jargon for a thing edits flow into and commits
 * come out of, which described that phase accurately: there was no disk, so the
 * only way to make work durable was to commit it, and everything else —
 * WIP-versus-checkpoint, squashing, a thirty-second debounce, a floor, an
 * arithmetic of content-generating requests per hour — was scaffolding around
 * that absence.
 *
 * With a working tree there is no pipe. Saving is writing a file, committing is
 * something a person does, and what this module maintains is the RELATIONSHIP
 * between a document and a repository: the tree stays current, the state stays
 * known, and a commit happens when somebody asks. `docs/MILESTONE-32.md`
 *
 * **There is no timer in this file, and the absence is the deliverable.**
 */

/** Everything a caller draws, in one value. */
export interface RepositorySnapshot {
  state: LocalRepositoryState;
  /** What the working tree has that the last commit does not. */
  changes: FileChange[];
  droppedOnRebase: number;
  /** The remote commit the next push builds on. Moves with every push. */
  basedOn: string;
  /**
   * Why the last push could not be made, in words somebody can read.
   *
   * Translated here rather than carried as a `CommitResult`, for the same
   * reason `PushOutcome` exists: a retry delay in milliseconds and a provider's
   * reason string are the remote context's shape, and a component drawing a
   * sentence should not be the thing that knows how to phrase either.
   */
  failure: string | undefined;
}

export const initialSnapshot = (headSha: string): RepositorySnapshot => ({
  state: "saved",
  changes: [],
  droppedOnRebase: 0,
  basedOn: headSha,
  failure: undefined,
});

export interface RepositoryBinding {
  stop(): void;
  /**
   * Commit the working tree and push it, with a message somebody wrote.
   *
   * One gesture rather than two, because a local commit nobody pushed is work
   * that lives in one browser — the milestone's own risk section — and offering
   * "commit" without "push" would make that the default outcome of the most
   * common action. Pushing separately becomes possible in Phase 33, when a
   * workspace holds several repositories and a push has more than one meaning.
   */
  commit(message: string): Promise<void>;
  /** The message a commit dialog opens with, drafted from what was done. */
  draftMessage(): DraftMessage;
  /** Adopt a head this client did not write — a refresh brought a newer one. */
  rebasedOnto(sha: string): void;
  /** The commit the next push builds on, so a refresh can tell if it moved. */
  basedOn(): string;
  /** Resolves once the working copy exists and the first write has landed. */
  ready: Promise<void>;
}

/** The id a design's working copy lives under, stable across reloads. */
export const repositoryIdFor = (home: RepositoryHome): string =>
  `${home.gitProvider}-${home.host}-${home.projectPath}`.replace(/[^a-z0-9-]+/gi, "-");

/**
 * Git provider's answer, in the workspace's words.
 *
 * Four outcomes become three: `failed` and `rate-limited` are different facts
 * about a remote and the same fact about a working copy, and this is where that
 * collapse belongs. `components/` reads every context and is read by none,
 * which is why the translation lives here rather than in either of them.
 *
 * Exhaustive by construction — a fifth arm on `CommitResult` stops this
 * compiling, which is the point of translating at all rather than importing.
 */
const pushOutcomeOf = (outcome: CommitOutcome): PushOutcome => {
  switch (outcome.kind) {
    case "committed":
      return "pushed";
    case "stale":
      return "rejected";
    case "failed":
    case "rate-limited":
      return "unreachable";
  }
};

/** The same answer as a sentence, or nothing when there is no bad news. */
const failureFrom = (outcome: CommitOutcome): string | undefined => {
  if (outcome.kind === "failed") return outcome.reason;
  if (outcome.kind === "rate-limited") {
    return `rate limited — try again in ${Math.ceil(outcome.retryAfterMs / 1000)}s`;
  }
  return undefined;
};

export const bindRepository = (
  store: DesignStore,
  home: RepositoryHome,
  report: (snapshot: RepositorySnapshot) => void,
): RepositoryBinding => {
  const repositoryId = repositoryIdFor(home);
  const { workspaceId, author, branch, designPath } = home;

  /*
   * The mutable state, in a const-owned object rather than bindings that
   * reassign. It genuinely is mutable and outlives any render: the parent for
   * the next push is whatever the last one produced.
   */
  const at = {
    ...initialSnapshot(home.headSha),
    lastPush: undefined as PushOutcome | undefined,
    isPushing: false,
    hasUnpushedCommits: false,
  };

  const textOf = (): string => {
    const { design, workload } = store.getState();
    return toDesignText(toDesignDocument(design, workload));
  };

  const publish = (over: Partial<typeof at> = {}) => {
    Object.assign(at, over);
    report({
      state: localRepositoryStateFrom({
        hasUncommittedChanges: at.changes.length > 0,
        hasUnpushedCommits: at.hasUnpushedCommits,
        isPushing: at.isPushing,
        lastPush: at.lastPush,
        droppedOnRebase: at.droppedOnRebase,
      }),
      changes: at.changes,
      droppedOnRebase: at.droppedOnRebase,
      basedOn: at.basedOn,
      failure: at.failure,
    });
  };

  /** Ask the repository where it stands, and say so. */
  const refresh = async () => {
    const [pending, localHead, mirrored] = await Promise.all([
      changes(workspaceId, repositoryId),
      head(workspaceId, repositoryId),
      remoteBaseOf(workspaceId, repositoryId, branch),
    ]);
    publish({
      changes: pending,
      // Undefined on either side means there is nothing to compare — a
      // repository with no commits has nothing unpushed.
      hasUnpushedCommits: localHead !== undefined && localHead !== mirrored,
    });
  };

  /*
   * Writes are chained rather than fired. Two edits in flight at once could land
   * in either order, and the loser would be the file left on disk — a
   * last-write-wins race where "last" is whichever IndexedDB transaction
   * finished second.
   */
  const queue = { tail: Promise.resolve() };
  const enqueue = (work: () => Promise<void>): Promise<void> => {
    queue.tail = queue.tail.then(work).catch(() => {
      // Swallowed on purpose: throwing here breaks the chain for every LATER
      // write, and the previous file is still intact either way.
      publish({ lastPush: "unreachable", failure: "Could not write to this browser's storage." });
    });
    return queue.tail;
  };

  const ready = enqueue(async () => {
    await openWorkingCopy(workspaceId, repositoryId, branch, [
      { path: designPath, text: home.text },
    ]);
    // Unconditional rather than skipped as redundant: the store may already
    // differ from what the remote had, if a refresh rebased before this ran.
    await writeFile(workspaceId, repositoryId, designPath, textOf());
    await refresh();
  });

  const unsubscribe = store.subscribe((state, previous) => {
    if (state.design === previous.design && state.workload === previous.workload) return;
    void enqueue(async () => {
      await writeFile(workspaceId, repositoryId, designPath, textOf());
      await refresh();
    });
  });

  return {
    ready,

    stop: () => {
      unsubscribe();
    },

    async commit(message: string) {
      await ready;

      const oid = await commit(workspaceId, repositoryId, message, author);
      // Nothing to commit is not a failure — the button should not have been
      // reachable, and saying so with an error would be worse than silence.
      if (oid === undefined) return;

      await refresh();
      publish({ isPushing: true });

      const state = store.getState();
      const answer = await commitDesign(
        {
          gitProvider: home.gitProvider,
          host: home.host,
          projectPath: home.projectPath,
          designPath,
          branch,
        },
        state.design,
        state.workload,
        at.basedOn,
        message,
      );

      if (!answer.success) {
        publish({ isPushing: false, lastPush: "unreachable", failure: answer.message });
        return;
      }

      const outcome = answer.data;
      if (outcome.kind === "committed") {
        // The remote holds this local commit's CONTENT under a different sha —
        // a push replays through the REST API rather than git's wire protocol,
        // so the shas cannot match and nothing compares them.
        await markPushed(workspaceId, repositoryId, branch, oid);
      }

      publish({
        isPushing: false,
        lastPush: pushOutcomeOf(outcome),
        failure: failureFrom(outcome),
        // The union already says whether there is a new head; a separate
        // `sha` field beside it was a second place to read the same fact.
        ...(outcome.kind === "committed" ? { basedOn: outcome.sha } : {}),
      });
      await refresh();
    },

    draftMessage: () => draftCommitMessage(pendingOf(store)),

    basedOn: () => at.basedOn,

    rebasedOnto(sha: string) {
      // A refresh brought a document this client did not write. The next push
      // is built on THAT, and whatever refused before is no longer the story.
      publish({ basedOn: sha, lastPush: undefined, failure: undefined });
    },
  };
};

/** The entries no push has carried yet, which is what drafts a message. */
const pendingOf = (store: DesignStore) => {
  const state = store.getState();
  return state.history.filter((entry) => entry.logPosition > state.persistedThrough);
};
