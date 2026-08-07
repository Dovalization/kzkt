"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

import { useStore } from "zustand";

import { autosaveSlot } from "@/app/scenes";
import { createScenarioSeedDesign, createSeedDesign } from "@/design/new-design";
import { restoreDocument, startAutosave } from "@/design/storage/autosave";
import { takePendingImport } from "@/design/storage/pending-import";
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
 *
 * A pending import is deliberately NOT handled here — see the effect below.
 * This value only ever seeds the store's INITIAL state, and the store's own
 * autosave subscription only fires on a CHANGE relative to that initial
 * state. A pending import has to arrive through `load()` after the store
 * already exists, or it would render once and then vanish on the next
 * reload, having never actually reached IndexedDB.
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

  // Whether a pending import has already been consumed and applied once for
  // this mount. `takePendingImport` is synchronous and self-clearing, with no
  // promise for an `active` guard to cancel — so without this, Strict Mode's
  // second effect run would find `sessionStorage` already empty (the first
  // run cleared it), fall through to `restoreDocument`, and silently
  // overwrite the just-applied import with whatever the draft slot held
  // BEFORE it, all before the first run's debounced autosave ever reaches
  // IndexedDB. Scoped narrowly to this one branch rather than guarding the
  // whole effect, so `restoreDocument`'s own existing double-invoke handling
  // — the `active` flag below, which lets only the LATEST run's resolved
  // promise apply — is untouched.
  const hasAppliedPendingImport = useRef(false);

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

    // A pending import wins outright over whatever the draft slot already
    // held — importing IS choosing to replace it, confirmed on `/import`
    // before this ever runs — and it goes through `load()` rather than
    // `initialDocument` precisely so this counts as a CHANGE the autosave
    // subscription can see and persist, not a value the store merely opened
    // with.
    const pending =
      scene.name === "draft" && !hasAppliedPendingImport.current ? takePendingImport() : null;
    if (pending) {
      hasAppliedPendingImport.current = true;
      // Deferred a tick rather than called inline. Effects run in declaration
      // order within one commit, and `startAutosave` (the next one down) has
      // not subscribed yet at this exact point — calling `load()` here would
      // mutate the store before anything is listening, the same silent-loss
      // shape this whole guard exists to prevent. `restoreDocument` below
      // never hits this: its own `.then()` callback is inherently async, so
      // it always resolves after every effect in this commit has already run
      // and subscribed. `queueMicrotask` gives this branch that same
      // ordering on purpose, not a workaround for one.
      queueMicrotask(() => {
        store
          .getState()
          .load(
            pending.design,
            pending.workload ?? createDefaultWorkload(pending.design.nodes[0]?.id ?? ""),
          );
      });
      return;
    }
    if (hasAppliedPendingImport.current) return;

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
