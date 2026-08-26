"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { createScenarioSeedDesign, createSeedDesign } from "kzkt/design/new-design";
import { createDesignStore, type DesignStore, type DesignStoreState } from "kzkt/design/store";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { useStore } from "zustand";

import {
  saveDesign as saveDesignAction,
  saveWorkload as saveWorkloadAction,
} from "@/app/designs/actions";
import { toast } from "@/components/ui/toast";
import { readAttempt, writeAttempt } from "@/scenario/storage/attempt";
import { env } from "@/shared/infra/env";
import { startAutosave } from "@/storage/design/autosave";

import { components, scenarios } from "./registry";
import { bindRepository, initialSnapshot } from "./repository-binding";

import type { LocalRepositorySnapshot, RepositoryBinding } from "./repository-binding";
import type { CanvasScene } from "@/app/scenes";
import type { RepositoryHome } from "@/app/scenes";
import type { DraftMessage } from "@/git-provider/commit-message";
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
 * Where a repository-backed design stands, and how to commit it now.
 *
 * `null` for a design that lives in Postgres, which is what the header reads to
 * decide whether there is anything to show at all — invariant 12's interim
 * clause says a design has exactly one home, so exactly one of the two save paths is
 * running and this is which.
 */
export interface BoundRepository {
  snapshot: LocalRepositorySnapshot;
  /** Commit the working tree and push it, with a message somebody wrote. */
  commit: (message: string) => Promise<void>;
  /**
   * Send every commit the remote has not seen.
   *
   * Separate from `commit` so that work already committed has an action of its
   * own: a push that failed used to be retriable only by making another edit.
   */
  push: () => Promise<void>;
  /** This repository as a `git clone`-able file, or nothing before the first commit. */
  bundle: () => Promise<Uint8Array | undefined>;
  /** Move to an existing branch, rewriting the working tree to match it. */
  switchTo: (name: string) => Promise<void>;
  /** Start a branch here and move onto it, carrying uncommitted work along. */
  startBranch: (name: string) => Promise<void>;
  draftMessage: () => DraftMessage;
  /**
   * Where this design's working copy is, for the things that act on the
   * REPOSITORY rather than on the document — publishing one that has no remote.
   */
  home: RepositoryHome;
}

const BoundRepositoryContext = createContext<BoundRepository | null>(null);

declare global {
  interface Window {
    /** Development only; see the effect that sets it. */
    designStore?: DesignStore;
  }
}

interface DesignProviderProps {
  children: ReactNode;
  scene: CanvasScene;
  /** Threaded straight to `createDesignStore` — see `DesignStoreState.readOnly`. */
  readOnly?: boolean;
}

/**
 * The document each kind opens with.
 *
 * A design brings its own. A scenario is seeded with the fixed entry node id
 * its `workload.segments[].source` was written against, and takes the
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
    return { design, workload: workload ?? createDefaultWorkload(design.nodes[0]?.id ?? "") };
  }

  const scenario = scenarios.get(scene.scenarioId);
  if (scenario) {
    return {
      design: createScenarioSeedDesign(scenario),
      workload: scenario.workload,
    };
  }

  const design = createSeedDesign(() => crypto.randomUUID());
  return { design, workload: createDefaultWorkload(design.nodes[0]?.id ?? "") };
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

/**
 * Autosave failing was a `console.warn`, which is to say it was silent: the
 * board went on accepting edits that were not reaching Postgres, and the reader
 * had no way to know until a reload lost them.
 *
 * Told once per episode rather than per attempt — autosave retries on every
 * subsequent edit, and a toast per keystroke would bury the one that matters.
 * The flag clears on the first success, so a connection that comes back and
 * goes again says so again.
 */
const autosaveWarning = { hasFired: false };

const warnAutosaveFailed = (message: string) => {
  if (autosaveWarning.hasFired) return;
  autosaveWarning.hasFired = true;

  toast.add({
    title: "Your changes are not being saved",
    description: `${message} Editing still works, but reloading will lose what is not saved.`,
    type: "error",
  });
};

const noteAutosaveRecovered = () => {
  autosaveWarning.hasFired = false;
};

