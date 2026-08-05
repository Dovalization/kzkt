"use client";

import { createContext, useContext, useEffect, useState } from "react";

import { useStore } from "zustand";

import { createSeedScene } from "@/engine/new-scene";
import { createDefaultWorkload } from "@/engine/workload";
import { documentSlot, restoreDocument, startAutosave } from "@/lib/autosave";
import { getEnv } from "@/lib/env";
import { CLIENT_REGISTRY as REGISTRY } from "@/lib/registry";
import { createSceneStore, type SceneStore, type SceneStoreState } from "@/store/scene-store";

import type { OpenDesign } from "./workspace";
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
  /** A design opened from the cloud. Absent means this is the local draft. */
  design?: OpenDesign | undefined;
}

export function SceneProvider({ children, design }: SceneProviderProps) {
  const { NODE_ENV } = getEnv();
  const shouldExposeStoreOnWindow = NODE_ENV !== "production";

  const [store] = useState(() => {
    const scene = design?.scene ?? createSeedScene(() => crypto.randomUUID());
    // The workload names its source node, so it cannot be built before there is
    // a scene to point at — which is also why the seed scene must have a node.
    // A design that saved one brings it; a default is what a design predating
    // the column gets, and it is what a fresh draft starts with.
    const workload = design?.workload ?? createDefaultWorkload(scene.nodes[0]?.id ?? "");
    return createSceneStore(scene, workload);
  });

  // Each document autosaves to its own slot. Sharing one meant opening a design
  // overwrote the anonymous draft; see `documentSlot`.
  const slot = documentSlot(design?.id);

  useEffect(() => {
    // A cloud design loads what the server sent, because that is what was asked
    // for by name. Its slot is still written below, so a crash mid-edit does not
    // lose the work — but nothing reads it back yet, so unsaved local changes
    // are recoverable rather than surfaced. Choosing between a newer local copy
    // and a newer server one needs a prompt, and that is not this step.
    if (design) return;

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
  }, [store, design, slot]);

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
