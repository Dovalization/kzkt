"use client";

import { createContext, useContext, useEffect, useState } from "react";

import { useStore } from "zustand";

import { saveDesign as saveDesignAction } from "@/app/designs/actions";
import { getScenarioProgress, saveScenarioProgress } from "@/app/scenarios/actions";
import { toast } from "@/components/ui/toast";
import { createScenarioSeedDesign, createSeedDesign } from "@/design/new-design";
import { startCloudAutosave } from "@/design/storage/autosave";
import { createDesignStore, type DesignStore, type DesignStoreState } from "@/design/store";
import { getEnv } from "@/shared/infra/env";
import { createDefaultWorkload } from "@/simulation/workload";

import { components, scenarios } from "./registry";

import type { CanvasScene } from "@/app/scenes";
import type { Scenario } from "@/scenario/scenario";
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

declare global {
  interface Window {
    /** Development only; see the effect that sets it. */
    designStore?: DesignStore;
  }
}

interface DesignProviderProps {
  children: ReactNode;
  scene: CanvasScene;
  /**
   * Defaults `true` because `"design"` is already behind `proxy.ts`'s gate by
   * the time this mounts. Only `ScenarioPage` ever passes `false`: a scenario
   * is the one route exempt from that gate (`docs/MILESTONE-9.md`), and this
   * is what makes the difference visible here rather than only in routing.
   */
  isSignedIn?: boolean;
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
      design: createScenarioSeedDesign(() => crypto.randomUUID(), scenario),
      workload: scenario.workload,
    };
  }

  const design = createSeedDesign(() => crypto.randomUUID());
  return { design, workload: createDefaultWorkload(design.nodes[0]?.id ?? "") };
};

export function DesignProvider({
  children,
  scene,
  isSignedIn = true,
  readOnly = false,
}: DesignProviderProps) {
  const { NODE_ENV } = getEnv();
  const shouldExposeStoreOnWindow = NODE_ENV !== "production";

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
   * A signed-in visitor's progress on this scenario, loaded once on mount.
   *
   * Signed out, this does nothing at all — `initialDocument` already seeded
   * the scenario's own starter, and the stateless-preview decision in
   * `docs/MILESTONE-9.md` is exactly that nothing here should try to reach
   * Postgres with no `userId` to scope it by. `"design"` scenes don't need
   * this at all: the server already sent the current row as `scene.design`.
   */
  useEffect(() => {
    if (scene.name !== "scenario" || !isSignedIn) return;

    const { scenarioId } = scene;
    const active = { current: true };

    void getScenarioProgress(scenarioId).then((result) => {
      if (!active.current || !result.success || !result.data) return;

      const { design, workload } = result.data;
      store.getState().load(design, workload ?? createDefaultWorkload(design.nodes[0]?.id ?? ""));
    });

    return () => {
      active.current = false;
    };
  }, [store, scene, isSignedIn]);

  /**
   * Cloud autosave — for a `"design"` scene, a debounced call to the same
   * Server Action `SaveButton` used to trigger manually. There is no manual
   * button anymore (`docs/MILESTONE-9.md`): once autosave writes to Postgres
   * automatically, a button whose only job is triggering what already
   * happens on its own has nothing left to add.
   *
   * For a signed-in `"scenario"` visit, the sink is `saveScenarioProgress`
   * instead — same `startCloudAutosave`, a different `save` function, which
   * is the whole reason it takes one as a parameter.
   */
  useEffect(() => {
    // Nothing to flush: `dispatch`/`setWorkload` are no-ops on a read-only
    // store, so the document never actually changes and this would only
    // ever call a Server Action that's going to reject it anyway.
    if (readOnly) return undefined;

    if (scene.name === "design") {
      const { id } = scene.design;
      return startCloudAutosave(store, async (document) => {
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

        if (result.success) return result.data;

        // A 409 is the one autosave failure a person has to act on: their log
        // moved somewhere else, and every further edit in this tab will be
        // refused until they reload. Everything else stays a console warning,
        // for the reason `startCloudAutosave` gives — a background write has
        // nowhere to report to that would not interrupt the person editing.
        if (result.statusCode === 409) {
          toast.add({
            title: "This design changed somewhere else",
            description: "Reload to pick up the newer version. Edits here are not being saved.",
            type: "error",
          });
        } else {
          console.warn(`Autosave failed for design ${id}: ${result.message}`);
        }
        return null;
      });
    }

    if (scene.name === "scenario" && isSignedIn) {
      const { scenarioId } = scene;
      // No log: a scenario's row is scratch state for an attempt, not a shared
      // document with a record (`docs/MILESTONE-16.md`).
      return startCloudAutosave(store, (document) =>
        saveScenarioProgress(scenarioId, document.design, document.workload).then(() => []),
      );
    }

    return undefined;
  }, [store, scene, isSignedIn, readOnly]);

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
      // `rejection.label` names the specific action for the console warning
      // the store itself already logged — a reader doesn't need "scaled to
      // 2" spelled out here too, just that editing isn't available at all.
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

  return <DesignStoreContext value={store}>{children}</DesignStoreContext>;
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
