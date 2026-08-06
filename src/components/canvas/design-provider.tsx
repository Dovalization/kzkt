"use client";

import { createContext, useContext, useEffect, useState } from "react";

import { useStore } from "zustand";

import { autosaveSlot } from "@/app/scenes";
import { createScenarioSeedDesign, createSeedDesign } from "@/design/new-design";
import { restoreDocument, startAutosave } from "@/design/storage/autosave";
import { createDesignStore, type DesignStore, type DesignStoreState } from "@/design/store";
import { CLIENT_REGISTRY as REGISTRY, CLIENT_SCENARIOS as SCENARIOS } from "@/registry/loader";
import { getEnv } from "@/shared/infra/env";
import { createDefaultWorkload } from "@/simulation/workload";

import type { CanvasScene } from "@/app/scenes";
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
}

/**
 * The document each kind opens with.
 *
 * A design brings its own. A scenario is seeded with the fixed entry node id
 * its `workload.segments[].source` was written against, and takes the
 * scenario's workload rather than a default — that is what makes the traffic
 * panel read the problem's split from the first frame.
 */
const initialDocument = (scene: CanvasScene) => {
  if (scene.name === "design") {
    const { design, workload } = scene.design;
    // The workload names its source node, so it cannot be built before there is
    // a design to point at. A design that saved one brings it; a default is what
    // a design predating the column gets.
    return { design, workload: workload ?? createDefaultWorkload(design.nodes[0]?.id ?? "") };
  }

  if (scene.name === "scenario") {
    const scenario = SCENARIOS.get(scene.scenarioId);
    if (scenario) {
      return {
        design: createScenarioSeedDesign(() => crypto.randomUUID(), scenario),
        workload: scenario.workload,
      };
    }
  }

  const design = createSeedDesign(() => crypto.randomUUID());
  return { design, workload: createDefaultWorkload(design.nodes[0]?.id ?? "") };
};

export function DesignProvider({ children, scene }: DesignProviderProps) {
  const { NODE_ENV } = getEnv();
  const shouldExposeStoreOnWindow = NODE_ENV !== "production";

  const [store] = useState(() => {
    const { design, workload } = initialDocument(scene);
    return createDesignStore(design, workload);
  });

  // Each document autosaves to its own slot. Sharing one meant opening a design
  // overwrote the anonymous draft; see `autosaveSlot`.
  const slot = autosaveSlot(scene);

  useEffect(() => {
    // A cloud design loads what the server sent, because that is what was asked
    // for by name. Its slot is still written below, so a crash mid-edit does not
    // lose the work — but nothing reads it back yet, so unsaved local changes
    // are recoverable rather than surfaced. Choosing between a newer local copy
    // and a newer server one needs a prompt, and that is not this step.
    //
    // A scenario DOES restore: its slot is the only copy there is, so leaving
    // and coming back to a problem has to find the work where you left it.
    if (scene.name === "design") return;

    // `restoreDesign` is async and this effect runs twice under Strict Mode, so
    // a resolved restore can land after the component has moved on. Same guard
    // as `board.tsx` uses for `createBoardView`, and for the same reason.
    const active = { current: true };

    void restoreDocument(slot, REGISTRY).then((restored) => {
      if (!active.current || !restored) return;

      store.getState().load(restored.design, restored.workload);
    });

    return () => {
      active.current = false;
    };
  }, [store, scene, slot]);

  useEffect(() => startAutosave(store, slot), [store, slot]);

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
