import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";

import { commitDesign } from "@/app/repositories/actions";
import { draftCommitMessage } from "@/git-provider/commit-message";
import { describeCommitFailure } from "@/git-provider/port";
import {
  type LocalRepositoryState,
  type PushStatus,
  toLocalRepositoryState,
} from "@/workspace/local-repository-state";
import {
  checkoutBranch,
  createBranch,
  listBranches,
  readCurrentBranch,
} from "@/workspace/storage/branches";
import { createBundle } from "@/workspace/storage/bundle";
import { commit, head } from "@/workspace/storage/history";
import { markPushed, openWorkingCopy, readRemoteBase } from "@/workspace/storage/working-copy";
import { changes, readFile, writeFile } from "@/workspace/storage/working-tree";

import type { RepositoryHome } from "@/app/scenes";
import type { DraftMessage } from "@/git-provider/commit-message";
import type { CommitResult } from "@/git-provider/port";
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
export interface LocalRepositorySnapshot {
  state: LocalRepositoryState;
  /** What the working tree has that the last commit does not. */
  changes: FileChange[];
  /** Every branch this repository has. */
  branches: string[];
  /** The one HEAD is on, which is where a commit lands. */
  branch: string;
  droppedOnRebase: number;
  /** The remote commit the next push builds on. Moves with every push. */
  basedOn: string;
  /**
   * Why the last push could not be made, in words somebody can read.
   *
   * Translated here rather than carried as a `CommitResult`, for the same
   * reason `PushStatus` exists: a retry delay in milliseconds and a provider's
   * reason string are the remote context's shape, and a component drawing a
   * sentence should not be the thing that knows how to phrase either.
   */
  failure: string | undefined;
}

