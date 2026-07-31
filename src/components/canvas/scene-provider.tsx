"use client";

import { createContext, useContext, useEffect, useState } from "react";

import { useStore } from "zustand";

import { createSeedScene } from "@/engine/new-scene";
import { restoreScene, startAutosave } from "@/lib/autosave";
import { loadComponentRegistry } from "@/lib/registry";
import { createSceneStore, type SceneStore, type SceneStoreState } from "@/store/scene-store";

import type { Scene } from "@/engine/schema";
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

/** Registry lookups happen on this side of the wire, so the map is loaded here. */
const REGISTRY = loadComponentRegistry();

interface SceneProviderProps {
  children: ReactNode;
  /**
   * A design opened from the cloud. When present it wins over the local draft:
   * the user asked for this one by name.
   */
  initialScene?: Scene;
}

export function SceneProvider({ children, initialScene }: SceneProviderProps) {
  const [store] = useState(() => createSceneStore(initialScene ?? createSeedScene()));

  useEffect(() => {
    if (initialScene) return;

    // `restoreScene` is async and this effect runs twice under Strict Mode, so
    // a resolved restore can land after the component has moved on. Same guard
    // as `board.tsx` uses for `createScene`, and for the same reason.
    const active = { current: true };

    void restoreScene(REGISTRY).then((restored) => {
      if (!active.current || !restored) return;

      store.getState().load(restored);
    });

    return () => {
      active.current = false;
    };
  }, [store, initialScene]);

  useEffect(() => startAutosave(store), [store]);

  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;

    // The store drives without React, and until the canvas can edit, the
    // console is the only thing that proves it. Kept afterwards because
    // reproducing a document bug by replaying commands beats clicking.
    window.sceneStore = store;

    return () => {
      delete window.sceneStore;
    };
  }, [store]);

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
