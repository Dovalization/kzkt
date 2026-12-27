import { CONFIG_FILE } from "kzkt/cli/config";
import { toChangeset } from "kzkt/design/changeset";
import { getNodeDisplayName } from "kzkt/design/display-name";

import {
  conflictAnswers,
  readMergeBase,
  toOtherDesignFailure,
  toUncommittedFailure,
} from "@/components/canvas/conflict-resolution";
import { mergeBeside } from "@/design/merge-beside";
import { pendingHistory } from "@/design/store";
import { buildDraftCommitMessage } from "@/git-provider/commit-message";
import { AppFailure } from "@/shared/errors/app-failure";
import { readCaughtError, toAppError } from "@/shared/errors/to-app-error";
import { markWritePending } from "@/shared/infra/unload-warning";
import { type PushStatus, toLocalRepositoryState } from "@/workspace/local-repository-state";
import { toChanges } from "@/workspace/status";
import { buildBundle } from "@/workspace/storage/bundle";
import { commit, readHeadOid, readLog } from "@/workspace/storage/history";
import { applyRebase, planRebase, takeRemoteVersion } from "@/workspace/storage/rebase";
import {
  checkoutBranch,
  createBranch,
  deleteBranch,
  listBranches,
  listRemoteTrackingBranches,
  listWorkUnderSwitch,
  readBranchTip,
  readCurrentBranch,
  readRemoteReachableOids,
  readRemoteTrackingOid,
} from "@/workspace/storage/refs";
import {
  deleteRemoteBranch,
  fetchRemote,
  isPreMigration,
  pushBranch,
  writeOrigin,
} from "@/workspace/storage/remote";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";
import {
  findBranchesHolding,
  initRepository,
  readChanges,
  readFile,
  readFileAt,
  toBlobOid,
} from "@/workspace/storage/working-tree";
import { ensureClone, ensureNoOldCopy } from "@/workspace/storage/workspace";

import { createBoardFile } from "./board-file";
import { arriveAtBranch } from "./branch-arrival";
import { createBranchCounter } from "./branch-counts";
import {
  assertReadableVersion,
  buildDesignFile,
  isSidecarOnlyDifference,
  parseDesignFile,
  withSidecars,
} from "./design-file";
import { createHeadVersion } from "./head-version";
import { buildVersionsDiffer, toPushFailure, toQueueFailure } from "./push-failure";
import { components } from "./registry";
import { readErrorFacts } from "./repository-origin";
import { initialSnapshot, splitChanges } from "./repository-snapshot";
import { createWriteQueue } from "./write-queue";

import type { RepositoryActions } from "./repository-actions";
import type { LocalRepositorySnapshot, RepositoryProblem } from "./repository-snapshot";
import type { UnwrittenEdits } from "./unwritten-edits";
import type { RepositoryHome } from "@/app/scenes";
import type { DesignStore } from "@/design/store";
import type { Repository } from "@/workspace/repository";
import type { NodeLabelLookup } from "kzkt/design/changeset";
import type { FileSlip } from "kzkt/design/format/slips";

export type { LocalRepositorySnapshot } from "./repository-snapshot";
export { initialSnapshot } from "./repository-snapshot";

/**
 * What binds a design on the board to the repository it lives in. Saving is writing a file, committing is
 * something a person does, and what this module maintains is the RELATIONSHIP between a document and a
 * repository: the tree stays current, and the state stays known.
 *
 * **An edit is safe when its write lands, and not before.** The write starts with the edit, and lands a
 * few hundred milliseconds later on a busy board: the board draws between its steps, and LightningFS
 * opens its database again after 500 ms with no operation. Until then the browser's "Leave site?" prompt
 * guards the tab (`unload-warning.ts`). A tab that goes with no prompt loses the edit, and nothing makes
 * a write survive a browser process that is stopped.
 */

export interface RepositoryBinding extends RepositoryActions {
  /** Stop listening to the store. The binding outlives no design. */
  stop(): void;
  /**
   * Stop listening to the store, then wait for every write already queued.
   *
   * When it resolves, an edit made before it is on disk and no edit after it
   * is written, so a caller can move the file. Work queued while it waits is
   * waited for too.
   */
  drain(): Promise<void>;
  /**
   * Take the remote's newer state, or say why it cannot be taken.
   *
   * Not on `RepositoryActions` because no component calls it: `sync` is the button, and this is the half
   * of it that takes bytes the caller already has.
   */
  pull(headSha: string): Promise<void>;
  /** The commit the next push builds on, so a refresh can tell if it moved. */
  basedOn(): string;
  /** Resolves once the working copy exists and the first write has landed. */
  ready: Promise<void>;
}

