import { toChangeset } from "kzkt/design/changeset";

import { conflictAnswers, readMergeBase } from "@/components/canvas/conflict-resolution";
import { draftCommitMessage } from "@/git-provider/commit-message";
import { type PushStatus, toLocalRepositoryState } from "@/workspace/local-repository-state";
import { createBundle } from "@/workspace/storage/bundle";
import { commit, commits, head } from "@/workspace/storage/history";
import {
  checkoutBranch,
  countIncoming,
  countUnpushed,
  createBranch,
  deleteBranch,
  ensureOnBranch,
  listBranches,
  readCurrentBranch,
  readRemoteBase,
  remoteBranches,
  remoteHeldOids,
  resetToRemoteBranch,
} from "@/workspace/storage/refs";
import {
  cloneRepository,
  deleteRemoteBranch,
  fetchRemote,
  isPreMigration,
  pushBranch,
  recordOrigin,
} from "@/workspace/storage/remote";
import {
  branchesHolding,
  changes,
  initRepository,
  readFile,
  readFileAt,
  writeFile,
} from "@/workspace/storage/working-tree";
import { openWorkingCopy } from "@/workspace/storage/workspace";
import { forgetRepository } from "@/workspace/storage/workspace";

import { readDesignFile, writeDesignFile } from "./design-file";
import { nodeLabel } from "./node-label";
import { components } from "./registry";
import { initialSnapshot } from "./repository-snapshot";

import type { LocalRepositorySnapshot } from "./repository-snapshot";
import type { RepositoryHome } from "@/app/scenes";
import type { DraftMessage } from "@/git-provider/commit-message";
import type { RepositoryOrigin } from "@/workspace/repository";
import type { NodeName } from "kzkt/design/changeset";
import type { DesignStore } from "kzkt/design/store";

export type { LocalRepositorySnapshot } from "./repository-snapshot";
export { initialSnapshot } from "./repository-snapshot";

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