export const initialSnapshot = (headSha: string, branch: string): LocalRepositorySnapshot => ({
  state: "saved",
  branches: [branch],
  branch,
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
  /** Move to an existing branch, rewriting the working tree to match it. */
  switchTo(name: string): Promise<void>;
  /** Start a branch here and move onto it, carrying uncommitted work along. */
  startBranch(name: string): Promise<void>;
  /** Resolves once the working copy exists and the first write has landed. */
  ready: Promise<void>;
  /**
   * Everything in this repository, as a file somebody can `git clone`.
   *
   * The escape hatch, and the answer to both risks `docs/MILESTONE-32.md`
   * names: a browser can evict storage, and local work does not follow you to
   * another machine. `undefined` before the first commit — there is nothing to
   * carry, and `git` refuses an empty bundle rather than writing a useless one.
   */
  bundle(): Promise<Uint8Array | undefined>;
}

/** The id a design's working copy lives under, stable across reloads. */
export const workingCopyId = (home: RepositoryHome): string =>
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
const toPushStatus = (outcome: CommitResult): PushStatus => {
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

export const bindRepository = (
  store: DesignStore,
  home: RepositoryHome,
  report: (snapshot: LocalRepositorySnapshot) => void,
): RepositoryBinding => {
  const repositoryId = workingCopyId(home);
  const { workspaceId, author, branch, designPath } = home;

  /*
   * The mutable state, in a const-owned object rather than bindings that
   * reassign. It genuinely is mutable and outlives any render: the parent for
   * the next push is whatever the last one produced.
   */
  const at = {
    ...initialSnapshot(home.headSha, home.branch),
    lastPush: undefined as PushStatus | undefined,
    isPushing: false,
    hasUnpushedCommits: false,
  };

  const designText = (): string => {
    const { design, workload } = store.getState();
    return toDesignText(toDesignDocument(design, workload));
  };

  /** The document a working-tree file holds, or nothing when it does not parse. */
  const adopt = (text: string) => {
    try {
      const parsed = parseDesignText(text);
      return {
        design: fromDesignDocument(parsed.document),
        workload: toWorkload(parsed.document),
      };
    } catch {
      return undefined;
    }
  };

  const publish = (over: Partial<typeof at> = {}) => {
    Object.assign(at, over);
    report({
      state: toLocalRepositoryState({
        hasUncommittedChanges: at.changes.length > 0,
        hasUnpushedCommits: at.hasUnpushedCommits,
        isPushing: at.isPushing,
        lastPush: at.lastPush,
        droppedOnRebase: at.droppedOnRebase,
      }),
      changes: at.changes,
      branches: at.branches,
      branch: at.branch,
      droppedOnRebase: at.droppedOnRebase,
      basedOn: at.basedOn,
      failure: at.failure,
    });
  };

  /** Ask the repository where it stands, and say so. */
  const refresh = async () => {
    const [pending, localHead, mirrored, allBranches, current] = await Promise.all([
      changes(workspaceId, repositoryId),
      head(workspaceId, repositoryId),
      readRemoteBase(workspaceId, repositoryId, branch),
      listBranches(workspaceId, repositoryId),
      readCurrentBranch(workspaceId, repositoryId),
    ]);
    publish({
      changes: pending,
      branches: allBranches,
      ...(current === undefined ? {} : { branch: current }),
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

  /**
   * Open the working copy, and let it WIN.
   *
   * **This wrote the store over the working tree until 2026-08-25, and the
   * comment defending it was wrong.** It reasoned that the store might be ahead
   * of the remote after a rebase, so the first write should be unconditional —
   * which protected a rare case by destroying the common one. On a reload the
   * store is seeded from the SERVER's copy of the design, so writing it over
   * the tree silently discarded every uncommitted edit, and the indicator then
   * reported "Pushed" over work that no longer existed. Found by editing a real
   * design and reloading; no test had it, because `fake-indexeddb` cannot model
   * a reload.
   *
   * A working copy that survives a reload IS the phase (`docs/MILESTONE-32.md`,
   * step 0), and surviving means the tree is what you get back. So the file is
   * read first and the store adopts it whenever it differs. The remote's bytes
   * only ever seed a tree that does not exist yet, which is what
   * `openWorkingCopy` already did and the only thing it was ever for.
   */
  const ready = enqueue(async () => {
    await openWorkingCopy(workspaceId, repositoryId, branch, [
      { path: designPath, text: home.text },
    ]);

    const onDisk = await readFile(workspaceId, repositoryId, designPath);
    if (onDisk === designText()) {
      await refresh();
      return;
    }

    const adopted = adopt(onDisk);
    // A tree we cannot parse is not a tree to trust, and refusing to touch it
    // is the conservative end: the file stays exactly as it is, and the board
    // shows what the server sent rather than silently rewriting somebody's
    // bytes with our reading of them.
    if (adopted) store.getState().load(adopted.design, adopted.workload);
    await refresh();
  });

  const unsubscribe = store.subscribe((state, previous) => {
    if (state.design === previous.design && state.workload === previous.workload) return;
    void enqueue(async () => {
      await writeFile(workspaceId, repositoryId, designPath, designText());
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
        lastPush: toPushStatus(outcome),
        failure: describeCommitFailure(outcome),
        // The union already says whether there is a new head; a separate
        // `sha` field beside it was a second place to read the same fact.
        ...(outcome.kind === "committed" ? { basedOn: outcome.sha } : {}),
      });
      await refresh();
    },

    bundle: async () => {
      await ready;
      return await createBundle(workspaceId, repositoryId);
    },

    /**
     * Move to a branch, and put on screen whatever it holds.
     *
     * The checkout rewrites the working tree — `git checkout`'s own behaviour,
     * which `branches.ts` records rather than softens — so the store has to
     * adopt what landed. Without that the board would keep showing the branch
     * you left while the disk held the one you moved to, which is the
     * disagreement this phase exists to not have.
     */
    switchTo: async (name: string) => {
      await ready;
      await enqueue(async () => {
        await checkoutBranch(workspaceId, repositoryId, name);
        const adopted = adopt(await readFile(workspaceId, repositoryId, designPath));
        if (adopted) store.getState().load(adopted.design, adopted.workload);
        await refresh();
      });
    },

    startBranch: async (name: string) => {
      await ready;
      await enqueue(async () => {
        // Branching carries the working tree with it, uncommitted work
        // included — which is what somebody means by "not on main after all".
        await createBranch(workspaceId, repositoryId, name);
        await refresh();
      });
    },

    draftMessage: () => draftCommitMessage(pendingEntries(store)),

    basedOn: () => at.basedOn,

    rebasedOnto(sha: string) {
      // A refresh brought a document this client did not write. The next push
      // is built on THAT, and whatever refused before is no longer the story.
      publish({ basedOn: sha, lastPush: undefined, failure: undefined });
    },
  };
};

/** The entries no push has carried yet, which is what drafts a message. */
const pendingEntries = (store: DesignStore) => {
  const state = store.getState();
  return state.history.filter((entry) => entry.logPosition > state.persistedThrough);
};
