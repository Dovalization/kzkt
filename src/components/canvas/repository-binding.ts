import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";

import {
  deleteRemoteBranch,
  listRemoteBranches,
  readRemoteDesign,
} from "@/app/designs/repository-actions";
import { conflictAnswers } from "@/components/canvas/conflict-resolution";
import { pushUnpushed } from "@/components/canvas/push-binding";
import { draftCommitMessage } from "@/git-provider/commit-message";
import { type PushStatus, toLocalRepositoryState } from "@/workspace/local-repository-state";
import {
  checkoutBranch,
  createBranch,
  deleteBranch,
  ensureOnBranch,
  listBranches,
  readCurrentBranch,
} from "@/workspace/storage/branches";
import { createBundle } from "@/workspace/storage/bundle";
import { commit, head } from "@/workspace/storage/history";
import { countUnpushed } from "@/workspace/storage/push";
import {
  fastForward,
  markPushed,
  openWorkingCopy,
  readRemoteBase,
  readRemoteSha,
  recordOrigin,
  type RemoteState,
} from "@/workspace/storage/working-copy";
import {
  branchesHolding,
  changes,
  initRepository,
  readFile,
  readFileAt,
  writeFile,
} from "@/workspace/storage/working-tree";

import { initialSnapshot } from "./repository-snapshot";

import type { LocalRepositorySnapshot } from "./repository-snapshot";
import type { PushTarget } from "@/app/designs/repository-actions";
import type { RepositoryHome } from "@/app/scenes";
import type { DraftMessage } from "@/git-provider/commit-message";
import type { CommitResult } from "@/git-provider/port";
import type { PushResult } from "@/git-provider/push";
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
  commit(message: string): Promise<void>;
  /**
   * Send every commit the remote has not seen, and stop at the first refusal.
   *
   * The action `unpushed` had no way to reach before: `commit` was the only
   * caller of the write path and it returns early when there is nothing to
   * commit, so a push that failed could only be retried by inventing an edit.
   */
  push(): Promise<void>;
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
  pull(remote: RemoteState): Promise<void>;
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
   * **Destroys less than it sounds, which is why it is refused rather than
   * confirmed.** `fastForward` commits on top of HEAD, so unpushed COMMITS
   * survive as ancestors and `markPushed` moves the tracking base so they are
   * not replayed either. What is lost is UNCOMMITTED work, because the file is
   * overwritten before the commit captures it — so a dirty tree is refused,
   * the way switching branches already is. `docs/MILESTONE-39.md`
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
   * `from` makes it a checkout, so it needs a clean tree — see `branches.ts`.
   */
  startBranch(name: string, from?: string): Promise<void>;
  /**
   * Delete a branch, taking any commits only it has with it.
   *
   * Refuses the branch HEAD is on, the way git does — see `branches.ts`. The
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
const toCommitStatus = (outcome: CommitResult): PushStatus => {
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

/**
 * What a whole replay answered, in the workspace's words.
 *
 * A push that landed nothing and one that landed three of five are the same
 * `PushStatus` and different situations, which is why the count travels
 * separately — the status says whether to worry, the count says how much is
 * still here.
 */
