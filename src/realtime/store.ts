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

/** Backoff for the first few reconnect attempts, in ms — the fast ramp. */
const RETRY_DELAYS_MS = [500, 1_000, 2_000, 5_000, 10_000];

/**
 * How often to try once the fast ramp is spent, in ms. Forever, not a last
 * attempt.
 *
 * The ramp used to END, latching `status: "refused"` on the reasoning that a
 * 401 will still be a 401 in five seconds. True of a 401, and the browser gives
 * no status for a failed handshake — so that same eighteen seconds also caught
 * a deploy restarting the route, a laptop waking, and a tunnel dropping. Every
 * open tab went silently single-player until somebody reloaded, which nobody
 * does, because nothing said anything had happened.
 *
 * A refusal is now established by ASKING (`probeRefusal`) rather than inferred
 * from a count, so this can keep going without ever hammering a door that is
 * genuinely shut.
 */
const RECONNECT_IDLE_MS = 30_000;

/**
 * The throttle slot the traffic model shares with relayed commands. Safe
 * alongside them because a command's key is its `ref`, and a ref is a UUID.
 */
const WORKLOAD_KEY = "workload";

export type RealtimeStatus =
  /**
   * Nothing is connected and nothing is trying: no room for this scene, or
   * `disconnect()` was called. Single-player, and not an error.
   */
  | "unavailable"
  | "connecting"
  | "open"
  /**
   * Dropped, and still trying — forever, on a slow cadence once the fast ramp
   * is spent. The board stays editable throughout.
   *
   * This is where an outage lives, and it used to time out into `"refused"`
   * after eighteen seconds, which made a deploy or a sleeping laptop
   * indistinguishable from being turned away.
   */
  | "reconnecting"
  /**
   * Turned away, established by asking rather than by giving up: `401` not
   * signed in, `404` no role on this design, `503` no realtime on this
   * deployment. Retrying genuinely would not help, so nothing does — not even
   * coming back online, which grants nobody a role.
   */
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
  /**
   * Whether a failed handshake was a refusal rather than an outage. Injected
   * for the same reason `createSocket` is — see `probeByFetch` for what the
   * real one asks and why it has to ask over HTTP.
   */
  probeRefusal?: (url: string) => Promise<boolean>;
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

/**
 * The same room, addressed over plain HTTP — which is where a real status code
 * can be had.
 *
 * A WebSocket handshake that fails arrives as an abnormal close with nothing on
 * it: no code, no reason, no way to tell "you may not" from "nobody answered".
 * An ordinary request to the same path does get an answer, because every check
 * the route makes happens BEFORE the upgrade and returns a plain `Response`.
 */
const roomProbeUrl = (url: string): string => url.replace(/^ws/, "http");

/**
 * Whether the room is refusing this client, as opposed to being unreachable.
 *
 * `401` is not signed in and `404` is no role on this design — neither changes
 * by asking again, so both stop the retry for good. `503` is the route saying
 * realtime is not configured on this deployment, which is a fact about the
 * deploy rather than the moment, so it stops too.
 *
 * Everything else — any other status, and a request that does not complete at
 * all — means keep trying. A network error is the common case and is exactly
 * what must NOT be mistaken for a refusal, since that mistake is the bug this
 * exists to fix.
 */
const REFUSING_STATUSES = new Set([401, 404, 503]);

const probeByFetch = async (url: string): Promise<boolean> => {
  try {
    const response = await fetch(roomProbeUrl(url), { method: "GET", cache: "no-store" });
    return REFUSING_STATUSES.has(response.status);
  } catch {
    return false;
  }
};

/** Stands in where a slot records the wire rather than a send of our own. */
const noSend = (): void => undefined;

/** The furthest position in a batch. Ordered oldest-first, but not assumed to be. */
const lastPosition = (entries: readonly PersistedEntry[]): number =>
  entries.reduce((highest, entry) => Math.max(highest, entry.logPosition), 0);

/** What the throttle remembers per key: the last payload, when it went, and a held frame. */
interface RelaySlot {
  encoded: string;
  sentAt: number;
  trailing: ReturnType<typeof setTimeout> | null;
  /**
   * The newest caller's own send.
   *
   * Kept because a trailing frame has to publish the NEWEST payload, not the
   * one belonging to the call that happened to schedule the timer. The
   * alternative was decoding `encoded` back into arguments, which cost two type
   * assertions to undo a `JSON.stringify` that exists only to compare with.
   */
  publish: () => void;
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
 * Keyed by a command's `ref` or by `WORKLOAD_KEY`, which cannot collide: refs
 * are UUIDs.
 */
const throttledPublisher =
  (relayed: Map<string, RelaySlot>) => (key: string, encoded: string, publish: () => void) => {
    const known = relayed.get(key);
    if (known?.encoded === encoded) return;

    const elapsed = known === undefined ? Infinity : Date.now() - known.sentAt;
    if (elapsed >= CURSOR_INTERVAL_MS) {
      relayed.set(key, { encoded, sentAt: Date.now(), trailing: null, publish });
      publish();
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
      latest.publish();
    }, CURSOR_INTERVAL_MS - elapsed);
    known.encoded = encoded;
    known.publish = publish;
  };

/**
 * The two announcements worth retrying on, wired to a caller's `retryNow`.
 *
 * A laptop waking and a network returning are the moments when a failed
 * connection is most likely to succeed, and the browser says so — waiting out a
 * thirty-second backoff past either is time spent detached for no reason.
 *
 * Started for the whole life of a connected store rather than only while it is
 * reconnecting: `retryNow` is a no-op in every other state, and a listener that
 * comes and goes is one more thing to get wrong on a path that only runs when
 * something is already broken.
 *
 * `typeof window` guards both halves because this module is imported during
 * SSR, where neither global exists.
 */
