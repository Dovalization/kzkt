import { createStore, type StoreApi } from "zustand/vanilla";

import {
  type ClientMessage,
  type CursorPoint,
  parseServerMessage,
  type Participant,
  type PersistedEntry,
} from "@/realtime/message";

import type { Command } from "@/design/history";
import type { WorkloadSpec } from "@/simulation/workload";

/**
 * The browser's half of a room: one socket, and who else is in it.
 *
 * `store.ts` because that is what it is — the fence names the impure side by
 * exclusion and this filename already matches, so the context needs no
 * exemption (`docs/MILESTONE-17.md`). The pure half is `message.ts`, which is
 * fenced with nothing granted at all.
 *
 * Built on `createStore` from `zustand/vanilla` for the same reason
 * `design/store.ts` is: a layer that exports a React hook cannot be driven
 * without React, and the socket has to be drivable from a test. React binds at
 * the edge, in `components/canvas/`.
 *
 * **Losing the socket must never cost you the board.** Invariant 6 says every
 * design is always simulable, so nothing here gates editing — a disconnect
 * empties the roster and the cursors, because presence that lies is worse than
 * no presence, and leaves the document alone.
 */

/**
 * 5Hz, the budget settled at the gate. Interpolation in the renderer is what
 * makes this look smoother than a raw 10Hz stream rather than steppier — see
 * `docs/MILESTONE-17.md` step 0.
 *
 * Enforced here rather than at the pointer handler so it cannot be bypassed by
 * a second caller: this is a cost commitment, not a rendering preference.
 */
const CURSOR_INTERVAL_MS = 200;

/** Backoff between reconnect attempts, in ms. Flat after the last one. */
const RETRY_DELAYS_MS = [500, 1_000, 2_000, 5_000, 10_000];

/**
 * The throttle slot the traffic model shares with relayed commands. Safe
 * alongside them because a command's key is its `ref`, and a ref is a UUID.
 */
const WORKLOAD_KEY = "workload";

export type RealtimeStatus =
  /**
   * Nothing is connected and nothing is trying: no `REDIS_URL`, the server said
   * 503, or `disconnect()` was called. Single-player, and not an error.
   */
  | "unavailable"
  | "connecting"
  | "open"
  /** Dropped and retrying. The board stays editable throughout. */
  | "reconnecting"
  /** Refused — 401 or 404. Retrying would not help, so nothing does. */
  | "refused";

export interface RealtimeState {
  status: RealtimeStatus;
  /** Everyone in the room, including you. Empty whenever the socket is not open. */
  participants: Participant[];
  /** Latest known pointer per connection, excluding your own. */
  cursors: Map<string, CursorPoint>;
  /** entityId → the connection holding it. */
  locks: Map<string, string>;
  /** This socket's own connection, once the server has said. Null until then. */
  selfConnectionId: string | null;
  /**
   * Entities this client has asked for and has not been answered about.
   *
   * The window an optimistic edit lives in: a claim is made on selecting, the
   * answer is a round trip away, and the board stays editable throughout. A
   * command touching one of these may still be taken back by `rollbackDenied`,
   * so `RealtimeProvider` holds its relay until this clears rather than putting
   * an edit on everybody's board that this client may be about to un-make.
   *
   * Empty whenever the socket is not open: no answer is coming, and gating a
   * relay forever is worse than sending one nothing will refuse.
   */
  unansweredClaims: ReadonlySet<string>;
  /** The highest relayed position this client has seen, for a resume. */
  seenLogPosition: number;

  /** Throttled to the cursor budget; the newest position wins. */
  moveCursor: (at: CursorPoint | undefined) => void;
  /**
   * Send an edit for everyone to apply now. `ref` is minted by the caller and
   * is what the `persisted` report later ties a position to.
   */
  relay: (ref: string, command: Command, label: string) => void;
  /**
   * Send the traffic model for everyone to adopt. Whole and last-write-wins —
   * it has no position, because it is not part of the document (invariant 4).
   */
  relayWorkload: (workload: WorkloadSpec) => void;
  /** Report what Postgres assigned, once a save has returned. */
  reportPersisted: (entries: readonly PersistedEntry[]) => void;
  requestLock: (entityId: string) => void;
  releaseLock: (entityId: string) => void;
  /**
   * Open the socket. Separate from construction so that building the store is
   * free of side effects — a React provider creates one during render and can
   * only be allowed to if nothing happens until an effect says so.
   */
  connect: () => void;
  disconnect: () => void;
}

export type RealtimeStore = StoreApi<RealtimeState>;