const toPushStatus = (result: PushResult): PushStatus =>
  result.kind === "pushed" ? "pushed" : toCommitStatus(result.reason);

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
    return toDesignText(toDesignDocument(design, workload));
  };

  /**
   * The document a working-tree file holds, or nothing when there is none to
   * hold — the file is absent, or it does not parse.
   *
   * Both answer the same way because both mean the same thing to a caller: do
   * not touch the board. Absence arrives here since `readFile` stopped throwing
   * for it, which is what stopped it being reported as a storage failure.
   */
  const adopt = (text: string | undefined) => {
    if (text === undefined) return undefined;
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
    const [pending, localHead, mirrored, allBranches, onDisk] = await Promise.all([
      changes(workspaceId, repositoryId),
      head(workspaceId, repositoryId),
      readRemoteBase(workspaceId, repositoryId, current),
      listBranches(workspaceId, repositoryId),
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
      branches: allBranches,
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
      remoteSha: (await readRemoteSha(workspaceId, repositoryId, current)) ?? at.remoteSha,
      // Counted only when there is something to count. The comparison above is
      // two oids; the count is a log walk, and paying for it on every edit to
      // learn "zero" would be the expensive way to say nothing.
      unpushed: hasUnpushedCommits ? await countUnpushed(workspaceId, repositoryId, current) : 0,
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
   * Whether a local commit still holds exactly what the remote does.
   *
   * Every file the remote reports, read out of that commit and compared. A path
   * the commit does not have is a mismatch, which is the conservative end: the
   * pair is only claimed where it is demonstrably true.
   */
  const matchesRemote = async (oid: string, remote: RemoteState): Promise<boolean> => {
    const held = await Promise.all(
      remote.files.map(
        async (file) => (await readFileAt(workspaceId, repositoryId, oid, file.path)) === file.text,
      ),
    );
    return held.every(Boolean);
  };

  /**
   * The remote's branch as the page found it: the sha, and the bytes at it.
   *
   * `undefined` for a repository with no remote, which is not a missing value
   * — there was no page render that could have resolved a branch, because
   * there is no branch anywhere but here.
   */
  const asRendered = (): RemoteState | undefined =>
    remote === undefined
      ? undefined
      : { sha: remote.headSha, files: [{ path: designPath, text: remote.text }] };

  const ready = enqueue(async () => {
    const seed = asRendered();

    /*
     * A repository with no remote has nothing to seed from and nothing to
     * reconcile against — it already exists, because something created it
     * here. `init` is idempotent, so this is the whole of what opening one
     * means. Everything below the remote's own concerns is unchanged, which is
     * `docs/MILESTONE-32.md`'s point about `scratch`: only push asks.
     */
    if (seed === undefined) {
      await initRepository(workspaceId, repositoryId);
    } else {
      const { created } = await openWorkingCopy(workspaceId, repositoryId, openedAt, seed);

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
        await arriveAt(seed);
        await reconcile(seed);
      }

      // Not awaited: the panel is usable without it, and a slow provider should
      // not hold the board. It publishes when it lands.
      void refreshRemoteBranches();

      /*
       * The parent for the next push comes off the REPOSITORY, not off the page.
       *
       * `headSha` is what the branch is at right now; the record here is what
       * this copy last built on. When they differ the branch moved while these
       * commits were being made, and a push must be refused rather than built
       * on a commit whose content nobody here has seen. Reading the page's
       * value instead is how a replay would quietly overwrite somebody's work.
       */
      at.basedOn = (await readRemoteSha(workspaceId, repositoryId, openedAt)) ?? seed.sha;
    }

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

  /**
   * Replay every commit the remote has not seen. `push-binding.ts` has the
   * whole of it — this is the wiring, and the readers are functions because
   * the state they read is live.
   */
  const sendUnpushed = pushUnpushed({
    workspaceId,
    repositoryId,
    ...(remote === undefined
      ? { remote: undefined }
      : {
          remote: {
            gitProvider: remote.gitProvider,
            host: remote.host,
            projectPath: remote.projectPath,
          },
        }),
    branch: () => at.branch,
    openedAt,
    toPushStatus,
    publish,
    refresh,
    refreshRemoteBranches: () => {
      void refreshRemoteBranches();
    },
  });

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
  const arriveAt = async (seen: RemoteState) => {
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
      await fastForward(workspaceId, repositoryId, openedAt, seen);
      return;
    }

    publish({
      failure: `This copy has uncommitted work on ${await readCurrentBranch(workspaceId, repositoryId)}, so it stayed there. Commit it to open ${openedAt}.`,
    });
  };

  /**
   * Ask the remote which branches it has, and publish it.
   *
   * Run on open and after anything that CHANGES the remote's branches — a
   * delete, and a push that creates one. A stale list marks a branch local that
   * is not, or offers to delete one that is already gone, and both of those are
   * wrong in the direction that matters: the delete dialog's warning is built
   * from this.
   *
   * A failure leaves the previous answer rather than emptying it. "Could not
   * read" rendered as "all of these are local-only" would be the same
   * conflation the port refuses one layer down.
   */
  const refreshRemoteBranches = async () => {
    if (remote === undefined) return;

    const target: PushTarget = {
      gitProvider: remote.gitProvider,
      host: remote.host,
      projectPath: remote.projectPath,
      branch: openedAt,
    };
    /*
     * Swallowed, and that is the whole point of it being separate.
     *
     * This is a DISPLAY refresh — it decides whether a branch is labelled
     * `local`. Letting it throw put it between the remote delete and the local
     * one, where a failed action rejected `dropBranch` before the local half
     * ran: the branch went from the server, stayed in the browser, and the
     * toast said the delete had failed. A cosmetic read must never be able to
     * abort the operation it decorates.
     */
    /*
     * `try` rather than `.catch`, because the throw is not always from the
     * promise: a Server Action can fail at the CALL — a stale action id after a
     * deploy, or a missing export under a test mock — and `.catch` never sees
     * that one. Found as thirty-four unhandled rejections rather than a failing
     * test, which is the shape of an error nothing is watching.
     */
    try {
      const answer = await listRemoteBranches(target);
      if (answer.success) publish({ remoteBranches: answer.data });
    } catch {
      return;
    }
  };

  const reconcile = async (seen: RemoteState) => {
    if ((await readCurrentBranch(workspaceId, repositoryId)) !== openedAt) return;
    if (seen.sha === (await readRemoteSha(workspaceId, repositoryId, openedAt))) return;

    const [pending, mirrored, localHead] = await Promise.all([
      changes(workspaceId, repositoryId),
      readRemoteBase(workspaceId, repositoryId, openedAt),
      head(workspaceId, repositoryId),
    ]);

    /*
     * A copy that predates push tracking has a base and no sha, and pairing
     * them is a TEST rather than a guess.
     *
     * The base commit's content is what the remote held when it was taken. If
     * that still matches what the remote holds now, the remote has not moved
     * since, and `seen.sha` is a correct partner for that base — correct by
     * the pair's own definition, since `markPushed` records "the local commit
     * whose content the remote has" and nothing compares shas across the
     * boundary. Content equality IS the relationship being asserted.
     *
     * When it does not match, the remote moved while this copy had work, which
     * is the diverged case below and needs no special pleading.
     * `docs/MILESTONE-33.md`
     */
    if (mirrored !== undefined && (await matchesRemote(mirrored, seen))) {
      await markPushed(workspaceId, repositoryId, openedAt, mirrored, seen.sha);
      publish({ remoteSha: seen.sha, lastPush: undefined, failure: undefined });
      await refresh();
      return;
    }

    if (pending.length > 0 || (localHead !== undefined && localHead !== mirrored)) {
      /*
       * Says where the remote is rather than that it moved: a copy with no
       * recorded sha at all reaches here too, and "main moved" would be a
       * claim nobody checked.
       *
       * **The bytes travel with the sha**, which is what turns this from a
       * dead end into a comparison. The sentence stays as well: it is what a
       * panel prints, and a design the remote does not hold on this branch
       * reaches here with nothing to compare against.
       */
      const theirs = seen.files.find((file) => file.path === designPath);
      publish({
        lastPush: "rejected",
        basedOn: seen.sha,
        ...(theirs === undefined ? {} : { diverged: { sha: seen.sha, text: theirs.text } }),
        failure: `${openedAt} is at ${seen.sha.slice(0, 7)} on the remote and this copy has work of its own.`,
      });
      return;
    }

    await fastForward(workspaceId, repositoryId, openedAt, seen);

    const adopted = adopt(await readFile(workspaceId, repositoryId, designPath));
    if (adopted) store.getState().load(adopted.design, adopted.workload);

    publish({ basedOn: seen.sha, lastPush: undefined, failure: undefined });
    await refresh();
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
    hasReplayable: () => pendingEntries(store).length > 0,
    reloadFromDisk: async () => {
      const adopted = adopt(await readFile(workspaceId, repositoryId, designPath));
      if (adopted) store.getState().load(adopted.design, adopted.workload);
    },
    /*
     * Theirs, or this copy's workload when their file carries no block. The
     * workload is a pinned INPUT to `solve` rather than part of the design
     * (invariant 4), so keeping the current one is the right default — it is
     * not a thing the remote can be said to have changed.
     */
    replayOnto: (text) => {
      const theirs = adopt(text);
      if (!theirs) return undefined;

      const { replayed, dropped } = store
        .getState()
        .rebase(theirs.design, theirs.workload ?? store.getState().workload);
      return { replayed, dropped };
    },
    enqueue,
    clearDivergence: () => {
      publish({ diverged: undefined, lastPush: undefined, failure: undefined });
    },
    refresh,
    sendUnpushed,
    refreshRemoteBranches: () => {
      void refreshRemoteBranches();
    },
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
      await sendUnpushed();
    },

    async push() {
      await ready;
      await sendUnpushed();
    },

    hasReplayable: () => pendingEntries(store).length > 0,
    takeTheirs: answers.takeTheirs,
    keepMine: answers.keepMine,
    replayOntoTheirs: answers.replayOntoTheirs,

    async sync() {
      await ready;
      if (remote === undefined) return "current";

      const target = {
        gitProvider: remote.gitProvider,
        host: remote.host,
        projectPath: remote.projectPath,
        branch: at.branch,
        designPath,
      };

      /*
       * `try` rather than `.catch`: a Server Action can fail at the CALL — a
       * stale action id after a deploy — and `.catch` never sees that one.
       * `refreshRemoteBranches` records the same trap.
       */
      const answer = await (async () => {
        try {
          return await readRemoteDesign(target);
        } catch {
          return undefined;
        }
      })();

      if (answer === undefined || !answer.success) return "unreachable";

      /*
       * A branch that no longer holds this design. Nothing to reconcile
       * against, and inventing an empty state to reconcile TO would delete
       * somebody's work to agree with a file that is not there.
       */
      const seen = answer.data;
      if (seen === undefined) return "current";

      const before = at.remoteSha;
      const failed = at.failure;
      await enqueue(async () => {
        await reconcile({ sha: seen.sha, files: [{ path: designPath, text: seen.text }] });
      });

      if (at.failure !== undefined && at.failure !== failed) return "refused";
      return at.remoteSha === before ? "current" : "updated";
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
         * Annotated, because the action's parameter is `unknown` on purpose —
         * a client is not a trust boundary, so it re-parses whatever arrives.
         * That leaves the CALLER as the only place a missing field can be a
         * compile error rather than a refusal at runtime, and this call shipped
         * without `gitProvider` for exactly that reason: it type-checked, and
         * the panel answered `That is not a repository path`.
         */
        const target: PushTarget = {
          gitProvider: remote.gitProvider,
          host: remote.host,
          projectPath: remote.projectPath,
          branch: name,
        };
        const sent = await deleteRemoteBranch(target);

        if (!sent.success) {
          publish({ failure: sent.message });
          return false;
        }
        if (sent.data.kind === "refused" || sent.data.kind === "failed") {
          publish({ failure: sent.data.reason });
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

      // Last, and not awaited: the remote's branches changed, and this list is
      // what the panel marks `local` from. It must not sit between the two
      // deletes — see `refreshRemoteBranches`.
      void refreshRemoteBranches();

      return outcome.isGone;
    },

    draftMessage: () => draftCommitMessage(pendingEntries(store)),

    basedOn: () => at.basedOn,

    pull: async (remote) => {
      await ready;
      await enqueue(async () => await reconcile(remote));
    },
  };
};

/** The entries no push has carried yet, which is what drafts a message. */
const pendingEntries = (store: DesignStore) => {
  const state = store.getState();
  return state.history.filter((entry) => entry.logPosition > state.persistedThrough);
};