const changeWatcher = (retryNow: () => void): { start: () => void; stop: () => void } => {
  const onVisible = () => {
    if (document.visibilityState === "visible") retryNow();
  };

  return {
    start: () => {
      if (typeof window === "undefined") return;
      window.addEventListener("online", retryNow);
      document.addEventListener("visibilitychange", onVisible);
    },
    stop: () => {
      if (typeof window === "undefined") return;
      window.removeEventListener("online", retryNow);
      document.removeEventListener("visibilitychange", onVisible);
    },
  };
};

/**
 * Everything this client believed about who else is here, unbelieved.
 *
 * Both the starting state and what a lost socket falls back to, which are the
 * same thing and were written twice until this was pulled out — a room you have
 * not joined and a room you have dropped out of look identical from here.
 *
 * What goes is only ever the local VIEW: presence that lies is worse than none,
 * so a socket that is gone shows nothing rather than a ghost cursor and a lock
 * badge on a node nobody is editing. `seenLogPosition` deliberately survives —
 * it is what the resume asks from — and so does the document, which no lost
 * socket may touch.
 *
 * A factory rather than a shared const because three of the five fields are
 * mutable collections, and handing every store the same `Map` would make one
 * room's roster show up in another's.
 */
const noRoomView = (): Pick<
  RealtimeState,
  "participants" | "cursors" | "locks" | "selfConnectionId" | "unansweredClaims"
> => ({
  participants: [],
  cursors: new Map(),
  locks: new Map(),
  selfConnectionId: null,
  unansweredClaims: new Set(),
});

export function createRealtimeStore(url: string | null, options: RealtimeOptions): RealtimeStore {
  const openSocket = options.createSocket ?? ((target: string) => new WebSocket(target));
  const probeRefusal = options.probeRefusal ?? probeByFetch;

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

    const clearPresenceAndLocks = () => set(noRoomView());

    const receive = (raw: string) => {
      const message = parseServerMessage(raw);
      if (message === null) return;

      if (message.kind === "presence") {
        // One `set`, because zustand notifies synchronously: two would leave a
        // subscriber reading the new roster beside the departed's cursor.
        const present = new Set(message.participants.map((each) => each.connectionId));
        set((state) => ({
          participants: message.participants,
          selfConnectionId: message.you,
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
          // No `publish`: this records what is already on the wire so the
          // dedupe recognises it. Any later local change replaces it with its
          // own send before a timer could reach for one.
          live.relayed.set(WORKLOAD_KEY, { encoded, sentAt: 0, trailing: null, publish: noSend });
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

        set({ status: "reconnecting" });

        /*
         * Inside the fast ramp, just try again — an outage of a second or two is
         * the overwhelmingly common case and does not deserve a round trip to
         * classify it.
         */
        const fast = RETRY_DELAYS_MS[live.attempt];
        if (fast !== undefined) {
          live.attempt += 1;
          live.retry = setTimeout(openConnection, fast);
          return;
        }

        /*
         * Past the ramp, something is persistently wrong — and only now is it
         * worth asking WHICH kind of wrong, because the two need opposite
         * answers and a failed handshake cannot tell them apart.
         *
         * Asked on every slow attempt rather than once, so a design whose access
         * is revoked DURING an outage still latches to refused rather than
         * retrying against a door that closed while nobody was looking.
         */
        live.attempt += 1;
        void probeRefusal(url).then((refused) => {
          // The store may have been torn down, or a re-arm may have opened a new
          // socket, while this was in flight.
          if (!live.running || live.socket !== null) return;
          if (refused) {
            set({ status: "refused" });
            return;
          }
          live.retry = setTimeout(openConnection, RECONNECT_IDLE_MS);
        });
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

    /**
     * Try now, because a condition changed that makes trying worth it.
     *
     * The slow retry is thirty seconds, which is the right cadence for waiting
     * on an outage and the wrong one for a laptop that just woke up or a network
     * that just came back — both are moments when the answer has almost
     * certainly changed, and both are announced by the browser. Waiting out a
     * backoff after them is time spent detached for no reason.
     *
     * Deliberately does nothing from `"refused"`: that state is now reached only
     * by ASKING and being told no, and coming back online does not grant anybody
     * a role. Nor from `"open"`, `"connecting"` or `"unavailable"` — there is
     * either a socket already or there was never going to be one.
     */
    const retryNow = () => {
      if (!live.running || get().status !== "reconnecting") return;
      if (live.retry !== null) clearTimeout(live.retry);
      live.retry = null;
      // Back to the top of the ramp: a changed condition is a fresh start, not
      // a continuation of the last failure.
      live.attempt = 0;
      openConnection();
    };

    const changes = changeWatcher(retryNow);

    return {
      status: url === null ? "unavailable" : "connecting",
      ...noRoomView(),
      seenLogPosition: options.initialLogPosition ?? 0,

      moveCursor: (at) => {
        live.pendingCursor = { at };
      },

      relay: (ref, command, label) => {
        publishThrottled(ref, JSON.stringify({ command, label }), () => {
          send({ kind: "command", ref, command, label });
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
        publishThrottled(WORKLOAD_KEY, JSON.stringify(workload), () => {
          send({ kind: "workload", workload });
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
        changes.start();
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
        changes.stop();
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
