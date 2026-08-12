"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { useStore } from "zustand";

import { pendingRelay } from "@/design/store";
import {
  createRealtimeStore,
  type RealtimeState,
  type RealtimeStore,
  roomUrl,
} from "@/realtime/store";
import { getEnv } from "@/shared/infra/env";

import { useDesignStore } from "./design-provider";

import type { ReactNode } from "react";

/**
 * Where the room is joined, and the only place React and the socket meet.
 *
 * The same shape as `DesignProvider`, for the same reasons: context carries the
 * store HANDLE, which never changes, so a consumer re-renders for the slice it
 * subscribed to and nothing else. The store itself is `zustand/vanilla` and
 * runs headlessly, which is what lets `tests/realtime-store.test.ts` drive a
 * whole session with a fake socket and no browser.
 *
 * The fence forbids `react` inside a context, so this wrapper lives in
 * `components/canvas/` rather than in `realtime/` — named in
 * `docs/MILESTONE-17.md` as a consequence of answering the fence question
 * rather than deferring it.
 *
 * **Mounting this must never change whether the board works.** A design with no
 * room — no `REDIS_URL`, a refused socket, a dropped connection — renders
 * exactly as it did before this phase existed. Invariant 6 is not conditional
 * on a network.
 */
const RealtimeStoreContext = createContext<RealtimeStore | null>(null);

interface RealtimeProviderProps {
  children: ReactNode;
  /** Absent for a scene with no room: a scenario's scratch row is not shared. */
  designId?: string | undefined;
}

export function RealtimeProvider({ children, designId }: RealtimeProviderProps) {
  const design = useDesignStore();
  const router = useRouter();
  const { NEXT_PUBLIC_REALTIME_PORT } = getEnv();

  /**
   * Built during render and connected in the effect below.
   *
   * `createRealtimeStore` opens nothing on its own, which is what makes this
   * legal: a lazy initialiser runs during render, and a socket opened there
   * would be a side effect in render — twice over under StrictMode.
   *
   * A design's id does not change without a route change, and a route change
   * remounts this. If that ever stops being true, the fix is a `key`, not a
   * second effect that rebuilds the store.
   */
  const [store] = useState(() => {
    const url = designId === undefined ? null : roomUrl(designId, NEXT_PUBLIC_REALTIME_PORT);
    const seeded = design.getState();
    return createRealtimeStore(url, {
      /*
       * Where this document's log already stands.
       *
       * Without it a client that joined an existing design and dropped before
       * receiving anything would resume from zero, be told the gap is
       * unservable, and reload a document it was never behind on.
       */
      initialLogPosition: seeded.basePosition + seeded.history.length,
      /**
       * A relayed command is an ordinary command — Phase 15 is what made that
       * true, and this phase inherits it rather than adding a second path.
       *
       * Not `dispatch`: that would send it straight back out, and would put
       * somebody else's edit on this client's undo stack, where Ctrl+Z would
       * take back work that is not yours.
       *
       * The two arms are step 2.5's split. A relay carries no position, so it
       * can only be applied — the log entry waits for the `persisted` that says
       * what Postgres called it.
       */
      onCommand: (ref, command, label) => {
        design.getState().applyRemotePreview(ref, command, label);
      },
      onPersisted: (entries) => {
        design.getState().confirmRemote(entries);
      },
      /**
       * The gap was wider than the replay buffer. Refetching the route is the
       * cheapest correct answer — the server component re-reads the design and
       * its history window, which is exactly the state a fresh join has.
       */
      onMustReload: () => {
        router.refresh();
      },
      /**
       * Refused: somebody else holds that node. Take back what was applied
       * optimistically, by inverse — nothing was relayed, because a claim is
       * asked for before anything goes out, so nobody else saw it.
       */
      onLockResult: (entityId, granted) => {
        if (!granted) design.getState().rollbackDenied(entityId);
      },
    });
  });

  useEffect(() => {
    if (designId === undefined) return undefined;

    store.getState().connect();

    /*
     * Both directions of the document's half of the room, pushed rather than
     * rendered.
     *
     * Subscribed imperatively for the same reason the cursors are: a drag moves
     * the document at pointer rate, and routing that through React would
     * re-render this subtree on every frame. Nothing here reads into a hook.
     *
     * The seam runs inward — `RealtimeProvider` mounts INSIDE `DesignProvider`,
     * so the document cannot call out to a store that does not exist when it is
     * built. It offers, and this subscribes.
     */
    const unsubscribe = design.subscribe((state, previous) => {
      // Re-offering the whole pending list is deliberate: the relay drops a ref
      // whose payload has not moved, so this needs no memory of what it sent.
      if (state.history !== previous.history || state.design !== previous.design) {
        for (const each of pendingRelay(state)) {
          store.getState().relay(each.ref, each.command, each.label);
        }
      }
      if (state.lastPersisted !== previous.lastPersisted) {
        store.getState().reportPersisted(state.lastPersisted);
      }
      // Nodes this client has edited and does not yet hold. Asking twice is
      // free — re-acquiring your own lock is granted — so this needs no memory
      // of what it already asked for.
      if (state.claims !== previous.claims) {
        for (const nodeId of state.claims) store.getState().requestLock(nodeId);
      }
    });

    /*
     * And the room's answer, back into the document.
     *
     * `selfConnectionId` rides along because "held by me" and "held by somebody
     * else" are different facts and only one of them refuses an edit — and only
     * one of them draws a marker.
     */
    const unsubscribeLocks = store.subscribe((state, previous) => {
      if (state.locks === previous.locks && state.selfConnectionId === previous.selfConnectionId) {
        return;
      }
      design.getState().setLocks(state.locks, state.selfConnectionId);
    });

    return () => {
      unsubscribe();
      unsubscribeLocks();
      store.getState().disconnect();
    };
  }, [store, designId, design]);

  return (
    <RealtimeStoreContext value={designId === undefined ? null : store}>
      {children}
    </RealtimeStoreContext>
  );
}

/**
 * `null` whenever there is no room — a scenario, a design before the socket
 * opens, or an app with no Redis configured. Every consumer has to handle that,
 * which is the point: presence is an addition to the board, never a
 * prerequisite for it.
 */
export function useRealtimeStore(): RealtimeStore | null {
  return useContext(RealtimeStoreContext);
}

/**
 * Subscribe to one slice, with a fallback for "there is no room".
 *
 * Hooks cannot be called conditionally, so this always calls `useStore` — on a
 * throwaway empty store when there is none, which costs one object per render
 * of a component that has nothing to show anyway.
 */
export function useRealtime<Slice>(
  selector: (state: RealtimeState) => Slice,
  whenAbsent: Slice,
): Slice {
  const store = useRealtimeStore();
  const [fallback] = useState(() =>
    createRealtimeStore(null, {
      onCommand: () => {},
      onPersisted: () => {},
      onMustReload: () => {},
    }),
  );
  const slice = useStore(store ?? fallback, selector);
  return store === null ? whenAbsent : slice;
}