export interface RepositoryBinding {
  stop(): void;
  /**
   * Commit the working tree and push it, with a message somebody wrote.
   *
   * **Still one gesture, and Phase 33 did not split it.** A local commit nobody
   * pushed is work that lives in one browser — the milestone's own risk section
   * — and offering "commit" without "push" would make that the default outcome
   * of the most common action. What changed is that push exists on its OWN as
   * well, which costs that argument nothing: the risk was push being optional,
   * not push being nameable. `docs/MILESTONE-33.md`
   */
  /** Commit and send it. `true` when the work reached the remote. */
  commit(message: string): Promise<boolean>;
  /**
   * Send every commit the remote has not seen, and stop at the first refusal.
   *
   * The action `unpushed` had no way to reach before: `commit` was the only
   * caller of the write path and it returns early when there is nothing to
   * commit, so a push that failed could only be retried by inventing an edit.
   */
  /** `true` when the branch is on the remote with nothing left behind. */
  push(): Promise<boolean>;
  /**
   * Take the remote's newer state, or say why it cannot be taken.
   *
   * **Replaces `rebasedOnto` for a repository-backed design.** That name
   * described the Postgres recovery — the store replaying its command log onto
   * a newer document — which worked and left git out of it entirely: the
   * tracking refs still pointed where the old remote had been, and the local
   * commits were still counted as unpushed. The store learned and the
   * repository did not. `docs/MILESTONE-33.md`, defect 4.
   */
  pull(headSha: string): Promise<void>;
  /**
   * Ask the remote what it holds, then take it if there is nothing to lose.
   *
   * **`pull` with the fetch attached.** `pull` takes bytes somebody already
   * has, which was fine while the only caller was the page handing over what it
   * had read on load — and is exactly why pulling could not be a BUTTON. This
   * is the same reconcile behind a request.
   *
   * The answer says what a caller should tell somebody, because "nothing
   * happened" has two meanings that must not look alike: already current, and
   * refused because there is local work. `failure` on the snapshot carries the
   * reason for the second.
   */
  sync(): Promise<"current" | "updated" | "refused" | "unreachable">;
  /**
   * Take the remote's version of this design, on a branch that diverged.
   *
   * **Destroys more than it used to, and is refused in the same place.** While
   * a push was a replay this could commit the remote's files on top of HEAD, so
   * local commits survived as ancestors. Taking theirs is `git reset --hard
   * origin/<branch>` now, which is what it always meant and what git calls it —
   * local commits on this branch go with the uncommitted work. That is why
   * `keepMine` exists beside it, and why a dirty tree is refused outright.
   * `docs/MILESTONE-39.md`
   */
  takeTheirs(): Promise<boolean>;
  /**
   * Keep this copy's version on a branch of its own, and push it there.
   *
   * Named from the BRANCH — `main` becomes `main-local` — because in a conflict
   * the work is already committed, so the commit-subject rule the Branch button
   * uses has no draft to derive from. Returns the name it used.
   */
  keepMine(): Promise<string | undefined>;
  /**
   * Take theirs, then replay this session's edits onto it, then commit.
   *
   * **The composition of the other two answers rather than a third
   * mechanism**, and the order is the whole of it: committing the replayed
   * document WITHOUT taking theirs first would silently drop the remote's
   * change while claiming to have merged it.
   *
   * **Only offered when there is something to replay.** `rebase` replays the
   * store's pending history, and nothing advances `persistedThrough` on the git
   * path — so that is the session's command log, which is empty after a reload.
   * Replaying nothing onto theirs IS take-theirs, and would report
   * `0 replayed, 0 dropped` while discarding a version somebody chose to keep.
   * `hasReplayable` is what the caller checks first.
   */
  replayOntoTheirs(): Promise<{ replayed: string[]; dropped: string[] } | undefined>;
  /** Whether this session has edits `replayOntoTheirs` could carry across. */
  hasReplayable(): boolean;
  /** The message a commit dialog opens with, drafted from what was done. */
  draftMessage(): DraftMessage;
  /** The commit the next push builds on, so a refresh can tell if it moved. */
  basedOn(): string;
  /** Move to an existing branch, rewriting the working tree to match it. */
  switchTo(name: string): Promise<void>;
  /**
   * Create a branch and move onto it.
   *
   * From HEAD by default, which carries uncommitted work along. Naming another
   * `from` makes it a checkout, so it needs a clean tree — see `refs.ts`.
   */
  startBranch(name: string, from?: string): Promise<void>;
  /**
   * Delete a branch, taking any commits only it has with it.
   *
   * Refuses the branch HEAD is on, the way git does — see `refs.ts`. The
   * caller confirms first: a local branch's commits may exist nowhere else.
   */
  dropBranch(name: string): Promise<boolean>;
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

export const bindRepository = (
  store: DesignStore,
  home: RepositoryHome,
  report: (snapshot: LocalRepositorySnapshot) => void,
): RepositoryBinding => {
  const { workspaceId, author, designPath, repositoryId, remote } = home;
  /*
   * `openedAt` rather than `branch`, and the rename is the fix for a defect
   * rather than taste.
   *
   * This was `branch`, destructured once and passed to every write — so a
   * commit made on a local branch was pushed to the branch the design had been
   * OPENED at, silently and successfully, because the parent sha had not moved.
   * Work somebody deliberately kept off `main` landed on `main`. Where HEAD is
   * lives in `at.branch` and is what every write reads now; this one is only
   * what the server told us about, which is a different and much smaller fact.
   * `docs/MILESTONE-33.md`
   *
   * `main` for a repository with no remote — nothing told us, and `refresh`
   * replaces it with whatever HEAD is actually on within the first tick.
   */
  const openedAt = remote?.branch ?? "main";

  /*
   * The mutable state, in a const-owned object rather than bindings that
   * reassign. It genuinely is mutable and outlives any render: the parent for
   * the next push is whatever the last one produced.
   */
  const at = {
    ...initialSnapshot(remote?.headSha ?? "", openedAt, remote !== undefined),
    basedOn: remote?.headSha ?? "",
    lastPush: undefined as PushStatus | undefined,
    isPushing: false,
    hasUnpushedCommits: false,
    isDesignAbsent: false,
  };

  const designText = (): string => {
    const { design, workload } = store.getState();
    return writeDesignFile(design, workload);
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
        isDesignAbsent: at.isDesignAbsent,
      }),
      changes: at.changes,
      branches: at.branches,
      remoteBranches: at.remoteBranches,
      unknownBranch: at.unknownBranch,
      diverged: at.diverged,
      branch: at.branch,
      head: at.head,
      designOn: at.designOn,
      droppedOnRebase: at.droppedOnRebase,
      unpushed: at.unpushed,
      incoming: at.incoming,
      hasRemote: at.hasRemote,
      remoteSha: at.remoteSha,
      failure: at.failure,
    });
  };

  /**
   * Ask the repository where it stands, and say so.
   *
   * The branch is read FIRST because everything after it is a question about a
   * branch: what the remote has of this one, and whether the tip is past it.
   * Asking them concurrently would answer about wherever HEAD used to be.
   *
   * Deliberately cheap — this runs on every edit. It compares two oids to know
   * whether anything is unpushed; WHAT is unpushed costs a log walk and a blob
   * diff per commit, and only a push needs that.
   */
  const refresh = async () => {
    const current = (await readCurrentBranch(workspaceId, repositoryId)) ?? openedAt;
    const [pending, localHead, mirrored, allBranches, theirBranches, onDisk] = await Promise.all([
      changes(workspaceId, repositoryId),
      head(workspaceId, repositoryId),
      readRemoteBase(workspaceId, repositoryId, current),
      listBranches(workspaceId, repositoryId),
      remote === undefined ? Promise.resolve([]) : remoteBranches(workspaceId, repositoryId),
      readFile(workspaceId, repositoryId, designPath),
    ]);

    // Undefined on either side means there is nothing to compare — a
    // repository with no commits has nothing unpushed.
    const hasUnpushedCommits = localHead !== undefined && localHead !== mirrored;

    /*
     * A repository with no commits at all has no design anywhere yet, and that
     * is `createScratchDesign` mid-flight rather than a design on the wrong
     * branch. Saying "not on this branch" there would name a branch that holds
     * nothing and offer nowhere to go.
     */
    const isDesignAbsent = onDisk === undefined && localHead !== undefined;

    publish({
      changes: pending,
      /*
       * **The union, which is what a clone made possible.** `listBranches` is
       * the branches this copy has been on; a clone also brings every ref the
       * remote had, and a branch nobody here has checked out is still a place
       * you can go — `checkoutBranch` creates the local branch at the remote's
       * commit when you do.
       *
       * Sorted, because two sources concatenated puts the local-only ones after
       * every remote one for no reason a reader could name.
       */
      branches: [...new Set([...allBranches, ...theirBranches])].sort(),
      remoteBranches: theirBranches,
      branch: current,
      head: localHead,
      isDesignAbsent,
      // Asked only when it is absent: a tree walk per branch is the wrong cost
      // for a question nobody usually has.
      designOn: isDesignAbsent
        ? await branchesHolding(workspaceId, repositoryId, designPath, allBranches)
        : [],
      hasUnpushedCommits,
      // The commit the branch you are ON was last seen at, which is what the
      // status bar prints beside its name.
      remoteSha: mirrored ?? at.remoteSha,
      // Counted only when there is something to count. The comparison above is
      // two oids; the count is a log walk, and paying for it on every edit to
      // learn "zero" would be the expensive way to say nothing.
      unpushed: hasUnpushedCommits ? await countUnpushed(workspaceId, repositoryId, current) : 0,
      // Cheap in the same way and for the same reason: both walk refs that are
      // already on disk, and neither reaches the network to do it.
      incoming: await countIncoming(workspaceId, repositoryId, current),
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
    queue.tail = queue.tail.then(work).catch((error: unknown) => {
      /*
       * Swallowed on purpose: throwing here breaks the chain for every LATER
       * write, and the previous file is still intact either way.
       *
       * **The reason travels with it.** It said only "could not write to this
       * browser's storage", which is the same sentence for a quota, a revoked
       * database and a bug in this code — and the one time it fired, that
       * sentence was all anybody had to go on.
       */
      const said = error instanceof Error ? error.message : String(error);
      publish({
        lastPush: "unreachable",
        failure: `Could not write to this browser's storage: ${said}`,
      });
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
  /**
   * Where this working copy came from, when it came from anywhere.
   *
   * `undefined` for a repository with no remote, which is not a missing value:
   * `git init` with no origin is a repository with zero destinations, and
   * `scratch` is exactly that.
   */
  const origin = (): RepositoryOrigin | undefined =>
    remote === undefined
      ? undefined
      : { gitProvider: remote.gitProvider, host: remote.host, projectPath: remote.projectPath };

  const ready = enqueue(async () => {
    const from = origin();

    /*
     * A repository with no remote has nothing to seed from and nothing to
     * reconcile against — it already exists, because something created it
     * here. `init` is idempotent, so this is the whole of what opening one
     * means. Everything below the remote's own concerns is unchanged, which is
     * `docs/MILESTONE-32.md`'s point about `scratch`: only push asks.
     */
    if (from === undefined) {
      await initRepository(workspaceId, repositoryId);
    } else {
      /*
       * A copy from before Phase 39.5 has a history this browser invented — a
       * synthetic root under commits whose shas the remote never minted — and
       * there is no merging that with a clone, because the two share no commit
       * by construction. It has to be replaced, and anything uncommitted in it
       * is somebody's work, so the replacing is the one thing here that asks
       * first. `migrate` is where that decision lives.
       */
      if (await isPreMigration(workspaceId, repositoryId)) await migrate(from);

      const { created } = await openWorkingCopy(workspaceId, repositoryId, from, openedAt);

      /*
       * Where this copy came from, written where git keeps it. On every open
       * rather than only on creation: an address does not move, and a copy made
       * before this was recorded gets it now rather than staying nameless on
       * the workspace surface.
       */
      if (remote) {
        await recordOrigin(workspaceId, repositoryId, {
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
       * hid behind `openWorkingCopy` returning early: a clone with commits in
       * it stayed on whatever branch it was last left on, whatever the address
       * said. The design still rendered consistently — the tree's own file is
       * adopted below — so the bar and the canvas agreed with each other and
       * BOTH disagreed with the URL. `reconcile` is gated on being on
       * `openedAt`, so it silently did nothing as well.
       */
      if (!created) {
        await arriveAt();
        await reconcile();
      }

      // Not awaited: the panel is usable without it, and a slow provider should
      // not hold the board. It publishes when it lands.

      /*
       * The parent for the next push comes off the REPOSITORY, not off the page.
       *
       * `headSha` is what the branch is at right now; the record here is what
       * this copy last built on. When they differ the branch moved while these
       * commits were being made, and a push must be refused rather than built
       * on a commit whose content nobody here has seen. Reading the page's
       * value instead is how a replay would quietly overwrite somebody's work.
       */
      at.basedOn = (await readRemoteBase(workspaceId, repositoryId, openedAt)) ?? "";
    }

    const onDisk = await readFile(workspaceId, repositoryId, designPath);
    if (onDisk === designText()) {
      await refresh();
      return;
    }

    const adopted = readDesignFile(onDisk);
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
  /** Send what the remote has not seen. `true` when the branch is up there. */
  const sendUnpushed = async (): Promise<boolean> => {
    if (remote === undefined) return false;
    if (at.unpushed === 0) return true; // Already up there, which is not a failure.

    try {
      await pushBranch(workspaceId, repositoryId, at.branch);
    } catch (error) {
      /*
       * **Git's own classification, rather than one invented here.** A refusal
       * and a failure to deliver are the two things a push can do wrong, and
       * they are different states to a reader: one means the remote holds work
       * this copy does not, the other means nobody knows. `isomorphic-git`
       * names the first `PushRejectedError`, so there is nothing to guess.
       */
      const isRefusal =
        typeof error === "object" &&
        error !== null &&
        (error as { code?: string }).code === "PushRejectedError";

      publish({
        lastPush: isRefusal ? "rejected" : "unreachable",
        failure:
          error instanceof Error
            ? error.message
            : `${at.branch} could not be pushed to the remote.`,
      });
      return false;
    }

    publish({ lastPush: "pushed", failure: undefined });
    // The branch may not have existed on the remote until just now, and the
    // panel marks branches `local` from this list.
    await refresh();
    return true;
  };

  /**
   * Take the remote's newer state when there is nothing here to lose.
   *
   * **Three cases, and only one of them touches anything.** Up to date is the
   * common one and is free. A fast-forward is the reopen-somewhere-else case:
   * the tree is clean, nothing is unpushed, and the remote's bytes simply
   * become the new base. Diverged is the one this phase deliberately does not
   * try to solve — a design is one file, so both sides changed the same thing,
   * and the honest answer is git's own: the push is refused, and the work
   * belongs on a branch. Phase 39 is the merge. `docs/MILESTONE-33.md`
   *
   * **Only while HEAD is on the branch the page is about.** A refresh resolves
   * the default branch; if somebody has moved to a local branch, what the
   * default branch is doing is not this working tree's business, and rewriting
   * their files to say so would be the checkout nobody asked for.
   *
   * **The branch is asked of the repository, not of `at`.** It was `at.branch`,
   * which is right for every caller except the one that matters: on open this
   * runs BEFORE the first refresh, so `at.branch` still holds the page's value
   * — and a working copy sitting on a local branch would have had the default
   * branch's files written over it and committed there. Found by opening a real
   * design that had been left on a branch; no test had it, because every test
   * starts on the branch the page names. `docs/MILESTONE-33.md`
   */
  /**
   * Put the working copy on the branch the address named.
   *
   * Three outcomes, and the first two are the whole point. **A branch this copy
   * already has** is checked out. **A branch it does not have** is created here
   * and given the remote's bytes as a snapshot commit — the same thing opening
   * a fresh clone does, because it is the same fact: this is what the remote
   * holds, and it is nobody's work.
   *
   * **A dirty tree keeps its branch**, and says so rather than being silently
   * obeyed. `ensureOnBranch` refuses it because a checkout rewrites the files,
   * and no address is worth discarding uncommitted work for — but the URL then
   * names a branch the canvas is not on, which is a thing somebody has to be
   * told rather than left to notice.
   */
  const arriveAt = async () => {
    /*
     * The address's branch, which is not always the seed's.
     *
     * `openedAt` is where the BYTES came from. When the address named a branch
     * the provider does not have, the page fell back to the default to have
     * something to seed with and passed the name through — and a branch made
     * here and never pushed is exactly that case while being a real place to
     * be. So this aims at what was asked for, and the working copy answers.
     */
    const wanted = remote?.unresolvedBranch ?? openedAt;
    const arrival = await ensureOnBranch(workspaceId, repositoryId, wanted);
    if (arrival === "moved" || arrival === "already") return;

    if (arrival === "missing") {
      /*
       * Nothing has it. Creating it would invent a branch out of a typo, so
       * this reports instead and the canvas stays on the branch it seeded from
       * — except when the address never named one, where a missing `openedAt`
       * IS a branch this copy has not made yet and the seed is what fills it.
       */
      if (remote?.unresolvedBranch !== undefined) {
        publish({ unknownBranch: wanted });
        return;
      }

      await createBranch(workspaceId, repositoryId, openedAt);
      return;
    }

    publish({
      failure: `This copy has uncommitted work on ${await readCurrentBranch(workspaceId, repositoryId)}, so it stayed there. Commit it to open ${openedAt}.`,
    });
  };

  const reconcile = async () => {
    if ((await readCurrentBranch(workspaceId, repositoryId)) !== openedAt) return;

    const theirs = await readRemoteBase(workspaceId, repositoryId, openedAt);
    // A branch the remote does not have is a local-only branch. There is
    // nothing to reconcile against, and inventing an empty state to reconcile
    // TO would delete work to agree with a file that is not there.
    if (theirs === undefined) return;

    const [pending, mine, held] = await Promise.all([
      changes(workspaceId, repositoryId),
      commits(workspaceId, repositoryId),
      remoteHeldOids(workspaceId, repositoryId),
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
    if (mine.some((entry) => entry.oid === theirs)) {
      publish({ basedOn: theirs, failure: undefined });
      await refresh();
      return;
    }

    const localHead = mine.at(0)?.oid;
    const isAhead = localHead !== undefined && !held.has(localHead);

    if (pending.length > 0 || isAhead) {
      /*
       * The remote moved to a commit this branch does not contain, and there is
       * work here that would be lost by taking it. **The bytes travel with the
       * sha**, which is what turns this from a dead end into a comparison —
       * read out of the clone now rather than fetched, because the fetch that
       * moved the tracking ref brought the objects with it.
       */
      const text = await readFileAt(workspaceId, repositoryId, theirs, designPath);

      /*
       * **And the commit both lines came from**, which Phase 39 proved could
       * not exist and Phase 39.5 made ordinary — the history here is the
       * remote's, sha for sha. Local too, and for the same reason as the line
       * above: the fetch brought the objects. `docs/MILESTONE-39.md`
       */
      const base = await readMergeBase(
        { workspaceId, repositoryId, designPath },
        localHead,
        theirs,
      );

      publish({
        lastPush: "rejected",
        basedOn: theirs,
        ...(text === undefined
          ? {}
          : { diverged: { sha: theirs, text, ...(base === undefined ? {} : { base }) } }),
        failure: `${openedAt} is at ${theirs.slice(0, 7)} on the remote and this copy has work of its own.`,
      });
      return;
    }

    // Behind, with nothing to lose. This is what `git pull` does on a clean
    // tree, and it is now the same operation rather than a snapshot commit
    // wearing its name.
    await resetToRemoteBranch(workspaceId, repositoryId, openedAt);

    const adopted = readDesignFile(await readFile(workspaceId, repositoryId, designPath));
    if (adopted) store.getState().load(adopted.design, adopted.workload);

    publish({ basedOn: theirs, lastPush: undefined, failure: undefined });
    await refresh();
  };

  /**
   * Replace a working copy this browser invented with one the remote gave.
   *
   * **The one step of Phase 39.5 that can lose somebody else's work**, which is
   * why it is here in the binding rather than in storage: re-cloning is two
   * calls, and deciding what happens to uncommitted work is the whole problem.
   *
   * A clean tree needs no decision — nothing is lost, so the copy is replaced
   * silently. A dirty one goes to Phase 39's conflict dialog, which is
   * literally the situation it was built for: two designs, no common ancestor,
   * take theirs / keep mine / replay mine. The store still holds this person's
   * version, because it was seeded from the page rather than from the tree, so
   * "mine" survives the re-clone without being copied anywhere.
   *
   * Refusing until the tree is clean was the alternative and is unavailable:
   * somebody opens the app to FIND the upgrade, so there was no earlier moment
   * at which they could have complied.
   */
  const migrate = async (from: RepositoryOrigin) => {
    const isDirty = (await changes(workspaceId, repositoryId)).length > 0;

    await forgetRepository(workspaceId, repositoryId);
    await cloneRepository(workspaceId, repositoryId, from, openedAt);

    if (!isDirty) return;

    const theirs = await readFile(workspaceId, repositoryId, designPath);
    const sha = await readRemoteBase(workspaceId, repositoryId, openedAt);
    if (theirs === undefined || sha === undefined) return;

    publish({
      diverged: { sha, text: theirs, reason: "migrated" },
      failure:
        "This design's local history was rebuilt from the repository, and it had uncommitted work.",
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
  const name: NodeName = (nodeId, design) => nodeLabel(nodeId, design, components);

  /**
   * Whether replaying would carry anything across.
   *
   * **The guard that turned out to matter**, and it asks a different question
   * on each side of the base. Without one, all that can be replayed is this
   * session's unsaved log — so an empty log means replaying nothing onto
   * theirs, which IS take-theirs and would report `0 replayed, 0 dropped`
   * while discarding a version somebody chose to keep. With a base the
   * question is exact rather than a proxy: does this copy differ from the
   * commit both lines came from. `docs/MILESTONE-39.md`
   */
  const hasReplayableWork = (): boolean => {
    const base = readDesignFile(at.diverged?.base?.text);
    if (base === undefined) return pendingEntries(store).length > 0;

    return toChangeset(base.design, store.getState().design, name).length > 0;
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
    branch: () => at.branch,
    diverged: () => at.diverged,
    isDirty: () => at.changes.length > 0,
    hasReplayable: hasReplayableWork,
    reloadFromDisk: async () => {
      const adopted = readDesignFile(await readFile(workspaceId, repositoryId, designPath));
      if (adopted) store.getState().load(adopted.design, adopted.workload);
    },
    /*
     * Theirs, or this copy's workload when their file carries no block. The
     * workload is a pinned INPUT to `solve` rather than part of the design
     * (invariant 4), so keeping the current one is the right default — it is
     * not a thing the remote can be said to have changed.
     */
    replayOnto: (text, baseText) => {
      const theirs = readDesignFile(text);
      if (!theirs) return undefined;

      const workload = theirs.workload ?? store.getState().workload;
      const base = readDesignFile(baseText);

      /*
       * **Two sources for the same replay, and the base is the better one.**
       * `rebase` carries the store's PENDING history, which is this session's
       * command log — and a reload empties it, while arriving at a conflict
       * almost always means a reload. A changeset derived from the base is what
       * this browser DID rather than what it still remembers doing.
       * `docs/MILESTONE-39.md`
       */
      const { replayed, dropped } = base
        ? store
            .getState()
            .replay(
              theirs.design,
              workload,
              toChangeset(base.design, store.getState().design, name),
            )
        : store.getState().rebase(theirs.design, workload);

      return { replayed, dropped };
    },
    enqueue,
    clearDivergence: () => {
      publish({ diverged: undefined, lastPush: undefined, failure: undefined });
    },
    refresh,
    sendUnpushed,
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
      if (oid === undefined) return false;

      await refresh();
      return sendUnpushed();
    },

    async push() {
      await ready;
      return sendUnpushed();
    },

    hasReplayable: hasReplayableWork,
    takeTheirs: answers.takeTheirs,
    keepMine: answers.keepMine,
    replayOntoTheirs: answers.replayOntoTheirs,

    async sync() {
      await ready;
      if (remote === undefined) return "current";

      /*
       * **One fetch, where this used to be a Server Action reading one file.**
       * The old version asked the provider for the design's bytes at the
       * branch's head, because that was the only thing a browser could get. A
       * fetch brings every ref and the objects behind them, so the comparison
       * below stops being "are these bytes the same" and becomes git's own.
       */
      try {
        await fetchRemote(workspaceId, repositoryId);
      } catch {
        return "unreachable";
      }

      const before = at.basedOn;
      const failed = at.failure;
      await enqueue(async () => {
        await reconcile();
      });

      if (at.failure !== undefined && at.failure !== failed) return "refused";
      return at.basedOn === before ? "current" : "updated";
    },

    bundle: async () => {
      await ready;
      return await createBundle(workspaceId, repositoryId);
    },

    /**
     * Move to a branch, and put on screen whatever it holds.
     *
     * The checkout rewrites the working tree — `git checkout`'s own behaviour,
     * which `refs.ts` records rather than softens — so the store has to
     * adopt what landed. Without that the board would keep showing the branch
     * you left while the disk held the one you moved to, which is the
     * disagreement this phase exists to not have.
     */
    switchTo: async (name: string) => {
      await ready;
      await enqueue(async () => {
        await checkoutBranch(workspaceId, repositoryId, name);
        const adopted = readDesignFile(await readFile(workspaceId, repositoryId, designPath));
        if (adopted) store.getState().load(adopted.design, adopted.workload);
        await refresh();
      });
    },

    startBranch: async (name: string, from?: string) => {
      await ready;
      await enqueue(async () => {
        // Branching from where you stand carries the working tree with it,
        // uncommitted work included — which is what somebody means by "not on
        // main after all". From anywhere else it is a checkout, and
        // `createBranch` records why the two cannot be the same call.
        await createBranch(workspaceId, repositoryId, name, from);
        await refresh();
      });
    },

    dropBranch: async (name: string) => {
      await ready;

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
      if (remote !== undefined && at.remoteBranches.includes(name)) {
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
        try {
          await deleteRemoteBranch(workspaceId, repositoryId, name);
        } catch (error) {
          publish({
            failure:
              error instanceof Error
                ? error.message
                : `${name} could not be deleted on the remote.`,
          });
          return false;
        }
      }

      /*
       * The answer comes out sideways rather than through `enqueue`, which
       * returns `void` because it is a chain every write shares — a queue that
       * carried each caller's result would need a type per caller.
       *
       * It has to come out somehow: `deleteBranch` REFUSES two cases rather
       * than throwing on them, so a caller that only sees "resolved" would
       * announce a deletion that never happened. A const-owned holder is the
       * shape the lint rule names for exactly this — mutation that cannot be
       * expressed as a return value, kept to one object and one line.
       */
      const outcome = { isGone: false };
      await enqueue(async () => {
        outcome.isGone = await deleteBranch(workspaceId, repositoryId, name);
        await refresh();
      });

      return outcome.isGone;
    },

    draftMessage: () => draftCommitMessage(pendingEntries(store)),

    basedOn: () => at.basedOn,

    /*
     * **The page's reading is a signal now, not a seed.** It used to carry the
     * bytes this reconciled against; a clone has its own. What it still carries
     * for free is the sha the branch was at when the server rendered — so a
     * head this copy has not seen is worth a fetch, and an unchanged one is
     * worth nothing at all. Without that test this would fetch on every render.
     */
    pull: async (headSha: string) => {
      await ready;
      if (headSha === "" || headSha === at.basedOn) return;

      try {
        await fetchRemote(workspaceId, repositoryId);
      } catch {
        return;
      }
      await enqueue(async () => {
        await reconcile();
      });
    },
  };
};

/** The entries no push has carried yet, which is what drafts a message. */
const pendingEntries = (store: DesignStore) => {
  const state = store.getState();
  return state.history.filter((entry) => entry.logPosition > state.persistedThrough);
};
