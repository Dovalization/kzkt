"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { toDesignName } from "kzkt/design/format/discover";
import { buildScenarioStarterDesign, buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { useStore } from "zustand";

import { toast } from "@/components/ui/toast";
import { createDesignStore, type DesignStore, type DesignStoreState } from "@/design/store";
import {
  clearAttempt,
  ensureAccountAttemptCopied,
  readAttempt,
  writeAttempt,
} from "@/scenario/storage/attempt";
import { type AutosaveDocument, startAutosave } from "@/scenario/storage/autosave";
import { AppFailure } from "@/shared/errors/app-failure";
import { readCaughtError, toAppError } from "@/shared/errors/to-app-error";
import { env } from "@/shared/infra/env";
import { plural } from "@/shared/lib/format";
import { toDesignLockName } from "@/workspace/storage/design-turn";

import { useDesignTurn } from "./design-turn-context";
import { components, scenarios } from "./registry";
import { bindRepository, initialSnapshot } from "./repository-binding";
import { showNotReversed } from "./undo-toast";
import { UnreadableAttemptDialog } from "./unreadable-attempt-dialog";
import { createUnwrittenEdits } from "./unwritten-edits";
import { FileSlipsProvider, useFileSlips } from "./use-file-slips";

import type { RepositoryActions } from "./repository-actions";
import type { LocalRepositorySnapshot, RepositoryBinding } from "./repository-binding";
import type { CanvasScene } from "@/app/scenes";
import type { RepositoryHome } from "@/app/scenes";
import type { AppError } from "@/shared/errors/app-error";
import type { Scenario } from "kzkt/scenario/scenario";
import type { ReactNode } from "react";

/**
 * Where the document is born, and the only place React and the store meet.
 *
 * Context carries the store *handle*, which never changes — not the state. The
 * usual objection to context, that every consumer re-renders on every change,
 * does not apply to a value that is written once: subscriptions go through
 * `useStore(store, selector)`, so a component re-renders for the slice it asked
 * for and nothing else. The store being a plain object rather than a hook is
 * what makes that split possible at all.
 */
const DesignStoreContext = createContext<DesignStore | null>(null);

/**
 * Where a repository-backed design stands, and how to act on it now.
 *
 * `null` for a design with no working copy: a scenario attempt, or a canvas opened before one exists.
 * The actions come from `RepositoryActions`, which this and `RepositoryBinding` both extend.
 */
export interface BoundRepository extends RepositoryActions {
  snapshot: LocalRepositorySnapshot;
  /**
   * Where this design's working copy is, for the things that act on the
   * REPOSITORY rather than on the document — publishing one that has no remote.
   */
  home: RepositoryHome;
  /**
   * Move the design to another home, such as a new path for a rename, and keep the board.
   *
   * It holds the store, takes the new name from the other tabs, drains the binding, runs `moveFiles`,
   * and binds the home that `findTarget` gives.
   * The store wins over the disk at that bind, so an edit made while `moveFiles` ran is kept. When
   * `moveFiles` throws, the old home is bound again, the same way. The hold lasts until that bind
   * has bound, after the outcome is given.
   */
  moveToStore: (holder: string, move: HomeMove) => Promise<StoreMoveResult>;
}

export interface HomeMove {
  /** Where the design goes. A copy leaves the board where it is, and gives `from`. */
  findTarget: (from: RepositoryHome) => RepositoryHome;
  /** Moves the files of a drained design. */
  moveFiles: (from: RepositoryHome, to: RepositoryHome) => Promise<void>;
}

export type StoreMoveResult =
  | { kind: "moved"; home: RepositoryHome }
  | { kind: "held"; holder: string }
  | { kind: "failed"; error: AppError };

/**
 * The home the binding is on, and whether a move of home put it there. The first bind after a
 * move lets the store win over the disk (`BindOptions`), and clears the hold once it has bound.
 */
interface BoundHome {
  home: RepositoryHome | undefined;
  isAfterMove: boolean;
}

const toBoundHome = (scene: CanvasScene): BoundHome => ({
  home: scene.name === "design" ? scene.design.repository : undefined,
  isAfterMove: false,
});

const BoundRepositoryContext = createContext<BoundRepository | null>(null);

/** An attempt that does not parse, for the scene that it was read for. */
interface UnreadableAttempt {
  scene: CanvasScene;
  text: string;
  reason: string;
}

declare global {
  interface Window {
    /** Development only; see the effect that sets it. */
    designStore?: DesignStore;
  }
}

interface DesignProviderProps {
  children: ReactNode;
  scene: CanvasScene;
}

/**
 * The document each kind opens with.
 *
 * A design brings its own. A scenario is seeded with the fixed entry node id
 * its `workload.requestClasses[].source` was written against, and takes the
 * scenario's workload rather than a default — that is what makes the traffic
 * panel read the problem's split from the first frame. Whether a signed-in
 * visitor actually has progress beyond this starter is resolved later, by the
 * effect below — this only ever supplies the STARTING point.
 */
const initialDocument = (scene: CanvasScene, scenarios: ReadonlyMap<string, Scenario>) => {
  if (scene.name === "design") {
    const { design, workload } = scene.design;
    // The workload names its source node, so it cannot be built before there is
    // a design to point at. A design that saved one brings it; a default is what
    // a design predating the column gets.
    return { design, workload: workload ?? buildDefaultWorkload(design.nodes[0]?.id ?? "") };
  }

  const scenario = scenarios.get(scene.scenarioId);
  if (scenario) {
    return { design: buildScenarioStarterDesign(scenario), workload: scenario.workload };
  }

  const design = buildSeedDesign(() => crypto.randomUUID());
  return { design, workload: buildDefaultWorkload(design.nodes[0]?.id ?? "") };
};

/**
 * A few edit labels, named. Past three the names stop helping and the count
 * starts to — a toast that lists twenty commands is a toast nobody reads.
 */
const namedBriefly = (labels: readonly string[]): string => {
  const format = (parts: readonly string[]): string =>
    new Intl.ListFormat(undefined, { style: "long", type: "conjunction" }).format(parts);

  return labels.length <= 3
    ? format(labels.map((label) => `"${label}"`))
    : format([
        ...labels.slice(0, 2).map((label) => `"${label}"`),
        `${labels.length - 2} more edits`,
      ]);
};

const showNotApplied = (labels: readonly string[]): void => {
  toast.add({
    title: `Could not reapply ${plural(labels.length, "edit", "edits")}`,
    description: `Not applied: ${namedBriefly(labels)}.`,
    type: "error",
  });
};

export function DesignProvider({ children, scene }: DesignProviderProps) {
  const { NODE_ENV } = env;
  const shouldExposeStoreOnWindow = NODE_ENV !== "production";
  const router = useRouter();
  const turn = useDesignTurn();

  /*
   * Where a repository-backed design stands with its repository, and the
   * committer that moves it there.
   *
   * Both live here rather than in the sink's own module because the header
   * reads the first and the checkpoint control calls the second, and both are
   * rendered inside this provider. A ref for the committer because it is not
   * render state — nothing about it changes what is drawn.
   */
  /*
   * The scene seeds the home, and a move of home replaces it without a new scene. A new scene,
   * such as the one a refresh brings, seeds it again.
   */
  const [seededBy, setSeededBy] = useState(scene);
  const [boundHome, setBoundHome] = useState(() => toBoundHome(scene));
  if (seededBy !== scene) {
    setSeededBy(scene);
    setBoundHome(toBoundHome(scene));
  }
  const { home } = boundHome;
  const [repositoryAt, setRepositoryAt] = useState(() =>
    initialSnapshot(
      home?.remote?.headSha ?? "",
      home?.remote?.branch ?? "main",
      Boolean(home?.remote),
    ),
  );
  const binding = useRef<RepositoryBinding | null>(null);
  /** The writes of the binding before this one, which go on after it stops. */
  const lastWrites = useRef<Promise<void> | undefined>(undefined);
  /** The home `binding` writes to, read when a move of home starts. */
  const bindingHome = useRef<RepositoryHome | undefined>(undefined);
  /** The last `BoundHome` the binding effect saw, so that only its first run finishes a move. */
  const seenBoundHome = useRef<BoundHome | null>(null);
  /** Whether the last report said the branch had moved. See the bind below. */
  const wasBehind = useRef(false);
  /**
   * Whether a save may write the attempt. It waits for the read, so that nothing writes over an
   * attempt before it is read, and it is false for a file that does not parse until the person
   * starts again.
   */
  const mayWriteAttempt = useRef<Promise<boolean>>(Promise.resolve(true));
  /** The attempt as the read loaded it, which is on disk already and is not an edit to save. */
  const loadedAttempt = useRef<AutosaveDocument | undefined>(undefined);
  const [unreadable, setUnreadable] = useState<UnreadableAttempt | undefined>(undefined);
  const unreadableAttempt = unreadable?.scene === scene ? unreadable : undefined;

  const [store] = useState(() => {
    const { design, workload } = initialDocument(scene, scenarios);
    // The seed is the RECORD of how this design got here; `design` above is
    // still what it IS. They agree because they are written together
    // (`saveDesign`), and the column stays authoritative either way.
    const seed = scene.name === "design" ? scene.design.history : undefined;
    return createDesignStore(design, workload, {
      components,
      onNotReversed: showNotReversed,
      ...(seed === undefined ? {} : { seed: { ...seed, history: seed.entries } }),
    });
  });

  const { showSlips, slipsDialog, fileSlips } = useFileSlips(store);
  // The store as it was made counts as on disk, so the first read keeps what comes after.
  const [unwritten] = useState(() => createUnwrittenEdits(store, showNotApplied));

  /**
   * The server sent a document newer than this store's, so adopt it. The store is built once from the
   * `scene` prop, so a refresh that hands down a fresh `scene` changes nothing until this runs.
   *
   * Gated on the log TIP rather than on the prop changing identity, because a server render produces a
   * new object every time and refreshes happen for reasons that have nothing to do with this document.
   * Only a server that is genuinely ahead of what this client has persisted may overwrite it.
   */
  useEffect(() => {
    if (scene.name !== "design") return;

    const { design, workload, history, repository } = scene.design;

    /*
     * Two ways to know the document moved somewhere else, because the two homes
     * count differently.
     *
     * Postgres counts log positions, so a newer tip means newer work. A
     * repository has no log to compare — its history is the git log, and this
     * client's copy is a commit sha. So for a repo-backed design the test is
     * whether the head this refresh brought is one this client has not
     * committed against, which is exactly the `stale` it just recovered from.
     */
    /*
     * A repository-backed design reconciles in GIT's terms, not the store's.
     *
     * The replay below is the Postgres recovery: the command log applied to a
     * newer document. It worked for a repository too, and left git out of it —
     * the tracking refs still pointed where the old remote had been, and the
     * local commits were still counted as unpushed, so the store learned and
     * the repository did not. `pull` is the same recovery expressed as what it
     * is: a fetch this page already paid for, taken when there is nothing to
     * lose and refused with a reason when there is.
     */
    if (repository) {
      // Nothing to pull for a repository with no remote: there is no branch
      // anywhere but here, so a refresh brings nothing this client did not
      // already write.
      const remote = repository.remote;
      if (remote) {
        void binding.current?.pull(remote.headSha);
      }
      return;
    }

    const hasMovedElsewhere =
      (history?.entries.at(-1)?.logPosition ?? history?.basePosition ?? 0) >
      store.getState().persistedThrough;

    if (!hasMovedElsewhere) return;

    const { replayed, dropped } = store
      .getState()
      .rebase(
        design,
        workload ?? buildDefaultWorkload(design.nodes[0]?.id ?? ""),
        history === undefined ? undefined : { ...history, history: history.entries },
      );

    // Silent when this client had nothing pending: a peer's edit arriving is
    // ordinary, and the relay delivers those without announcement all day. The
    // interruption is owed only when work of YOURS was at stake.
    if (dropped.length > 0) {
      showNotApplied(dropped);
    } else if (replayed.length > 0) {
      toast.add({
        title: "This design changed somewhere else",
        description: `Reapplied ${plural(replayed.length, "unsaved edit", "unsaved edits")}.`,
        type: "info",
      });
    }
  }, [store, scene]);

  useEffect(() => {
    if (scene.name !== "scenario") return;

    const { scenarioId, attempt: home } = scene;
    const active = { current: true };
    const copied =
      home.kind === "account"
        ? ensureAccountAttemptCopied(home.accountId, scenarioId).catch(() => undefined)
        : Promise.resolve();
    const read = copied.then(() => readAttempt(scenarioId));
    // A store this browser could not open has no attempt to protect, so saves go ahead.
    mayWriteAttempt.current = read.then(
      (found) => found.kind !== "unreadable",
      () => true,
    );

    void read.then(
      (found) => {
        if (!active.current) return;

        if (found.kind === "unreadable") {
          setUnreadable({ scene, text: found.text, reason: found.reason });
          return;
        }
        if (found.kind === "read") {
          const { design, workload } = found.attempt;
          const loadedWorkload = workload ?? buildDefaultWorkload(design.nodes[0]?.id ?? "");
          store.getState().load(design, loadedWorkload);
          const loaded = store.getState();
          loadedAttempt.current = { design: loaded.design, workload: loaded.workload };
        }
      },
      () => undefined,
    );

    return () => {
      active.current = false;
    };
  }, [store, scene]);

  /**
   * Where a document goes as it changes. A design in a repository binds to it: edits land in a working
   * tree and a commit happens when somebody asks, with no timer anywhere. An attempt goes to the store
   * that this browser shares, debounced.
   */
  useEffect(() => {
    // A later run with the same `boundHome` is not after a move.
    const move = { isOpen: boundHome.isAfterMove && seenBoundHome.current !== boundHome };
    seenBoundHome.current = boundHome;
    const finishMove = () => {
      if (!move.isOpen) return;
      move.isOpen = false;
      store.getState().clearHold();
    };

    if (home) {
      // `stop` ends the subscription, not the writes already queued, and each of those reports when it settles.
      const binder = { isBound: true };
      const handleSnapshot = (snapshot: LocalRepositorySnapshot) => {
        if (!binder.isBound) return;
        setRepositoryAt(snapshot);

        // Refresh on the TRANSITION to `behind` only: a pull that finds the copy diverged reports `behind`
        // again, and refreshing on every report would refresh forever.
        const isBehind = snapshot.state === "behind";
        if (isBehind && !wasBehind.current) router.refresh();
        wasBehind.current = isBehind;
      };
      const running = bindRepository(store, home, handleSnapshot, {
        keepsStore: move.isOpen,
        unwritten,
        onSlips: showSlips,
        after: lastWrites.current,
      });
      binding.current = running;
      bindingHome.current = home;
      void running.ready.then(finishMove, finishMove);
      return () => {
        binder.isBound = false;
        binding.current = null;
        // It stops listening at once, and the next binding of this store waits for its writes.
        lastWrites.current = running.drain();
        // Another tab gets the design after them, a sync that still runs included.
        turn?.keepUntil(lastWrites.current);
        finishMove();
      };
    }
    finishMove();

    if (scene.name === "scenario") {
      const { scenarioId } = scene;
      /*
       * No log: an attempt is scratch state. The debounce coalesces a bend drag into one write.
       *
       * A save waits for the read, and writes only an edit: not one that the load replaced, and
       * not the attempt that the load put on the board.
       */
      const writeEdit = async ({ design, workload }: AutosaveDocument) => {
        const mayWrite = await mayWriteAttempt.current;
        const current = store.getState();
        const isCurrent = current.design === design && current.workload === workload;
        const loaded = loadedAttempt.current;
        const isLoaded = loaded?.design === design && loaded.workload === workload;
        const isEdit = isCurrent && !isLoaded;
        if (mayWrite && isEdit) await writeAttempt(scenarioId, { design, workload });
      };
      return startAutosave(store, writeEdit);
    }

    return undefined;
  }, [store, unwritten, showSlips, scene, home, boundHome, router, turn]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void binding.current?.readAgain();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (!shouldExposeStoreOnWindow) return;

    // The store drives without React, and until the canvas can edit, the
    // console is the only thing that proves it. Kept afterwards because
    // reproducing a document bug by replaying commands beats clicking.
    window.designStore = store;

    return () => {
      delete window.designStore;
    };
  }, [store, shouldExposeStoreOnWindow]);

  const moveToStore = async (
    holder: string,
    { findTarget, moveFiles }: HomeMove,
  ): Promise<StoreMoveResult> => {
    const from = bindingHome.current;
    if (from === undefined) {
      const noHome = new Error("This design is not in a repository.");
      return { kind: "failed", error: toAppError(noHome) };
    }
    const { takeHold, hold } = store.getState();
    if (!takeHold(holder)) return { kind: "held", holder: hold ?? holder };

    const to = findTarget(from);
    const next = await turn?.takeNext(toDesignLockName(to));
    if (next === "taken") {
      store.getState().clearHold();
      const designName = toDesignName(to.designPath);
      const isOpenElsewhere = new AppFailure("open-in-another-tab", { designName });
      return { kind: "failed", error: toAppError(isOpenElsewhere) };
    }
    const progress = { finish: () => {} };
    // A page that goes in the middle keeps the design until its files are in one place.
    turn?.keepUntil(
      new Promise<void>((resolve) => {
        progress.finish = resolve;
      }),
    );

    // With no binding, every repository action answers that nothing landed while the files move.
    // The hold lasts until the next bind has bound, which clears it.
    const running = binding.current;
    binding.current = null;
    try {
      await running?.drain();
      await moveFiles(from, to);
      next?.keep();
      setBoundHome({ home: to, isAfterMove: true });
      return { kind: "moved", home: to };
    } catch (error) {
      next?.release();
      setBoundHome({ home: from, isAfterMove: true });
      return { kind: "failed", error: readCaughtError(error) };
    } finally {
      progress.finish();
    }
  };

  /** There is none while the files of the design move. What was asked for then is not done, and says so. */
  const readBinding = (): RepositoryBinding => {
    if (binding.current === null) throw new AppFailure("change-in-progress");
    return binding.current;
  };

  const boundRepository: BoundRepository | null = home
    ? {
        snapshot: repositoryAt,
        commit: async (message) => await readBinding().commit(message),
        push: async () => await readBinding().push(),
        sendBranch: async (name) => {
          await readBinding().sendBranch(name);
        },
        sync: async () => await readBinding().sync(),
        takeTheirs: async () => await readBinding().takeTheirs(),
        keepMine: async () => await readBinding().keepMine(),
        replayOntoTheirs: async () => await readBinding().replayOntoTheirs(),
        hasReplayable: () => binding.current?.hasReplayable() ?? false,
        bundle: async () => await binding.current?.bundle(),
        switchTo: async (name) => {
          await readBinding().switchTo(name);
        },
        startBranch: async (name, from) => {
          await readBinding().startBranch(name, from);
        },
        dropBranch: async (name) => {
          await readBinding().dropBranch(name);
        },
        readAgain: async () => {
          await binding.current?.readAgain();
        },
        draftMessage: () =>
          binding.current?.draftMessage() ?? { subject: "Update design", body: "" },
        home,
        moveToStore,
        // No `branch` beside the snapshot's. It was `home.branch` — the one the
        // design was OPENED at — so a component reading it after a checkout
        // named the wrong branch, which is defect 1 wearing a second hat.
      }
    : null;

  const startAgain = () => {
    if (scene.name !== "scenario") return;
    const cleared = clearAttempt(scene.scenarioId);
    mayWriteAttempt.current = cleared.then(() => true);
    void cleared.then(() => {
      setUnreadable(undefined);
    });
  };

  return (
    <DesignStoreContext value={store}>
      <BoundRepositoryContext value={boundRepository}>
        <FileSlipsProvider value={fileSlips}>{children}</FileSlipsProvider>
      </BoundRepositoryContext>
      {slipsDialog}
      {unreadableAttempt && scene.name === "scenario" && (
        <UnreadableAttemptDialog
          scenarioId={scene.scenarioId}
          text={unreadableAttempt.text}
          reason={unreadableAttempt.reason}
          onStartAgain={startAgain}
        />
      )}
    </DesignStoreContext>
  );
}

/**
 * The repository sync, or `null` for a design that lives in Postgres.
 *
 * Nullable rather than throwing, unlike `useDesignStore`: a design without a
 * repository is an ordinary design, not a caller in the wrong place.
 */
export function useRepositoryBinding(): BoundRepository | null {
  return useContext(BoundRepositoryContext);
}

export function useDesignStore(): DesignStore {
  const store = useContext(DesignStoreContext);
  if (!store) throw new Error("useDesignStore must be called inside <DesignProvider>");
  return store;
}

/** Subscribe to one slice. Anything reading the whole design re-renders on every edit. */
export function useDesign<Slice>(selector: (state: DesignStoreState) => Slice): Slice {
  return useStore(useDesignStore(), selector);
}