export interface BindOptions {
  /**
   * The store wins over the file on disk, where it otherwise loses. Only for a bind after a move
   * of home: the move wrote the store's text, so a difference is an edit made while it ran.
   */
  keepsStore?: boolean;
  /**
   * The writes of the binding before this one, on the same store. This one waits for them, so that two
   * queues do not work on the same files.
   */
  after?: Promise<void> | undefined;
  /** Of this store, and the same one for each binding of it. */
  unwritten: UnwrittenEdits;
  /** What a file says and nothing reads, each time one comes to the board. */
  onSlips?: (slips: readonly FileSlip[]) => void;
}

/** Long for a write, and short for a person: a disk that hangs must not keep the design closed. */
const LONGEST_WRITE_MS = 5000;

const waitAtMost = async (work: Promise<void> | undefined, limitMs: number): Promise<void> => {
  if (work === undefined) return;
  const timer: { id?: ReturnType<typeof setTimeout> } = {};
  const limit = new Promise<void>((resolve) => {
    timer.id = setTimeout(resolve, limitMs);
  });
  await Promise.race([work, limit]).finally(() => {
    clearTimeout(timer.id);
  });
};

/** `reconcile` has said it in the panel, and it is no reason to stop what comes after. */
const handleSaidFailure = (error: unknown): void => {
  const isSaid =
    error instanceof AppFailure &&
    (error.code === "version-unreadable" || error.code === "other-design-differs");
  if (!isSaid) throw error;
};

/** The two versions agree, or one was chosen. */
const SETTLED = { diverged: undefined, lastPush: undefined, failure: undefined };