export interface RealtimeOptions {
  /**
   * Somebody's edit, to apply to the document at once and hold under `ref`
   * until a position arrives. Includes this client's OWN commands: the relay
   * publishes to the whole channel, and only cursors are filtered by sender.
   * Recognising your own `ref` is the receiver's job.
   */
  onCommand: (ref: string, command: Command, label: string) => void;
  /** Positions for commands already applied — file them into the log. */
  onPersisted: (entries: readonly PersistedEntry[]) => void;
  /**
   * Somebody else's traffic model, to adopt wholesale. Never this client's own:
   * an echo is recognised on the way in, unlike a command, where the receiver
   * has a `ref` to match and a log entry to reconcile.
   */
  onWorkload?: (workload: WorkloadSpec) => void;
  /**
   * The gap was wider than the replay buffer, so nobody can say what was
   * missed. The caller refetches the document.
   */
  onMustReload: () => void;
  /** The answer to a lock this client asked for. */
  onLockResult?: (entityId: string, granted: boolean) => void;
  /**
   * Access to this design was taken away mid-session. The board is already
   * stale — what it shows is a document this person may no longer read — so
   * the caller's job is to say so and get a fresh answer from the route.
   */
  onRevoked?: () => void;
  /**
   * Where this document's log already stands, so a resume asks for the right
   * window.
   *
   * Absent means zero, which is only right for a document with no history. A
   * client that joined an existing design and dropped before receiving anything
   * would otherwise ask for everything, be told the gap is unservable, and
   * reload a document it was never behind on.
   */
  initialLogPosition?: number;
  /** Injected so a test can drive one without a network. */
  createSocket?: (url: string) => WebSocket;
}

/**
 * Where this design's room is.
 *
 * A PORT in local dev, where `pnpm dev:realtime` serves rooms separately
 * because the Vercel upgrade cannot run under `next dev`; otherwise this app,
 * same origin. `null` means single-player.
 *
 * **The hostname always comes from the page, never from config**, and that is
 * not a detail. The dev server authenticates by reading the session cookie, and
 * `localhost` and `127.0.0.1` are cross-site to a `SameSite=Lax` cookie — so a
 * page on one host connecting to a socket hard-coded to the other sends no
 * cookie and is refused. Holding two sessions open across those two hosts is
 * exactly what `next.config.ts`'s `allowedDevOrigins` exists for, and pinning
 * the socket's host broke it.
 */
export function roomUrl(designId: string, devPort: string | undefined): string | null {
  if (typeof window === "undefined") return null;

  const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
  return devPort === undefined
    ? `${scheme}//${window.location.host}/api/rooms/${designId}`
    : `${scheme}//${window.location.hostname}:${devPort}/rooms/${designId}`;
}

/** The furthest position in a batch. Ordered oldest-first, but not assumed to be. */
const lastPosition = (entries: readonly PersistedEntry[]): number =>
  entries.reduce((highest, entry) => Math.max(highest, entry.logPosition), 0);

/** What the throttle remembers per key: the last payload, when it went, and a held frame. */
interface RelaySlot {
  encoded: string;
  sentAt: number;
  trailing: ReturnType<typeof setTimeout> | null;
}

/**
 * Leading edge, then at most once per interval, then a trailing frame.
 *
 * `dispatch` fires at pointer rate during a drag, so an unthrottled relay would
 * put ~120Hz of full payloads on a socket whose cursor budget is 5Hz. Leading
 * edge keeps a discrete change — a stepper click, an insertion — at one publish
 * with no added latency; the trailing frame guarantees the final state of a drag
 * always lands.
 *
 * Idempotent by design: a key whose payload has not moved is dropped, so a
 * caller can re-offer everything pending on every store change without having to
 * track what it already sent.
 *
 * Keyed by a command's `ref` or by `WORKLOAD_KEY`, which cannot collide: refs are
 * UUIDs. A factory over the map rather than a closure inside the store, so the
 * store factory stays inside its size budget.
 */
const throttledPublisher =
  (relayed: Map<string, RelaySlot>) =>
  (key: string, encoded: string, publish: (encoded: string) => void) => {
    const known = relayed.get(key);
    if (known?.encoded === encoded) return;

    const elapsed = known === undefined ? Infinity : Date.now() - known.sentAt;
    if (elapsed >= CURSOR_INTERVAL_MS) {
      relayed.set(key, { encoded, sentAt: Date.now(), trailing: null });
      publish(encoded);
      return;
    }

    // Inside the window: hold the newest payload and let one timer send it.
    // `known` is defined here — `elapsed` is only finite when it is.
    if (known === undefined) return;
    if (known.trailing !== null) clearTimeout(known.trailing);
    known.trailing = setTimeout(() => {
      const latest = relayed.get(key);
      if (latest === undefined) return;
      latest.sentAt = Date.now();
      latest.trailing = null;
      publish(latest.encoded);
    }, CURSOR_INTERVAL_MS - elapsed);
    known.encoded = encoded;
  };