export function DesignProvider({ children, scene, readOnly = false }: DesignProviderProps) {
  const { NODE_ENV } = env;
  const shouldExposeStoreOnWindow = NODE_ENV !== "production";
  const router = useRouter();

  /*
   * Where a repository-backed design stands with its repository, and the
   * committer that moves it there.
   *
   * Both live here rather than in the sink's own module because the header
   * reads the first and the checkpoint control calls the second, and both are
   * rendered inside this provider. A ref for the committer because it is not
   * render state — nothing about it changes what is drawn.
   */
  const home = scene.name === "design" ? scene.design.repository : undefined;
  const [repositoryAt, setRepositoryAt] = useState(() =>
    initialSnapshot(
      home?.remote?.headSha ?? "",
      home?.remote?.branch ?? "main",
      Boolean(home?.remote),
    ),
  );
  const binding = useRef<RepositoryBinding | null>(null);
  /** Whether the last report said the branch had moved. See the bind below. */
  const wasBehind = useRef(false);

  const [store] = useState(() => {
    const { design, workload } = initialDocument(scene, scenarios);
    // The seed is the RECORD of how this design got here; `design` above is
    // still what it IS. They agree because they are written together
    // (`saveDesign`), and the column stays authoritative either way.
    const seed = scene.name === "design" ? scene.design.history : undefined;
    return createDesignStore(design, workload, {
      readOnly,
      components,
      ...(seed === undefined ? {} : { seed: { ...seed, history: seed.entries } }),
    });
  });

  /**
   * The server sent a document newer than this store's, so adopt it.
   *
   * **Without this, `router.refresh()` recovers nothing.** The store is built
   * once, in the initialiser above, from the `scene` prop; a refresh re-runs the
   * server component and hands down a fresh `scene`, and until now the store
   * ignored it. Both recovery paths this phase relies on went through that
   * refresh — the resume gap wider than the replay buffer, and the save refused
   * as stale — so both fetched the right document and then displayed the stale
   * one. `reseed` was written for exactly this and had no caller: it was the
   * other half of a mechanism nobody had joined up.
   *
   * Gated on the log TIP rather than on the prop changing identity, because a
   * server render produces a new object every time and refreshes happen for
   * reasons that have nothing to do with this document. Only a server that is
   * genuinely ahead of what this client has persisted may overwrite it —
   * anything else would throw away unsaved local work on a routine re-render.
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
        void binding.current?.pull({
          sha: remote.headSha,
          files: [{ path: repository.designPath, text: remote.text }],
        });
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
        workload ?? createDefaultWorkload(design.nodes[0]?.id ?? ""),
        history === undefined ? undefined : { ...history, history: history.entries },
      );

    // Silent when this client had nothing pending: a peer's edit arriving is
    // ordinary, and the relay delivers those without announcement all day. The
    // interruption is owed only when work of YOURS was at stake.
    if (dropped.length > 0) {
      toast.add({
        title: `${dropped.length === 1 ? "An edit" : `${dropped.length} edits`} could not be reapplied`,
        description: `This design changed somewhere else, and ${namedBriefly(dropped)} no longer ${dropped.length === 1 ? "applies" : "apply"} to it.`,
        type: "error",
      });
    } else if (replayed.length > 0) {
      toast.add({
        title: "This design changed somewhere else",
        description: `Picked up the newer version and reapplied your ${replayed.length === 1 ? "unsaved edit" : `${replayed.length} unsaved edits`}.`,
        type: "info",
      });
    }
  }, [store, scene]);

  /**
   * This account's progress on this scenario, read once on mount.
   *
   * **From this browser rather than from a Server Action.** An attempt was a
   * `Design` row until Phase 35 and is a file in IndexedDB now, so there is no
   * round trip and nothing to await a network for. `"design"` scenes don't need
   * this at all — the server already sent the document as `scene.design`.
   *
   * No signed-out branch since Phase 26: a scenario is behind the gate like
   * everything else the app does, so there is always an account to scope by.
   */
  useEffect(() => {
    if (scene.name !== "scenario") return;

    const { scenarioId, accountId } = scene;
    const active = { current: true };

    void readAttempt(accountId, scenarioId).then((attempt) => {
      if (!active.current || attempt === undefined) return;

      const { design, workload } = attempt;
      store.getState().load(design, workload ?? createDefaultWorkload(design.nodes[0]?.id ?? ""));
    });

    return () => {
      active.current = false;
    };
  }, [store, scene]);

  /**
   * Cloud autosave — for a `"design"` scene, a debounced call to the same
   * Server Action `SaveButton` used to trigger manually. There is no manual
   * button anymore (`docs/MILESTONE-9.md`): once autosave writes to Postgres
   * automatically, a button whose only job is triggering what already
   * happens on its own has nothing left to add.
   *
   * For a signed-in `"scenario"` visit, the sink is `saveScenarioProgress`
   * instead — same `startAutosave`, a different `save` function, which
   * is the whole reason it takes one as a parameter.
   */
  useEffect(() => {
    // Nothing to flush: `dispatch`/`setWorkload` are no-ops on a read-only
    // store, so the document never actually changes and this would only
    // ever call a Server Action that's going to reject it anyway.
    if (readOnly) return undefined;

    if (scene.name === "design" && scene.design.repository) {
      const running = bindRepository(store, scene.design.repository, (snapshot) => {
        setRepositoryAt(snapshot);

        /*
         * `behind` means a write was refused because the branch moved, and a
         * refresh is the fetch: the page resolves the branch again and hands
         * the newer bytes down, where the effect above gives them to `pull`.
         * It is the mechanism `docs/scoping/scope-repo-editing.md` §2.6 argued
         * for — the failed write, not a poll and not a webhook.
         *
         * On the TRANSITION only. A pull that finds the copy diverged reports
         * `behind` again, and refreshing on every report would refresh forever.
         */
        const isBehind = snapshot.state === "behind";
        if (isBehind && !wasBehind.current) router.refresh();
        wasBehind.current = isBehind;
      });
      binding.current = running;
      return () => {
        binding.current = null;
        running.stop();
      };
    }

    if (scene.name === "design") {
      const { id } = scene.design;
      return startAutosave(
        store,
        async (document) => {
          /*
           * Nothing pending, on a sink that keeps a log, means the flush was
           * the traffic model's — it is the one change with no command behind
           * it (invariant 4), so it is the only one that can reach here alone.
           * Written on its own, because the `design` in hand may carry a peer's
           * previewed command that is not this client's to make durable.
           */
          if (document.history.length === 0) {
            const written = await saveWorkloadAction(id, document.workload);
            if (written.success) noteAutosaveRecovered();
            else warnAutosaveFailed(written.message);
            return [];
          }

          const result = await saveDesignAction(
            id,
            document.design,
            document.workload,
            document.history.map((entry) => ({
              command: entry.command,
              label: entry.label,
              ...(entry.undoesLogPosition === undefined
                ? {}
                : { undoesLogPosition: entry.undoesLogPosition }),
            })),
            document.expectedTip,
          );

          if (result.success) {
            noteAutosaveRecovered();
            return result.data;
          }

          /*
           * A 409 means the log moved somewhere else, so every further edit in
           * this tab would be refused until this store catches up. The refresh
           * is the whole recovery: the effect above adopts what it brings back
           * and replays the unsaved work onto it.
           *
           * Nothing is said here on purpose. This is the only place that knows a
           * save was refused, and the only place that CANNOT know what that cost
           * — whether anything was pending, whether it survived the replay. The
           * message belongs where the answer is.
           */
          if (result.statusCode === 409) {
            router.refresh();
          } else {
            warnAutosaveFailed(result.message);
          }
          return null;
        },
        // A named design keeps a log, so nothing pending means the change was
        // a rebase adopting the server's document or the save that just landed
        // clearing it — neither of which is work to write.
        { onlyWhenLogPending: true },
      );
    }

    if (scene.name === "scenario") {
      const { scenarioId, accountId } = scene;
      /*
       * No log: an attempt is scratch state, not a document with a record
       * (`docs/MILESTONE-16.md`). The debounce survives the move off Postgres
       * even though a local write costs nothing — `startAutosave` is also what
       * coalesces a drag into one write, and a write per pointer frame would be
       * a write per pointer frame wherever it lands.
       */
      return startAutosave(store, (document) =>
        writeAttempt(accountId, scenarioId, {
          design: document.design,
          workload: document.workload,
        }).then(() => []),
      );
    }

    return undefined;
  }, [store, scene, readOnly, router]);

  /**
   * Turns a rejected read-only mutation into visible feedback. The store itself
   * only ever describes a rejection — it stays driveable with no React and no
   * toast library mounted at all, which a headless test or a future CLI both
   * need.
   *
   * Only the read-only arm. The other reason a mutation is refused is a node
   * somebody else is holding, and saying so means naming them — which needs the
   * room, which is a layer inside this one. `RealtimeProvider` renders that arm.
   * The guard below keeps the two from ever doubling up: in a read-only design
   * nothing reaches the lock check, because `dispatch` refuses on `readOnly`
   * first.
   *
   * `store.subscribe` rather than `useDesign`: this effect needs the previous
   * value to tell a new rejection from the one already handled, and a
   * selector hook only ever hands a component the current one.
   */
  useEffect(() => {
    if (!readOnly) return undefined;

    return store.subscribe((state, previous) => {
      const rejection = state.rejection;
      if (!rejection || rejection.occurrence === previous.rejection?.occurrence) return;
      // Not which edit: the store logged that, and a reader does not need
      // "scaled to 2" spelled out here — only that editing is unavailable.
      toast.add({
        title: "You don't have permission to edit this design",
        type: "error",
      });
    });
  }, [store, readOnly]);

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

  const boundRepository: BoundRepository | null = home
    ? {
        snapshot: repositoryAt,
        commit: async (message) => binding.current?.commit(message),
        push: async () => await binding.current?.push(),
        bundle: async () => await binding.current?.bundle(),
        switchTo: async (name) => await binding.current?.switchTo(name),
        startBranch: async (name) => await binding.current?.startBranch(name),
        draftMessage: () =>
          binding.current?.draftMessage() ?? { subject: "Update design", body: "" },
        home,
        // No `branch` beside the snapshot's. It was `home.branch` — the one the
        // design was OPENED at — so a component reading it after a checkout
        // named the wrong branch, which is defect 1 wearing a second hat.
      }
    : null;

  return (
    <DesignStoreContext value={store}>
      <BoundRepositoryContext value={boundRepository}>{children}</BoundRepositoryContext>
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