export const bindRepository = (
  store: DesignStore,
  home: RepositoryHome,
  report: (snapshot: LocalRepositorySnapshot) => void,
  { unwritten, keepsStore = false, after, onSlips = () => undefined }: BindOptions,
): RepositoryBinding => {
  const { workspaceId, author, designPath, repositoryId, remote } = home;
  // `main` for a repository with no remote, until the first `refresh` reads where HEAD is.
  const openedAt = remote?.branch ?? "main";
  const ownPath = remote === undefined ? undefined : designPath;

  /*
   * The mutable state, in a const-owned object rather than bindings that
   * reassign. It genuinely is mutable and outlives any render: the parent for
   * the next push is whatever the last one produced.
   */
  const pushState = {
    ...initialSnapshot(remote?.headSha ?? "", openedAt, remote !== undefined),
    basedOn: remote?.headSha ?? "",
    lastPush: undefined as PushStatus | undefined,
    isPushing: false,
    hasCommitsAhead: false,
    isDesignAbsent: false,
  };

  const readFacts = () => readErrorFacts(remote, pushState.branch);
  /** The refusal of a push that waits for a choice, held while the remote cannot be reached. */
  const heldRefusal = { failure: undefined as RepositoryProblem | undefined };

  const designText = (): string => {
    const { design, workload } = store.getState();
    return buildDesignFile(design, workload);
  };

  const headVersion = createHeadVersion(store, home);

  const publish = (over: Partial<typeof pushState> = {}) => {
    Object.assign(pushState, over);
    report({
      state: toLocalRepositoryState({
        hasUncommittedChanges: pushState.changes.length > 0,
        hasCommitsAhead: pushState.hasCommitsAhead,
        isPushing: pushState.isPushing,
        lastPush: pushState.lastPush,
        droppedOnRebase: pushState.droppedOnRebase,
        isDesignAbsent: pushState.isDesignAbsent,
      }),
      changes: pushState.changes,
      otherChanges: pushState.otherChanges,
      uncommittedText: pushState.uncommittedText,
      configText: pushState.configText,
      branches: pushState.branches,
      remoteBranches: pushState.remoteBranches,
      unknownBranch: pushState.unknownBranch,
      diverged: pushState.diverged,
      branch: pushState.branch,
      head: pushState.head,
      designOn: pushState.designOn,
      droppedOnRebase: pushState.droppedOnRebase,
      commitsAhead: pushState.commitsAhead,
      incoming: pushState.incoming,
      hasRemote: pushState.hasRemote,
      remoteSha: pushState.remoteSha,
      failure: pushState.failure,
    });
  };

  const branchCounter = createBranchCounter(workspaceId, repositoryId);

  /**
   * Ask the repository where it stands, and say so.
   *
   * The branch is read FIRST because everything after it is a question about a
   * branch: what the remote has of this one, and whether the tip is past it.
   * Asking them concurrently would answer about wherever HEAD used to be.
   *
   * It reads every file, so an edit has `refreshAfterEdit`. HOW MANY commits is a walk of the history,
   * and `createBranchCounter` makes it only after one of the commits moved.
   */
  const refresh = async () => {
    const current = (await readCurrentBranch(workspaceId, repositoryId)) ?? openedAt;
    const [pending, localHead, remoteTrackingOid, allBranches, theirBranches, onDisk] =
      await Promise.all([
        readChanges(workspaceId, repositoryId),
        readHeadOid(workspaceId, repositoryId),
        readRemoteTrackingOid(workspaceId, repositoryId, current),
        listBranches(workspaceId, repositoryId),
        remote === undefined
          ? Promise.resolve([])
          : listRemoteTrackingBranches(workspaceId, repositoryId),
        readFile(workspaceId, repositoryId, designPath),
      ]);

    await headVersion.loadCommit(localHead);
    const { aheadCount, behindCount } = await branchCounter.count(
      current,
      localHead,
      remoteTrackingOid,
    );

    // A repository with no commits has nothing unpushed. A copy that is only behind has no work of its
    // own. A branch that the remote does not have is only here, also with no commit of its own.
    const isApart = localHead !== undefined && localHead !== remoteTrackingOid;
    const hasCommitsAhead = isApart && (remoteTrackingOid === undefined || aheadCount > 0);

    /*
     * A repository with no commits at all has no design anywhere yet, and that
     * is `createDesignWithoutRemote` mid-flight rather than a design on the wrong
     * branch. Saying "not on this branch" there would name a branch that holds
     * nothing and offer nowhere to go.
     */
    const isDesignAbsent = onDisk === undefined && localHead !== undefined;

    publish({
      configText: await readFile(workspaceId, repositoryId, CONFIG_FILE),
      ...splitChanges(pending, ownPath),
      uncommittedText: pending.some(({ path }) => path === designPath) ? onDisk : undefined,
      /*
       * **The union, which is what a clone made possible.** `listBranches` is
       * the branches this copy has been on; a clone also brings every ref the
       * remote had, and a branch nobody here has checked out is still a place
       * you can go — `checkoutBranch` creates the local branch at the remote's
       * commit when you do.
       *
       * Sorted, because two sources concatenated puts the local-only ones after
       * every remote one for no reason a user could name.
       */
      branches: [...new Set([...allBranches, ...theirBranches])].sort(),
      remoteBranches: theirBranches,
      branch: current,
      head: localHead,
      isDesignAbsent,
      // Asked only when it is absent: a tree walk per branch is the wrong cost
      // for a question nobody usually has.
      designOn: isDesignAbsent
        ? await findBranchesHolding(workspaceId, repositoryId, designPath, allBranches)
        : [],
      hasCommitsAhead,
      // The commit the branch you are ON was last seen at, which is what the
      // status bar prints beside its name.
      remoteSha: remoteTrackingOid ?? pushState.remoteSha,
      commitsAhead: aheadCount,
      incoming: behindCount,
    });
  };

  /**
   * An edit changes one file, so only that one is compared with the last commit. What is known of the
   * other designs stays, until something that reads them all. Where another tab moved the branch or its
   * commits, everything is asked again.
   */
  const refreshAfterEdit = async () => {
    const { branch, head, remoteSha, isDesignAbsent } = pushState;
    const [current, localHead, remoteOid, onDisk] = await Promise.all([
      readCurrentBranch(workspaceId, repositoryId),
      readHeadOid(workspaceId, repositoryId),
      readRemoteTrackingOid(workspaceId, repositoryId, branch),
      readFile(workspaceId, repositoryId, designPath),
    ]);
    const isSameRemote = remoteOid === undefined || remoteOid === remoteSha;
    const isMoved = current !== branch || localHead !== head || !isSameRemote;
    const mustReadAll = ownPath === undefined || isMoved || isDesignAbsent;
    if (mustReadAll || onDisk === undefined) {
      await refresh();
      return;
    }

    const committed = headVersion.readBlobOid();
    const changes = toChanges([{ path: designPath, committed, working: await toBlobOid(onDisk) }]);
    publish({ changes, uncommittedText: changes.length > 0 ? onDisk : undefined });
  };

  const runInTurn = (step: () => Promise<void>) =>
    runInRepositoryTurn(workspaceId, repositoryId, step);
  const queue = createWriteQueue((error) => {
    publish({ lastPush: "unreachable", failure: toQueueFailure(error, readFacts()) });
  }, runInTurn);
  const { enqueue, runInQueue, runGitStep } = queue;

  /**
   * A write of the board, at a time when no other tab makes a step of git: a sync there could bring a
   * new version between the read and the write. One that hangs gives the turn back, and goes on.
   */
  const runWrite = async (write: () => Promise<void>): Promise<void> => {
    const running: { work?: Promise<void> } = {};
    await runInTurn(async () => {
      running.work = write();
      await waitAtMost(running.work, LONGEST_WRITE_MS);
    });
    await running.work;
  };

  /**
   * Where this working copy came from, when it came from anywhere.
   *
   * `undefined` for a repository with no remote, which is not a missing value:
   * `git init` with no origin is a repository with zero destinations, and
   * `scratch` is exactly that.
   */
  const origin = (): Repository | undefined =>
    remote === undefined
      ? undefined
      : { gitProvider: remote.gitProvider, host: remote.host, projectPath: remote.projectPath };

  const boardFile = createBoardFile(store, home, {
    unwritten,
    readBranch: () => pushState.branch,
    onSlips,
  });

  const ready = enqueue(async () => {
    await waitAtMost(after, LONGEST_WRITE_MS);
    const from = origin();

    if (from === undefined) {
      await initRepository(workspaceId, repositoryId);
    } else {
      if (await isPreMigration(workspaceId, repositoryId)) await migrate(from);

      const { isCloned } = await ensureClone(workspaceId, repositoryId, from, openedAt);

      /*
       * Where this copy came from, written where git keeps it. On every open
       * rather than only on creation: an address does not move, and a copy made
       * before this was recorded gets it now rather than staying nameless on
       * the workspace surface.
       */
      if (remote) {
        await writeOrigin(workspaceId, repositoryId, {
          gitProvider: remote.gitProvider,
          host: remote.host,
          projectPath: remote.projectPath,
        });
      }

      /*
       * A copy that already existed may be behind. The page just resolved the
       * branch and carries its bytes, so the ordinary case — reopening a design
       * somebody changed elsewhere, with nothing local to lose — is answered
       * here with no extra request at all.
       *
       * **The branch has to be settled first**, and this was the defect that
       * hid behind `ensureClone` returning early: a clone with commits in
       * it stayed on whatever branch it was last left on, whatever the address
       * said. The design still rendered consistently — the tree's own file is
       * adopted below — so the bar and the canvas agreed with each other and
       * BOTH disagreed with the URL. `reconcile` is gated on being on
       * `openedAt`, so it silently did nothing as well.
       */
      if (!isCloned) {
        const notice = await arriveAtBranch({
          workspaceId,
          repositoryId,
          openedAt,
          unresolvedBranch: remote?.unresolvedBranch,
        });
        if (notice !== undefined) publish(notice);
        // The panel says that their version cannot be read, and the design here still opens.
        await runInTurn(reconcile).catch(handleSaidFailure);
      }

      /*
       * The parent for the next push comes off the REPOSITORY, not off the page.
       *
       * `headSha` is what the branch is at right now; the record here is what
       * this copy last built on. When they differ the branch moved while these
       * commits were being made, and a push must be refused rather than built
       * on a commit whose content nobody here has seen. Reading the page's
       * value instead is how a replay would quietly overwrite somebody's work.
       */
      pushState.basedOn = (await readRemoteTrackingOid(workspaceId, repositoryId, openedAt)) ?? "";
    }

    const onDisk = await boardFile.read();
    const adopted = parseDesignFile(onDisk);
    onSlips(adopted?.slips ?? []);
    if (onDisk === designText()) {
      await refresh();
      return;
    }

    if (keepsStore) {
      await runWrite(boardFile.write);
      await refresh();
      return;
    }

    // A tree we cannot parse is not a tree to trust, and refusing to touch it
    // is the conservative end: the file stays exactly as it is, and the board
    // shows what the server sent rather than silently rewriting somebody's
    // bytes with our reading of them.
    if (adopted) unwritten.load(adopted);
    await refresh();
  });

  const unsubscribe = store.subscribe((state, previous) => {
    if (state.design === previous.design && state.workload === previous.workload) return;
    const markWriteLanded = markWritePending();
    void enqueue(async () => {
      // A drag asks for a write with each move of the pointer, and one write takes all of them. A file
      // that was only put on the board is on disk as it is.
      if (!unwritten.hasAny()) return;
      try {
        await runWrite(boardFile.write);
      } finally {
        markWriteLanded();
      }
      await refreshAfterEdit();
    }).finally(markWriteLanded);
  });

  /**
   * Send this branch to the remote.
   *
   * **The 183-line client half of a replay became this**, and the deleted part
   * is not plumbing. A replay had to decide what to send, in what order, onto which
   * parent, what to do when the fourth of eleven commits was refused, and how
   * to record the sha each one came back with. A packfile is one exchange whose
   * failure modes are git's, so the only thing left to write down is what to
   * tell somebody when it does not land.
   */
  /**
   * Send what the remote has not seen. `true` when the branch is up there.
   */
  const sendUnpushed = async (): Promise<boolean> => {
    if (remote === undefined) return false;
    if (pushState.commitsAhead === 0) return true; // Already up there, which is not a failure.

    try {
      await pushBranch(workspaceId, repositoryId, pushState.branch);
    } catch (error) {
      publish(toPushFailure(error, readFacts()));
      return false;
    }

    publish({ lastPush: "pushed", failure: undefined });
    // The branch may not have existed on the remote until just now, and the
    // panel marks branches `local` from this list.
    await refresh();
    return true;
  };

  const fetchFromRemote = (): Promise<unknown> =>
    fetchRemote(workspaceId, repositoryId).finally(branchCounter.clear);

  /**
   * Take the remote's newer state when there is nothing here to lose.
   *
   * **Only while HEAD is on the branch the page is about.** A refresh resolves the default branch, and
   * rewriting the files of somebody who moved to a local branch would be a checkout nobody asked for.
   *
   * **The branch is asked of the repository, not of `at`.** On open this runs BEFORE the first refresh, so
   * `at.branch` still holds the value of the page.
   */
  const reconcile = async () => {
    if ((await readCurrentBranch(workspaceId, repositoryId)) !== openedAt) return;

    const remoteTrackingOid = await readRemoteTrackingOid(workspaceId, repositoryId, openedAt);
    // A branch the remote does not have is a local-only branch. There is
    // nothing to reconcile against, and inventing an empty state to reconcile
    // TO would delete work to agree with a file that is not there.
    if (remoteTrackingOid === undefined) return;

    const [pending, mine, held] = await Promise.all([
      readChanges(workspaceId, repositoryId),
      readLog(workspaceId, repositoryId),
      readRemoteReachableOids(workspaceId, repositoryId),
    ]);

    /*
     * **Ancestry, which is the question the old code could not ask.** It
     * compared a tracking ref holding a LOCAL oid against a sha from the
     * provider, so "has the remote moved" had to be answered by reading the
     * remote's files and checking whether a local commit still held the same
     * bytes — content equality standing in for identity because no identity was
     * shared. Both sides speak the same forty characters now: if this branch
     * contains the remote's commit, the remote has not moved past us, and
     * everything below is unnecessary.
     */
    if (mine.some((entry) => entry.oid === remoteTrackingOid)) {
      // Another tab with another design of this repository can have brought it.
      await boardFile.loadNewer();
      publish({ basedOn: remoteTrackingOid, failure: undefined });
      await refresh();
      return;
    }

    // Before anything moves: a version that nobody can read must not replace one that everybody can.
    const theirs = await readFileAt(workspaceId, repositoryId, remoteTrackingOid, designPath);
    try {
      assertReadableVersion(theirs, openedAt);
    } catch (error) {
      await refresh();
      publish({ failure: { step: "sync", error: toAppError(error, readFacts()) } });
      throw error;
    }

    const localHead = mine.at(0)?.oid;
    const isAhead = localHead !== undefined && !held.has(localHead);

    /*
     * A move alone is not work that taking theirs would lose. Layout and
     * routes are sidecars (invariant 5), and the reset below keeps them by
     * loading the remote's design under this copy's sidecars. A65
     */
    const isSidecarOnly =
      !isAhead &&
      localHead !== undefined &&
      pending.every((change) => change.path === designPath) &&
      isSidecarOnlyDifference(
        parseDesignFile(await readFileAt(workspaceId, repositoryId, localHead, designPath)),
        parseDesignFile(await readFile(workspaceId, repositoryId, designPath)),
      );

    if ((pending.length > 0 && !isSidecarOnly) || isAhead) {
      /*
       * The remote moved to a commit this branch does not contain, and there is
       * work here that would be lost by taking it. **The bytes travel with the
       * sha**, which is what turns this from a dead end into a comparison —
       * read out of the clone now rather than fetched, because the fetch that
       * moved the tracking ref brought the objects with it.
       */
      const outlook = await planRebase(workspaceId, repositoryId, openedAt);
      if (outlook.kind === "clean") {
        // Nobody else changed what this copy did, so there is nothing to ask.
        const textBefore = await readFile(workspaceId, repositoryId, designPath);
        await runFileChange(
          () => applyRebase(workspaceId, repositoryId, outlook),
          async () => {
            const onDisk = await readFile(workspaceId, repositoryId, designPath);
            // Not the text of the board: a load for an edit made meanwhile takes undo steps away.
            if (onDisk !== textBefore) await boardFile.load();
          },
        );
        publish({ ...SETTLED, basedOn: remoteTrackingOid });
        await refresh();
        return;
      }
      const others = outlook.kind === "conflict" ? outlook.comparablePaths : [];
      // A file that they do not have cannot be compared anywhere, so the window opens here.
      if (others.length > 0 && !others.includes(designPath)) {
        const failure = toOtherDesignFailure(others);
        await refresh();
        publish({ failure: { step: "sync", error: toAppError(failure, readFacts()) } });
        throw failure;
      }

      const base = await readMergeBase(
        { workspaceId, repositoryId, designPath },
        localHead,
        remoteTrackingOid,
      );

      // The counts too: one that was made while the fetch ran is wrong.
      await refresh();
      publish({
        lastPush: "rejected",
        basedOn: remoteTrackingOid,
        ...(theirs === undefined
          ? {}
          : {
              diverged: {
                sha: remoteTrackingOid,
                text: theirs,
                ...(base === undefined ? {} : { base }),
              },
            }),
        failure: buildVersionsDiffer(),
      });
      return;
    }

    // Behind, with nothing to lose. This is what `git pull` does on a clean tree.
    const sidecars = store.getState().design;
    await runFileChange(
      () => takeRemoteVersion(workspaceId, repositoryId, openedAt),
      async () => {
        await boardFile.load((file) =>
          isSidecarOnly ? { ...file, design: withSidecars(file.design, sidecars) } : file,
        );
        // The file has their cards and paths, and the board has the ones of this copy.
        if (isSidecarOnly) await boardFile.write();
      },
    );

    publish({ ...SETTLED, basedOn: remoteTrackingOid });
    await refresh();
  };

  /**
   * Replace a working copy this browser invented with one the remote gave. A clean tree is replaced
   * silently, and a dirty one goes to the conflict dialog. The store still holds this person's version,
   * because it was seeded from the page rather than from the tree, so "mine" survives the re-clone.
   */
  const migrate = async (from: Repository) => {
    const isDirty = (await readChanges(workspaceId, repositoryId)).length > 0;

    await ensureNoOldCopy(workspaceId, repositoryId, from, openedAt);

    if (!isDirty) return;

    const theirs = await readFile(workspaceId, repositoryId, designPath);
    const remoteTrackingOid = await readRemoteTrackingOid(workspaceId, repositoryId, openedAt);
    if (theirs === undefined || remoteTrackingOid === undefined) return;

    publish({
      diverged: { sha: remoteTrackingOid, text: theirs, reason: "migrated" },
      failure: buildVersionsDiffer(),
    });
  };

  /**
   * What a replayed edit calls a node.
   *
   * **The label ends up in a commit message**, which is what makes the registry
   * worth reaching for here: a node is unlabelled until somebody renames one,
   * so without it the draft read `01e4c4a3-3baf-478e-bb79-4dfda00a58ce ×4 →
   * ×7`. `toChangeset` takes the namer rather than the registry, the same way
   * everything else in the engine takes definitions as arguments.
   */
  const name: NodeLabelLookup = (nodeId, design) => getNodeDisplayName(nodeId, design, components);

  /**
   * For work that writes over the files, in its own turn. The snapshot can be old: another tab writes
   * to the same files, and an edit made a moment ago waits behind this turn.
   */
  const assertNothingToLose = async (onlyPath?: string, theirText?: string): Promise<void> => {
    if (theirText !== undefined && !unwritten.hasAny()) {
      if ((await readFile(workspaceId, repositoryId, designPath)) === theirText) return;
    }
    const hasChanges = async () =>
      (await readChanges(workspaceId, repositoryId)).some(
        ({ path }) => onlyPath === undefined || path === onlyPath,
      );
    if (!(await hasChanges())) {
      if (!unwritten.hasAny()) return;
      // Into the files first, so that there is something to commit, also after a write that failed.
      await boardFile.write();
      if (!(await hasChanges())) return;
    }

    await refresh();
    throw toUncommittedFailure(pushState);
  };

  const assertNothingUnderSwitch = async (name: string): Promise<void> => {
    await boardFile.writeUnwritten();
    if ((await listWorkUnderSwitch(workspaceId, repositoryId, name)).length === 0) return;
    await refresh();
    throw toUncommittedFailure(pushState);
  };

  const assertReadableBranch = async (name: string): Promise<void> => {
    const tip =
      (await readBranchTip(workspaceId, repositoryId, name)) ??
      (await readRemoteTrackingOid(workspaceId, repositoryId, name));
    if (tip === undefined) return;
    assertReadableVersion(await readFileAt(workspaceId, repositoryId, tip, designPath), name);
  };

  /**
   * A step of git that writes over the files, and then the board follows, in the same turn: a write of
   * the old board cannot come between. A step can also fail after the files changed.
   */
  const runFileChange = async (
    step: () => Promise<unknown>,
    load = () => boardFile.load(),
  ): Promise<void> => {
    try {
      await step();
    } catch (error) {
      const onDisk = await readFile(workspaceId, repositoryId, designPath).catch(() => undefined);
      if (onDisk !== undefined && onDisk !== designText()) await load();
      await refresh().catch(() => undefined);
      throw error;
    }
    await load();
  };

  /** Whether replaying would carry anything across. */
  const hasReplayableWork = (): boolean => {
    const base = parseDesignFile(pushState.diverged?.base?.text);
    if (base === undefined) return pendingHistory(store.getState()).length > 0;

    const { design, workload } = store.getState();
    if (toChangeset(base.design, design, name, workload.requestClasses).length > 0) return true;

    const theirs = parseDesignFile(pushState.diverged?.text);
    return (
      theirs !== undefined && mergeBeside(base, { design, workload }, theirs).carried.length > 0
    );
  };

  /*
   * The conflict answers are their own module: everything else here maintains
   * a relationship that holds continuously, and those are three things
   * somebody chooses between once, when it has broken.
   */
  const answers = conflictAnswers({
    workspaceId,
    repositoryId,
    designPath,
    author,
    hasRemote: remote !== undefined,
    branch: () => pushState.branch,
    diverged: () => pushState.diverged,
    assertNothingToLose,
    hasReplayable: hasReplayableWork,
    runFileChange,
    writeUnwritten: boardFile.writeUnwritten,
    reloadFromDisk: () => boardFile.load(),
    readFileAgain: boardFile.read,
    /*
     * The traffic, the cards and the paths are beside the design (invariants 4 and 5), so the
     * changeset holds none of them and `mergeBeside` settles each against the base.
     */
    replayOnto: (text, baseText) => {
      const theirs = parseDesignFile(text);
      if (!theirs) return undefined;
      onSlips(theirs.slips);

      const mine = store.getState();
      const base = parseDesignFile(baseText);
      const beside = mergeBeside(base, mine, theirs);

      const { replayed, dropped } = base
        ? store
            .getState()
            .replay(
              beside.design,
              beside.workload,
              toChangeset(
                base.design,
                mine.design,
                name,
                mine.workload.requestClasses,
                beside.design,
              ),
            )
        : store.getState().rebase(beside.design, beside.workload);

      return {
        replayed: [...beside.carried, ...replayed],
        dropped: [...beside.dropped, ...dropped],
      };
    },
    enqueue: runGitStep,
    clearDivergence: () => {
      publish(SETTLED);
    },
    refresh,
  });

  return {
    ready,

    stop: () => {
      unsubscribe();
    },

    drain: async () => {
      unsubscribe();
      await queue.stop();
    },

    async commit(message: string) {
      await ready;

      // A commit is several files, and a page that goes in the middle of them loses it.
      const markCommitLanded = markWritePending();
      const made: { oid: string | undefined } = { oid: undefined };
      // In its turn, so the edits that were made before it are in the files.
      await runInQueue(async () => {
        // An edit whose write failed has had its turn. If the disk refuses it again, there is no commit.
        await runWrite(boardFile.writeUnwritten);
        made.oid = await commit(workspaceId, repositoryId, message, author, ownPath);
      }).finally(markCommitLanded);
      // Nothing to commit is not a failure — the button should not have been
      // reachable, and saying so with an error would be worse than silence.
      if (made.oid === undefined) return false;

      await refresh();
      return sendUnpushed();
    },

    async push() {
      await ready;
      return sendUnpushed();
    },

    async sendBranch(name: string) {
      await ready;
      await pushBranch(workspaceId, repositoryId, name);
      // In its turn, or it would put its list of before an edit over the one of after it.
      await enqueue(refresh);
    },

    hasReplayable: hasReplayableWork,
    takeTheirs: () => queue.addAnswer(answers.takeTheirs()),
    keepMine: () => queue.addAnswer(answers.keepMine()),
    replayOntoTheirs: () => queue.addAnswer(answers.replayOntoTheirs()),

    async sync() {
      await ready;
      if (remote === undefined) return "current";

      try {
        await fetchFromRemote();
      } catch (error) {
        // The choice after a refused push needs the remote, so the refusal gives way to the reason.
        if (pushState.lastPush === "rejected") {
          heldRefusal.failure = pushState.failure;
          const failure = { step: "sync" as const, error: readCaughtError(error, readFacts()) };
          publish({ lastPush: "unreachable", failure });
        }
        throw error;
      }
      if (heldRefusal.failure !== undefined) {
        publish({ lastPush: "rejected", failure: heldRefusal.failure });
        heldRefusal.failure = undefined;
      }

      const before = pushState.basedOn;
      const failed = pushState.failure;
      // The page has gone while the fetch ran, and the next one opened the files as they are.
      if (queue.isStopped()) return "stopped";
      await runGitStep(reconcile);

      // By state, not by a change of state: a second check of the same
      // divergence used to answer "current" while the dialog reopened.
      if (pushState.diverged !== undefined) return "diverged";
      if (pushState.failure !== undefined && pushState.failure !== failed) return "refused";
      return pushState.basedOn === before ? "current" : "updated";
    },

    bundle: async () => {
      await ready;
      return await buildBundle(workspaceId, repositoryId);
    },

    /** Move to a branch, and put on the board whatever it holds: the switch writes the files anew. */
    switchTo: async (name: string) => {
      await ready;
      await runGitStep(async () => {
        await assertNothingUnderSwitch(name);
        await assertReadableBranch(name);
        await runFileChange(() => checkoutBranch(workspaceId, repositoryId, name));
        await refresh();
      });
    },

    startBranch: async (name: string, from?: string) => {
      await ready;
      await runGitStep(async () => {
        // From where you stand, a branch carries uncommitted work along. From anywhere else it is a
        // switch, see `createBranch`. The refresh comes after a refusal too: the branch can be made.
        const createNamed = () => createBranch(workspaceId, repositoryId, name, from);
        // The branch on disk, because another tab can have moved it since the panel looked.
        const isFromHead =
          from === undefined || from === (await readCurrentBranch(workspaceId, repositoryId));
        if (isFromHead) {
          await createNamed().finally(refresh);
          return;
        }
        await assertNothingUnderSwitch(from);
        await assertReadableBranch(from);
        await runFileChange(createNamed);
        await refresh();
      });
    },

    dropBranch: async (name: string) => {
      await ready;
      if (name === pushState.branch) throw new AppFailure("branch-in-use", { branch: name });

      /*
       * **The remote goes first, so a refusal leaves both sides intact.**
       *
       * The other order looks safer and is not: deleting locally and then
       * failing on the remote leaves a branch on the server with no local ref
       * naming it, which is the state nobody can act on from here. Failing
       * first costs a round trip and changes nothing.
       *
       * **Asked only for a branch the remote actually has.** `absent` already
       * made the round trip harmless, so this is not about correctness — it is
       * that deleting a purely local branch should not depend on the network at
       * all. Tidying up local work on a plane is the case, and the common one.
       */
      if (remote !== undefined && pushState.remoteBranches.includes(name)) {
        /*
         * `git push origin :branch`, which is one request rather than a
         * provider method per provider — GitHub's `DELETE /git/refs/...` and
         * GitLab's equivalent are two shapes with two error bodies, and this is
         * the same exchange on both.
         *
         * The `absent` answer the port had is gone with it: whether the remote
         * has this branch is read off `refs/remotes/origin/*` above, so the
         * request is only made when there is something to delete.
         */
        await deleteRemoteBranch(workspaceId, repositoryId, name);
      }

      await runGitStep(async () => {
        // `deleteBranch` answers a refusal instead of throwing it, so the caller has to be told.
        if (!(await deleteBranch(workspaceId, repositoryId, name))) {
          throw new AppFailure("storage-failed");
        }
        await refresh();
      });
    },

    draftMessage: () => buildDraftCommitMessage(headVersion.listDraftLines()),

    basedOn: () => pushState.basedOn,

    readAgain: async () => {
      await ready;
      await enqueue(async () => {
        await boardFile.loadNewer();
        await refresh();
      });
    },

    // The page's reading carries the sha the branch was at when the server rendered it, so a head this copy
    // has not seen is worth a fetch and an unchanged one is worth nothing. Without that test this would
    // fetch on every render.
    pull: async (headSha: string) => {
      await ready;
      if (headSha === "" || headSha === pushState.basedOn) return;

      try {
        await fetchFromRemote();
      } catch {
        return;
      }
      await enqueue(async () => {
        await runInTurn(reconcile).catch(handleSaidFailure);
      });
    },
  };
};
