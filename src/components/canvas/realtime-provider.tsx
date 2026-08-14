"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { useStore } from "zustand";

import { sceneHref } from "@/app/scenes";
import { onSignedOutElsewhere } from "@/components/auth/session-channel";
import { toast } from "@/components/ui/toast";
import { pendingRelay } from "@/design/store";
import {
  createRealtimeStore,
  type RealtimeState,
  type RealtimeStore,
  roomUrl,
} from "@/realtime/store";
import { env } from "@/shared/infra/env";

import { useDesignStore } from "./design-provider";
import { useInteractionStore } from "./interaction-provider";

import type { DesignStoreState } from "@/design/store";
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

declare global {
  interface Window {
    /** Development only, alongside `designStore`; see the effect that sets it. */
    realtimeStore?: RealtimeStore;
  }
}

interface RealtimeProviderProps {
  children: ReactNode;
  /** Absent for a scene with no room: a scenario's scratch row is not shared. */
  designId?: string | undefined;
}

export function RealtimeProvider({ children, designId }: RealtimeProviderProps) {
  const design = useDesignStore();
  const interaction = useInteractionStore();
  const router = useRouter();
  const { NEXT_PUBLIC_REALTIME_PORT } = env;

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
       * Not `setWorkload`: that one refuses a viewer, and a viewer watching the
       * traffic model change did not change it. Same split as
       * `applyRemotePreview` against `dispatch`.
       */
      onWorkload: (workload) => {
        design.getState().applyRemoteWorkload(workload);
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
       * Refused: somebody else got there first.
       *
       * Two things to undo, because a claim is made on selecting and the answer
       * takes a round trip to come back. The node goes out of the selection,
       * which is the claim itself; and anything already dispatched in that
       * window is taken back by inverse — which is usually nothing, and is a
       * drag's first frames when it is not.
       *
       * That nobody else saw those frames is `relayPending`'s doing, not this
       * function's, and it did not used to be true: the relay's leading edge put
       * the first frame on the socket before the answer came back, and taking it
       * back here left every other client holding a move no save would ever
       * confirm.
       */
      onLockResult: (entityId, granted) => {
        if (granted) return;
        design.getState().rollbackDenied(entityId);
        interaction.getState().claimRefused(entityId);
      },
      /**
       * Access was taken away while this tab was open.
       *
       * Sent somewhere rather than refreshed in place. The route is right to
       * 404 — a design you have no role on is indistinguishable from one that
       * does not exist, which is what stops it being an enumeration oracle —
       * but that is the answer to a REQUEST, and leaving somebody on a bare
       * 404 with no way back is not the answer to a person. The status stays
       * uniform; where the client goes afterwards is a separate choice.
       *
       * `replace`, not `push`: the design must not stay in history, or Back
       * walks straight into the 404 this just stepped around.
       *
       * The toast is what makes the navigation legible — a board that vanishes
       * and lands you on a list reads as the app breaking without it.
       */
      onRevoked: () => {
        toast.add({
          title: "Your access to this design was removed",
          description: "You can no longer edit or see live changes here.",
          type: "error",
        });
        router.replace(sceneHref.designs());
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
    /*
     * Re-offering the whole pending list is deliberate: the relay drops a ref
     * whose payload has not moved, so this needs no memory of what it sent, and
     * an edit `pendingRelay` withheld goes out on the next offer once its claim
     * has been answered.
     */
    const relayPending = (state: DesignStoreState) => {
      for (const each of pendingRelay(state, store.getState().unansweredClaims)) {
        store.getState().relay(each.ref, each.command, each.label);
      }
    };

    const unsubscribe = design.subscribe((state, previous) => {
      if (state.history !== previous.history || state.design !== previous.design) {
        relayPending(state);
      }
      if (state.lastPersisted !== previous.lastPersisted) {
        store.getState().reportPersisted(state.lastPersisted);
      }
      /*
       * The traffic model is persisted but is NOT a command, so nothing above
       * carries it — which is why two people editing one saved value saw
       * different numbers until a reload. Offered whole on every change; the
       * relay drops it when the payload has not moved, which is also what stops
       * one just received from going straight back out.
       */
      if (state.workload !== previous.workload) {
        store.getState().relayWorkload(state.workload);
      }
    });

    /*
     * The selection, as claims — which is what a lock now is.
     *
     * Selecting a node asks for it and deselecting gives it back
     * (`docs/MILESTONE-17.md`, step 5), so this diff is the whole acquisition
     * protocol. Asking twice would be free — re-acquiring your own lock is
     * granted — but the diff costs less than the round trips it saves on a
     * marquee.
     */
    const unsubscribeSelection = interaction.subscribe((state, previous) => {
      if (state.selection.nodes === previous.selection.nodes) return;
      for (const nodeId of state.selection.nodes) {
        if (!previous.selection.nodes.has(nodeId)) store.getState().requestLock(nodeId);
      }
      for (const nodeId of previous.selection.nodes) {
        if (!state.selection.nodes.has(nodeId)) store.getState().releaseLock(nodeId);
      }
    });

    /*
     * And the room's answer, back into both stores.
     *
     * Two readers of one fact, because a lock decides two different things: the
     * document refuses an edit to a held node, and the board refuses to select
     * one. Neither store reaches for the other — this pushes to both.
     *
     * `selfConnectionId` rides along because "held by me" and "held by somebody
     * else" are different facts and only one of them refuses anything — and
     * only one of them draws a marker.
     */
    /*
     * A claim being answered is what releases the frames `relayPending` held.
     * Its own subscription rather than a branch of the one below: the answer
     * that matters most is a GRANT, which changes nothing about the locks map
     * that this client did not already assume.
     */
    const unsubscribeClaims = store.subscribe((state, previous) => {
      if (state.unansweredClaims === previous.unansweredClaims) return;
      relayPending(design.getState());
    });

    const unsubscribeLocks = store.subscribe((state, previous) => {
      const hasNewConnection = state.selfConnectionId !== previous.selfConnectionId;
      if (state.locks === previous.locks && !hasNewConnection) return;

      design.getState().setLocks(state.locks, state.selfConnectionId);
      interaction.getState().setLocks(state.locks, state.selfConnectionId);

      /*
       * A new connection re-asks for whatever is already selected.
       *
       * Selection drives claims by CHANGING, and on a fresh socket it has not:
       * you clicked a node before the room was up, or you dropped and came back
       * still holding one on screen. Nothing else would ever ask for those, and
       * the alternative — a selection that quietly holds nothing — is exactly
       * the silent-lock failure this model was meant to remove.
       */
      if (!hasNewConnection || state.selfConnectionId === null) return;
      for (const nodeId of interaction.getState().selection.nodes) {
        store.getState().requestLock(nodeId);
      }
    });

    /*
     * Signed out in another tab.
     *
     * The tab that signs out disconnects by unmounting; the others have no idea
     * — the cookie is gone browser-wide, so they would 401 on any reload, and
     * they sit in the roster relaying edits until their socket drops. Two of
     * them did exactly that during step 8's viewer run.
     *
     * Cooperative by necessity rather than by preference: a JWT session leaves
     * nothing server-side to revoke, so no heartbeat check can see this the way
     * `revalidate` sees a removed role. `session-channel.ts` has the reasoning.
     */
    const stopListeningForSignOut = onSignedOutElsewhere(() => {
      store.getState().disconnect();
    });

    return () => {
      unsubscribe();
      unsubscribeSelection();
      unsubscribeClaims();
      unsubscribeLocks();
      stopListeningForSignOut();
      store.getState().disconnect();
    };
  }, [store, designId, design, interaction]);

  /**
   * Turning "somebody else has this" into a sentence, which needs all three
   * stores and is why it lives here.
   *
   * The document knows an edit was dropped; the interaction store knows a
   * selection was turned away; and only the room can turn the connection either
   * of them names into a person. Both of those stores describe a refusal
   * without showing one on purpose — they stay driveable with no React and no
   * toast library mounted at all — so the deciding happens once, out here.
   *
   * Subscribed rather than read through a hook because both need the PREVIOUS
   * value to tell a new refusal from the one already shown.
   *
   * The read-only refusal is not here: it is nothing to do with a room, it
   * happens on a design with no socket at all, and `DesignProvider` already
   * renders it.
   */
  useEffect(() => {
    const nameHolding = (connectionId: string | null): string | null => {
      if (connectionId === null) return null;
      const holder = store
        .getState()
        .participants.find((each) => each.connectionId === connectionId);
      return holder?.name ?? null;
    };

    /*
     * `null` arrives two ways and they read the same on purpose. A viewer is
     * told nobody's identity at all (`visibleTo`), and a connection can have
     * gone by the time this asks. Neither is worth distinguishing to whoever
     * just clicked: what they need is that the node is somebody's, not whose,
     * and the cursor and the disc on it already say that much without a name.
     */
    const heldTitle = (connectionId: string | null): string => {
      const name = nameHolding(connectionId);
      return name === null ? "Someone else is editing this" : `${name} is editing this`;
    };

    const unsubscribeRejected = design.subscribe((state, previous) => {
      const rejection = state.rejection;
      if (!rejection || rejection.occurrence === previous.rejection?.occurrence) return;
      if (rejection.reason !== "held-by-another") return;
      toast.add({
        title: heldTitle(rejection.holderConnectionId),
        description: "Your change wasn't applied.",
        type: "error",
      });
    });

    // No `description` on this one: nothing was attempted and nothing was lost,
    // so the title is the whole story — which is the difference from above,
    // where an edit really was dropped.
    const unsubscribeRefused = interaction.subscribe((state, previous) => {
      const refusal = state.selectionRefusal;
      if (!refusal || refusal.occurrence === previous.selectionRefusal?.occurrence) return;
      toast.add({ title: heldTitle(refusal.holderConnectionId), type: "info" });
    });

    return () => {
      unsubscribeRejected();
      unsubscribeRefused();
    };
  }, [store, design, interaction]);

  /**
   * The room, reachable from the console in development — the same reason the
   * document and the camera are.
   *
   * More load-bearing here than for either of those: half of what this store
   * does only happens on a reconnect or a gap, and both are states you cannot
   * reach by clicking. Driving `disconnect()`/`connect()` and moving
   * `seenLogPosition` by hand is what makes the resume paths testable at all
   * against a real socket, rather than only against a fake one in a unit test.
   */
  useEffect(() => {
    if (env.NODE_ENV === "production") return undefined;

    window.realtimeStore = store;
    return () => {
      delete window.realtimeStore;
    };
  }, [store]);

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
