"use client";

import { createContext, useContext, useEffect, useState } from "react";

import { useStore } from "zustand";

import { createScenarioSeedScene, createSeedScene } from "@/engine/new-scene";
import { createDefaultWorkload } from "@/engine/workload";
import { documentSlot, restoreDocument, startAutosave } from "@/lib/autosave";
import { getEnv } from "@/lib/env";
import { CLIENT_REGISTRY as REGISTRY, CLIENT_SCENARIOS as SCENARIOS } from "@/lib/registry";
import { createSceneStore, type SceneStore, type SceneStoreState } from "@/store/scene-store";

import type { CanvasMode } from "@/lib/canvas-mode";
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
const SceneStoreContext = createContext<SceneStore | null>(null);

declare global {
  interface Window {
    /** Development only; see the effect that sets it. */
    sceneStore?: SceneStore;
  }
}

interface SceneProviderProps {
  children: ReactNode;
  canvas: CanvasMode;
}

/**
 * The document each kind opens with.
 *
 * A design brings its own. A scenario is seeded with the fixed entry node id
 * its `workload.classes[].source` was written against, and takes the
 * scenario's workload rather than a default — that is what makes the traffic
 * panel read the problem's split from the first frame.
 */
const initialDocument = (canvas: CanvasMode) => {
  if (canvas.mode === "design") {
    const { scene, workload } = canvas.design;
    // The workload names its source node, so it cannot be built before there is
    // a scene to point at. A design that saved one brings it; a default is what
    // a design predating the column gets.
    return { scene, workload: workload ?? createDefaultWorkload(scene.nodes[0]?.id ?? "") };
  }

  if (canvas.mode === "scenario") {
    const scenario = SCENARIOS.get(canvas.scenarioId);
    if (scenario) {
      return {
        scene: createScenarioSeedScene(() => crypto.randomUUID(), scenario),
        workload: scenario.workload,
      };
    }
  }

  const scene = createSeedScene(() => crypto.randomUUID());
  return { scene, workload: createDefaultWorkload(scene.nodes[0]?.id ?? "") };
};

export function SceneProvider({ children, canvas }: SceneProviderProps) {
  const { NODE_ENV } = getEnv();
  const shouldExposeStoreOnWindow = NODE_ENV !== "production";

  const [store] = useState(() => {
    const { scene, workload } = initialDocument(canvas);
    return createSceneStore(scene, workload);
  });

  // Each document autosaves to its own slot. Sharing one meant opening a design
  // overwrote the anonymous draft; see `documentSlot`.
  const slot = documentSlot(canvas);

  useEffect(() => {
    // A cloud design loads what the server sent, because that is what was asked
    // for by name. Its slot is still written below, so a crash mid-edit does not
    // lose the work — but nothing reads it back yet, so unsaved local changes
    // are recoverable rather than surfaced. Choosing between a newer local copy
    // and a newer server one needs a prompt, and that is not this step.
    //
    // A scenario DOES restore: its slot is the only copy there is, so leaving
    // and coming back to a problem has to find the work where you left it.
    if (canvas.mode === "design") return;

    // `restoreScene` is async and this effect runs twice under Strict Mode, so
    // a resolved restore can land after the component has moved on. Same guard
    // as `board.tsx` uses for `createBoardView`, and for the same reason.
    const active = { current: true };

    void restoreDocument(slot, REGISTRY).then((restored) => {
      if (!active.current || !restored) return;

      store.getState().load(restored.scene, restored.workload);
    });

    return () => {
      active.current = false;
    };
  }, [store, canvas, slot]);

  useEffect(() => startAutosave(store, slot), [store, slot]);

  useEffect(() => {
    if (!shouldExposeStoreOnWindow) return;

    // The store drives without React, and until the canvas can edit, the
    // console is the only thing that proves it. Kept afterwards because
    // reproducing a document bug by replaying commands beats clicking.
    window.sceneStore = store;

    return () => {
      delete window.sceneStore;
    };
  }, [store, shouldExposeStoreOnWindow]);

  return <SceneStoreContext value={store}>{children}</SceneStoreContext>;
}

export function useSceneStore(): SceneStore {
  const store = useContext(SceneStoreContext);
  if (!store) throw new Error("useSceneStore must be called inside <SceneProvider>");
  return store;
}

/** Subscribe to one slice. Anything reading the whole scene re-renders on every edit. */
export function useScene<Slice>(selector: (state: SceneStoreState) => Slice): Slice {
  return useStore(useSceneStore(), selector);
}
