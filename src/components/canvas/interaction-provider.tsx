"use client";

import { createContext, useContext, useEffect, useState } from "react";

import { useStore } from "zustand";

import {
  createInteractionStore,
  type InteractionState,
  type InteractionStore,
} from "@/board/store";
import { env } from "@/shared/infra/env";
import { onReducedMotion } from "@/shared/lib/motion";

import type { ReactNode } from "react";

/**
 * Camera and selection, kept in a store of their own rather than folded into
 * the design store.
 *
 * Two stores because they have different lifetimes and different owners: the
 * document is persisted, undone and saved to a server, while the camera is none
 * of those things and must never end up in any of them. One store would make
 * that a discipline; two make it a fact.
 */
const InteractionStoreContext = createContext<InteractionStore | null>(null);

declare global {
  interface Window {
    /** Development only, alongside `designStore`; see the effect that sets it. */
    interactionStore?: InteractionStore;
  }
}

interface InteractionProviderProps {
  children: ReactNode;
}

export function InteractionProvider({ children }: InteractionProviderProps) {
  const [store] = useState(() => createInteractionStore());
  const { NODE_ENV } = env;
  const shouldExposeStoreOnWindow = NODE_ENV !== "production";

  useEffect(() => {
    if (!shouldExposeStoreOnWindow) return;

    // The camera and the selection are the two things you cannot read off a
    // screenshot, and checking a viewport by eye is how "picking is fine"
    // survives being wrong at a pitch nobody tried.
    window.interactionStore = store;

    return () => {
      delete window.interactionStore;
    };
  }, [store, shouldExposeStoreOnWindow]);

  /*
   * A user who has asked for less motion gets a still board.
   *
   * Applied from an effect rather than seeded into the store, because the store
   * is built during the server render too and a media query has no answer
   * there — `isAnimating` reaches the transport control's icon, so seeding it
   * would hydrate to a mismatch.
   *
   * It freezes and does not re-start: pressing Play afterwards is a deliberate
   * override, and `store.ts` already treats the flow animation as a transport
   * control over numbers that do not depend on it.
   */
  useEffect(
    () =>
      onReducedMotion(() => {
        store.getState().setAnimating(false);
      }),
    [store],
  );

  return <InteractionStoreContext value={store}>{children}</InteractionStoreContext>;
}

export function useInteractionStore(): InteractionStore {
  const store = useContext(InteractionStoreContext);
  if (!store) throw new Error("useInteractionStore must be called inside <InteractionProvider>");
  return store;
}

/** Subscribe to one slice — selection alone, or the zoom alone, not the camera wholesale. */
export function useInteraction<Slice>(selector: (state: InteractionState) => Slice): Slice {
  return useStore(useInteractionStore(), selector);
}