export function createRealtimeStore(url: string | null, options: RealtimeOptions): RealtimeStore {
  const openSocket = options.createSocket ?? ((target: string) => new WebSocket(target));

  return createStore<RealtimeState>()((set, get) => {
    /** Mutation lives behind one const-owned object, per the house rule. */
    const live: {
      socket: WebSocket | null;
      attempt: number;
      retry: ReturnType<typeof setTimeout> | null;
      cursorTimer: ReturnType<typeof setInterval> | null;
      /** Newest position since the last publish, or `undefined` for "left the board". */
      pendingCursor: { at: CursorPoint | undefined } | null;
      /**
       * Entities this client holds, so a release can be honest about what it
       * is giving up. NOT refreshed from here: a browser timer is throttled the
       * moment its tab is backgrounded, and a lease governed by that would drop
       * every lock you hold whenever you looked at something else. The session
       * refreshes them server-side, where it already runs a heartbeat and
       * already knows what this connection took.
       */
      held: Set<string>;
      /**
       * Whether this store is supposed to have a connection — `connect()` to
       * `disconnect()`, spanning the gaps between retries.
       *
       * One flag rather than the pair it replaced. A `stopped` latch that
       * `connect()` never cleared made a reconnect impossible, which under
       * StrictMode's mount → cleanup → mount meant no socket at all in dev;
       * and `live.socket !== null` could not stand in for it, because during a
       * backoff there is no socket and the store is still very much running.
       */
      running: boolean;
      /** Whether this store has ever had an open socket — see `onopen`. */
      hasOpened: boolean;
      /** Per-ref relay throttle: what was last sent, when, and a held frame. */
      relayed: Map<string, RelaySlot>;
    } = {
      socket: null,
      attempt: 0,
      retry: null,
      cursorTimer: null,
      pendingCursor: null,
      held: new Set(),
      running: false,
      hasOpened: false,
      relayed: new Map(),
    };

    /** Reports whether it went, which is what `requestLock` needs to know. */
    const send = (message: ClientMessage): boolean => {
      if (live.socket?.readyState !== WebSocket.OPEN) return false;
      live.socket.send(JSON.stringify(message));
      return true;
    };

    /** A claim is settled — granted, refused, released, or never sent. */
    const answered = (entityId: string) => {
      set((state) => {
        if (!state.unansweredClaims.has(entityId)) return {};
        const rest = new Set(state.unansweredClaims);
        rest.delete(entityId);
        return { unansweredClaims: rest };
      });
    };

    /**
     * Drop everything this client believed about who else is here.
     *
     * Named for the three fields it clears rather than for "the room", which
     * would read as the Redis-side room this cannot reach. What goes is only
     * ever the local VIEW: presence that lies is worse than none, so a socket
     * that is gone shows nothing rather than a ghost cursor and a lock badge on
     * a node nobody is editing.
     *
     * `seenLogPosition` deliberately survives — it is what the resume asks
     * from — and so does the document, which no lost socket may touch.
     */
    const clearPresenceAndLocks = () => {
      set({
        participants: [],
        cursors: new Map(),
        locks: new Map(),
        selfConnectionId: null,
        unansweredClaims: new Set(),
      });
    };

    const receive = (raw: string) => {
      const message = parseServerMessage(raw);
      if (message === null) return;

      if (message.kind === "presence") {
        set({ participants: message.participants, selfConnectionId: message.you });
        // Somebody who left keeps no cursor behind.
        const present = new Set(message.participants.map((each) => each.connectionId));
        set((state) => ({
          cursors: new Map([...state.cursors].filter(([id]) => present.has(id))),
        }));
        return;
      }

      if (message.kind === "cursor") {
        set((state) => {
          const cursors = new Map(state.cursors);
          if (message.at === undefined) cursors.delete(message.connectionId);
          else cursors.set(message.connectionId, message.at);
          return { cursors };
        });
        return;
      }

      if (message.kind === "locks") {
        set({
          locks: new Map(message.held.map((each) => [each.entityId, each.connectionId])),
        });
        return;
      }

      /*
       * Access was taken away while we were connected. The socket is closing
       * behind this frame, and retrying would only be refused — so stop for
       * good, exactly as a 401 at the upgrade does, rather than climbing the
       * retry ladder to discover the same thing.
       */
      if (message.kind === "revoked") {
        options.onRevoked?.();
        get().disconnect();
        set({ status: "refused" });
        return;
      }

      if (message.kind === "lockResult") {
        if (message.granted) live.held.add(message.entityId);
        /*
         * Announced first, and settled only afterwards. The order is the whole
         * mechanism, and getting it the other way round shipped the bug this
         * gate exists to prevent.
         *
         * A denial is handled by rolling the edit back, which changes the
         * document — and a document change is what makes `RealtimeProvider`
         * offer everything pending. Clearing this first meant the offer ran
         * with the claim already settled and the entry not yet withdrawn, so
         * the refused edit went out one step before it was taken back. Held
         * until the callback has had its say, then cleared, which is itself the
         * signal that releases anything a GRANT left standing.
         */
        options.onLockResult?.(message.entityId, message.granted);
        answered(message.entityId);
        return;
      }

      if (message.kind === "resumed") {
        if (message.mustReload) {
          options.onMustReload();
          return;
        }
        if (message.entries.length === 0) return;
        // Persisted already, so they go straight into the log — there is no
        // preview step for an edit that finished before this client returned.
        set({ seenLogPosition: Math.max(get().seenLogPosition, lastPosition(message.entries)) });
        options.onPersisted(message.entries);
        return;
      }

      if (message.kind === "persisted") {
        set({ seenLogPosition: Math.max(get().seenLogPosition, lastPosition(message.entries)) });
        options.onPersisted(message.entries);
        return;
      }

      if (message.kind === "workload") {
        const encoded = JSON.stringify(message.workload);
        const known = live.relayed.get(WORKLOAD_KEY);
        // Ours, come back around — the channel carries it to its own sender.
        // Already applied here before it went out, so there is nothing to do.
        if (known?.encoded === encoded) return;

        /*
         * Recorded as what is on the wire, so applying it below cannot bounce
         * it back out. Skipped while a trailing send is pending: this client is
         * mid-drag, and overwriting the payload that timer is holding would
         * publish somebody else's value under our own hand.
         *
         * `sentAt: 0` because THIS CLIENT did not send anything. The throttle
         * governs how often we publish, so starting its clock on somebody
         * else's message would make the next local change wait out a window it
         * never earned.
         */
        if (known?.trailing == null) {
          live.relayed.set(WORKLOAD_KEY, { encoded, sentAt: 0, trailing: null });
        }
        options.onWorkload?.(message.workload);
        return;
      }

      options.onCommand(message.ref, message.command, message.label);
    };

    const openConnection = () => {
      if (!live.running || url === null) return;
      set({ status: live.attempt === 0 ? "connecting" : "reconnecting" });

      const socket = openSocket(url);
      live.socket = socket;

      socket.onopen = () => {
        live.attempt = 0;
        set({ status: "open" });

        /*
         * Only after a drop — but "after a drop" is a fact about this socket,
         * not about whether anything was seen.
         *
         * It used to key on `seenLogPosition > 0`, which is silently wrong for
         * the commonest gap there is: open a design that already has history,
         * receive nothing, sleep the laptop, come back. Nothing had been seen,
         * so nothing was asked for, and everything that happened meanwhile was
         * lost without a trace.
         */
        if (!live.hasOpened) {
          live.hasOpened = true;
          return;
        }
        send({ kind: "resume", sinceLogPosition: get().seenLogPosition });
      };

      socket.onmessage = (event: MessageEvent<string>) => {
        receive(typeof event.data === "string" ? event.data : "");
      };

      socket.onclose = () => {
        // A socket that is no longer the live one has already been replaced or
        // shut down, and `close()` reports asynchronously — so this fires after
        // a reconnect has begun. Acting on it would empty the NEW connection's
        // roster and schedule a retry on its behalf, opening a third socket.
        if (live.socket !== socket) return;
        live.socket = null;

        clearPresenceAndLocks();
        if (!live.running) return;

        // 1008/1011-class refusals and the handshake failures behind them are
        // not worth retrying — a 401 will still be a 401 in five seconds. The
        // browser reports a failed handshake as an abnormal close, so this
        // leans on the attempt count rather than a status nobody hands us.
        if (live.attempt >= RETRY_DELAYS_MS.length) {
          set({ status: "refused" });
          return;
        }

        set({ status: "reconnecting" });
        const delay = RETRY_DELAYS_MS[live.attempt] ?? RETRY_DELAYS_MS.at(-1) ?? 10_000;
        live.attempt += 1;
        live.retry = setTimeout(openConnection, delay);
      };

      // `onerror` is followed by `onclose`, so retry lives in one place.
      socket.onerror = () => {};
    };

    const publishThrottled = throttledPublisher(live.relayed);

    /**
     * One timer, latest-position-wins — rather than a queue of frames.
     *
     * A queue would deliver a trail of stale positions after a fast drag, which
     * costs the same and looks worse. Nothing is published while the pointer is
     * still, which is most of the time and most of the saving.
     */
    const startTimers = () => {
      live.cursorTimer = setInterval(() => {
        const pending = live.pendingCursor;
        if (pending === null) return;
        live.pendingCursor = null;
        send({ kind: "cursor", ...(pending.at === undefined ? {} : { at: pending.at }) });
      }, CURSOR_INTERVAL_MS);
    };

    return {
      status: url === null ? "unavailable" : "connecting",
      participants: [],
      cursors: new Map(),
      locks: new Map(),
      selfConnectionId: null,
      unansweredClaims: new Set(),
      seenLogPosition: options.initialLogPosition ?? 0,

      moveCursor: (at) => {
        live.pendingCursor = { at };
      },

      relay: (ref, command, label) => {
        publishThrottled(ref, JSON.stringify({ command, label }), (encoded) => {
          const held = JSON.parse(encoded) as { command: Command; label: string };
          send({ kind: "command", ref, command: held.command, label: held.label });
        });
      },

      /*
       * The traffic model, on the same throttle as an edit and for the same
       * reason: the read/write split is a range input, so dragging it fires at
       * pointer rate.
       *
       * Whole rather than a delta — it is last-write-wins on the wire, matching
       * what the column already does. Dropping an unchanged payload is what
       * stops a received workload bouncing straight back out: applying one
       * moves the document, the seam re-offers it, and it is recognised as the
       * value already on the wire.
       */
      relayWorkload: (workload) => {
        publishThrottled(WORKLOAD_KEY, JSON.stringify(workload), (encoded) => {
          send({ kind: "workload", workload: JSON.parse(encoded) as WorkloadSpec });
        });
      },

      reportPersisted: (entries) => {
        if (entries.length === 0) return;
        send({ kind: "persisted", entries: [...entries] });
      },

      requestLock: (entityId) => {
        // Only a claim that actually went out is outstanding. A board with no
        // room sends nothing and so gates nothing, which is invariant 6 —
        // mounting a room must not change whether editing works.
        if (!send({ kind: "lock", entityId, intent: "acquire" })) return;
        set((state) => ({ unansweredClaims: new Set(state.unansweredClaims).add(entityId) }));
      },

      connect: () => {
        // Idempotent: an effect that re-runs must not open a second socket or a
        // second pair of timers. Reconnectable too — StrictMode's mount →
        // cleanup → mount calls this again after a `disconnect()`.
        if (live.running) return;
        live.running = true;
        live.attempt = 0;
        startTimers();
        openConnection();
      },

      releaseLock: (entityId) => {
        live.held.delete(entityId);
        // Deselected before the answer came back: nothing is waiting on it any
        // more, and an entry left here would gate the relay indefinitely.
        answered(entityId);
        send({ kind: "lock", entityId, intent: "release" });
      },

      disconnect: () => {
        live.running = false;
        if (live.retry !== null) clearTimeout(live.retry);
        if (live.cursorTimer !== null) clearInterval(live.cursorTimer);
        live.retry = null;
        live.cursorTimer = null;
        live.held.clear();
        live.pendingCursor = null;
        for (const each of live.relayed.values()) {
          if (each.trailing !== null) clearTimeout(each.trailing);
        }
        live.relayed.clear();
        // Closed before it is forgotten, or the socket outlives the store. The
        // reference is dropped first, so the close this triggers is recognised
        // as belonging to a socket that is no longer live.
        const closing = live.socket;
        live.socket = null;
        closing?.close();
        clearPresenceAndLocks();
        // Not `"connecting"`: nothing is. Saying otherwise left the store
        // reporting a connection attempt that would never resolve.
        set({ status: "unavailable" });
      },
    };
  });
}

/**
 * Everyone but you, which is what a roster is actually for showing.
 *
 * Takes the roster rather than the whole state so a React component can call it
 * against the one slice it subscribed to. Selecting all of `RealtimeState` to
 * reach `participants` would re-render that component at cursor rate.
 *
 * Still one entry per CONNECTION, so your colleague's two tabs are two rows —
 * matching the cursors, where they are unavoidably two pointers. Collapsing
 * them here would leave a roster of three beside four cursors, and pick one of
 * the two colours to stand for both.
 */
export const otherUsersInRoom = (
  participants: readonly Participant[],
  selfUserId: string,
): Participant[] => participants.filter((each) => each.userId !== selfUserId);
