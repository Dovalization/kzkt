import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRealtimeStore, otherUsersInRoom, roomUrl } from "@/realtime/store";

import type { ClientMessage, ServerMessage } from "@/realtime/message";
import type { WorkloadSpec } from "@/simulation/workload";

/**
 * The client seam, driven with no browser and no network.
 *
 * `createSocket` is injected for exactly this: the store is
 * `zustand/vanilla`, so it runs headlessly, and a fake socket that records
 * what it was sent is enough to exercise both directions. The room's own
 * behaviour is proved against real Redis in `tests/db/room.db.test.ts`; what is
 * proved here is what the browser does with what arrives.
 */

/** Minimal stand-in for the parts of `WebSocket` the store touches. */
class FakeSocket {
  static readonly OPEN = 1;
  readyState = 1;
  readonly sent: ClientMessage[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;

  send(raw: string) {
    this.sent.push(JSON.parse(raw) as ClientMessage);
  }
  close() {
    this.closed = true;
  }

  /** Drive the store as though the server had spoken. */
  deliver(message: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

const sockets: FakeSocket[] = [];
/** Live relays, in arrival order. */
const previewed: { ref: string; label: string }[] = [];
/** Positions, once their writer's save landed. */
const confirmed: number[] = [];
/** Traffic models adopted from somebody else, in arrival order. */
const adoptedWorkloads: WorkloadSpec[] = [];
const reloads = { count: 0 };

/**
 * Constructs AND connects. Construction is side-effect-free now, so a provider
 * can build one during render; every test here wants a live one.
 */
const store = (url: string | null = "ws://test/rooms/d1", initialLogPosition = 0) => {
  const realtime = createRealtimeStore(url, {
    initialLogPosition,
    onCommand: (ref, _command, label) => previewed.push({ ref, label }),
    onPersisted: (entries) => confirmed.push(...entries.map((each) => each.logPosition)),
    onWorkload: (workload) => adoptedWorkloads.push(workload),
    onMustReload: () => {
      reloads.count += 1;
    },
    /*
     * Never the real one, which would `fetch` a host that does not exist to
     * decide whether a failure was a refusal. Unreachable is the answer that
     * keeps the retry going, which is what every case here but the refusal ones
     * assumes.
     */
    probeRefusal: () => Promise.resolve(false),
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket as unknown as WebSocket;
    },
  });
  realtime.getState().connect();
  return realtime;
};

const latest = () => {
  const socket = sockets.at(-1);
  if (!socket) throw new Error("no socket was opened");
  return socket;
};

const participant = (connectionId: string, extra: Record<string, unknown> = {}) => ({
  connectionId,
  userId: `user-${connectionId}`,
  role: "editor" as const,
  ...extra,
});

beforeEach(() => {
  vi.useFakeTimers();
  sockets.length = 0;
  previewed.length = 0;
  confirmed.length = 0;
  adoptedWorkloads.length = 0;
  reloads.count = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("connecting", () => {
  it("is unavailable with nowhere to connect, and opens no socket", () => {
    const realtime = store(null);

    expect(realtime.getState().status).toBe("unavailable");
    expect(sockets).toHaveLength(0);
    realtime.getState().disconnect();
  });

  it("reports open once the socket does", () => {
    const realtime = store();
    expect(realtime.getState().status).toBe("connecting");

    latest().onopen?.();

    expect(realtime.getState().status).toBe("open");
    realtime.getState().disconnect();
  });

  /**
   * Presence that lies is worse than no presence, so a drop empties the roster
   * rather than leaving ghosts on the board.
   */
  it("forgets the room when the socket drops, and keeps retrying", () => {
    const realtime = store();
    latest().onopen?.();
    latest().deliver({
      kind: "presence",
      you: "me",
      participants: [participant("a"), participant("b")],
    });
    expect(realtime.getState().participants).toHaveLength(2);

    latest().onclose?.();

    expect(realtime.getState().participants).toEqual([]);
    expect(realtime.getState().cursors.size).toBe(0);
    expect(realtime.getState().status).toBe("reconnecting");

    vi.advanceTimersByTime(600);
    expect(sockets).toHaveLength(2);
    realtime.getState().disconnect();
  });

  /**
   * Everything past the fast ramp (`docs/MILESTONE-17.md`, step 11).
   *
   * The ramp used to END, latching `"refused"` on the reasoning that a 401 will
   * still be a 401 in five seconds. True of a 401 — but the browser gives no
   * status for a failed handshake, so the same eighteen seconds also caught a
   * deploy restarting the route and a laptop waking up, and every open tab went
   * silently single-player until somebody reloaded.
   */
  describe("once the fast ramp is spent", () => {
    /** The ramp itself, so a failure is advanced by exactly the delay it schedules. */
    const RAMP_DELAYS_MS = [500, 1_000, 2_000, 5_000, 10_000];

    const dropping = async (refused: boolean) => {
      const realtime = createRealtimeStore("ws://test/rooms/d1", {
        onCommand: () => {},
        onPersisted: () => {},
        onMustReload: () => {},
        probeRefusal: () => Promise.resolve(refused),
        createSocket: () => {
          const socket = new FakeSocket();
          sockets.push(socket);
          return socket as unknown as WebSocket;
        },
      });
      realtime.getState().connect();
      // Every attempt fails, which is what an outage looks like.
      for (const delay of RAMP_DELAYS_MS) {
        latest().onclose?.();
        await vi.advanceTimersByTimeAsync(delay);
      }
      // One more failure, the first past the ramp: the one that asks whether the
      // room is refusing. Flushed but not advanced, so no slow retry fires yet.
      latest().onclose?.();
      await vi.advanceTimersByTimeAsync(0);
      return realtime;
    };

    it("keeps trying when the room is merely unreachable", async () => {
      const realtime = await dropping(false);
      const spent = sockets.length;

      expect(realtime.getState().status).toBe("reconnecting");

      latest().onclose?.();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(sockets.length).toBeGreaterThan(spent);
      realtime.getState().disconnect();
    });

    it("stops for good when the room says it is refusing", async () => {
      const realtime = await dropping(true);
      const spent = sockets.length;

      expect(realtime.getState().status).toBe("refused");

      await vi.advanceTimersByTimeAsync(120_000);
      expect(sockets).toHaveLength(spent);
      realtime.getState().disconnect();
    });

    /*
     * The re-arm on `online` and on the tab becoming visible needs a DOM, and
     * this project is the node one — `tests/components/realtime-rearm.test.tsx`
     * covers it under jsdom.
     */
  });

  /**
   * StrictMode runs an effect mount → cleanup → mount, so this IS the sequence
   * a provider produces in development. A `stopped` latch that `connect()` never
   * cleared made the second mount a no-op, which meant no socket at all under
   * `next dev` — invisible until something rendered presence.
   */
  it("reconnects after a disconnect, the way a remount asks it to", () => {
    const realtime = store();
    realtime.getState().disconnect();
    realtime.getState().connect();

    expect(sockets).toHaveLength(2);
    latest().onopen?.();
    expect(realtime.getState().status).toBe("open");
    realtime.getState().disconnect();
  });

  it("says nothing is connected after a disconnect, rather than that one is pending", () => {
    const realtime = store();
    latest().onopen?.();

    realtime.getState().disconnect();

    expect(realtime.getState().status).toBe("unavailable");
  });

  /**
   * `close()` reports asynchronously, so a replaced socket's `onclose` lands
   * after its successor is already live. Acting on it would empty the new
   * connection's roster and schedule a retry on its behalf.
   */
  it("ignores the close of a socket it has already replaced", () => {
    const realtime = store();
    const first = latest();
    realtime.getState().disconnect();
    realtime.getState().connect();
    latest().onopen?.();
    latest().deliver({ kind: "presence", you: "me", participants: [participant("a")] });

    first.onclose?.();

    expect(realtime.getState().status).toBe("open");
    expect(realtime.getState().participants).toHaveLength(1);
    vi.advanceTimersByTime(20_000);
    expect(sockets).toHaveLength(2);
    realtime.getState().disconnect();
  });

  it("does not stack a second pair of timers when connect is called twice", () => {
    const realtime = store();
    latest().onopen?.();
    realtime.getState().connect();

    realtime.getState().moveCursor({ x: 1, y: 2 });
    vi.advanceTimersByTime(200);

    expect(latest().sent).toEqual([{ kind: "cursor", at: { x: 1, y: 2 } }]);
    realtime.getState().disconnect();
  });

  /**
   * It used to give up here, latching `"refused"` — see the `once the fast ramp
   * is spent` cases above for why that was wrong and what replaced it.
   */
  it("keeps trying after the backoff runs out, rather than giving up", async () => {
    const realtime = store();
    // Five delays, so five reconnects and then the slow cadence on the sixth drop.
    for (const delay of [500, 1_000, 2_000, 5_000, 10_000, 30_000]) {
      latest().onclose?.();
      await vi.advanceTimersByTimeAsync(delay);
    }
    const spent = sockets.length;

    expect(realtime.getState().status).toBe("reconnecting");

    latest().onclose?.();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sockets.length).toBeGreaterThan(spent);
    realtime.getState().disconnect();
  });
});

describe("the cursor budget", () => {
  /**
   * The gate persisted to 5Hz. Enforced in the store rather than at the pointer
   * handler so a second caller cannot bypass a cost commitment.
   */
  it("publishes at most once per interval, newest position winning", () => {
    const realtime = store();
    latest().onopen?.();

    for (const x of [1, 2, 3, 4, 5]) realtime.getState().moveCursor({ x, y: 0 });
    expect(latest().sent).toHaveLength(0);

    vi.advanceTimersByTime(200);

    expect(latest().sent).toEqual([{ kind: "cursor", at: { x: 5, y: 0 } }]);
    realtime.getState().disconnect();
  });

  it("publishes nothing at all while the pointer is still", () => {
    const realtime = store();
    latest().onopen?.();

    vi.advanceTimersByTime(2_000);

    expect(latest().sent).toEqual([]);
    realtime.getState().disconnect();
  });

  it("says when the pointer left rather than leaving it where it was", () => {
    const realtime = store();
    latest().onopen?.();
    realtime.getState().moveCursor(undefined);

    vi.advanceTimersByTime(200);

    expect(latest().sent).toEqual([{ kind: "cursor" }]);
    realtime.getState().disconnect();
  });
});

describe("the relay budget", () => {
  const move = (realtime: ReturnType<typeof store>, x: number) => {
    realtime.getState().relay("ref-1", { op: "move", nodeId: "api", to: { x, y: 0 } }, "moved");
  };

  /** A discrete edit must not pay a debounce nobody asked for. */
  it("sends the first frame of a ref immediately", () => {
    const realtime = store();
    latest().onopen?.();

    move(realtime, 1);

    expect(latest().sent).toHaveLength(1);
    realtime.getState().disconnect();
  });

  it("collapses a burst to one leading frame and one trailing", () => {
    const realtime = store();
    latest().onopen?.();

    for (const x of [1, 2, 3, 4, 5]) move(realtime, x);
    expect(latest().sent).toHaveLength(1);

    vi.advanceTimersByTime(200);

    // The trailing frame carries the NEWEST position, not the second one.
    expect(latest().sent).toHaveLength(2);
    expect(latest().sent.at(-1)).toMatchObject({
      kind: "command",
      command: { to: { x: 5, y: 0 } },
    });
    realtime.getState().disconnect();
  });

  /**
   * What lets the seam re-offer its whole pending list on every store change
   * without tracking what it already sent.
   */
  it("drops a ref whose payload has not moved", () => {
    const realtime = store();
    latest().onopen?.();
    move(realtime, 1);

    move(realtime, 1);
    vi.advanceTimersByTime(1_000);
    move(realtime, 1);

    expect(latest().sent).toHaveLength(1);
    realtime.getState().disconnect();
  });

  it("throttles each ref on its own clock", () => {
    const realtime = store();
    latest().onopen?.();

    move(realtime, 1);
    realtime.getState().relay("ref-2", { op: "setReplicas", nodeId: "api", replicas: 3 }, "scaled");

    expect(latest().sent).toHaveLength(2);
    realtime.getState().disconnect();
  });
});

/**
 * The traffic model is persisted but is not a `Command`, so nothing in the
 * command path carries it — two people editing one saved value saw different
 * numbers until a reload. It travels as its own kind, whole and
 * last-write-wins, because it has no position to order against (invariant 4).
 */
describe("the traffic model", () => {
  const workloadAt = (rps: number): WorkloadSpec => ({
    rps,
    segments: [{ id: "s1", label: "User traffic", source: "client", rate: { share: 1 } }],
  });

  it("goes out whole", () => {
    const realtime = store();
    latest().onopen?.();

    realtime.getState().relayWorkload(workloadAt(100));

    expect(latest().sent).toEqual([{ kind: "workload", workload: workloadAt(100) }]);
    realtime.getState().disconnect();
  });

  /** The read/write split is a range input, so dragging it fires at pointer rate. */
  it("collapses a drag to one leading frame and one trailing", () => {
    const realtime = store();
    latest().onopen?.();

    for (const rps of [10, 20, 30, 40]) realtime.getState().relayWorkload(workloadAt(rps));
    expect(latest().sent).toHaveLength(1);

    vi.advanceTimersByTime(200);

    expect(latest().sent).toHaveLength(2);
    expect(latest().sent.at(-1)).toMatchObject({ kind: "workload", workload: { rps: 40 } });
    realtime.getState().disconnect();
  });

  it("adopts somebody else's", () => {
    const realtime = store();
    latest().onopen?.();

    latest().deliver({ kind: "workload", connectionId: "them", workload: workloadAt(250) });

    expect(adoptedWorkloads).toEqual([workloadAt(250)]);
    realtime.getState().disconnect();
  });

  /**
   * The channel carries a workload back to its own sender, exactly as it does a
   * command. Applying that echo would be harmless but pointless; what matters
   * is the pair below it, where adopting one must not send it straight back.
   */
  it("ignores its own, come back around", () => {
    const realtime = store();
    latest().onopen?.();
    realtime.getState().relayWorkload(workloadAt(100));

    latest().deliver({ kind: "workload", connectionId: "me", workload: workloadAt(100) });

    expect(adoptedWorkloads).toEqual([]);
    realtime.getState().disconnect();
  });

  /**
   * The loop this would otherwise be. Adopting a workload moves the document,
   * the seam re-offers it, and it has to be recognised as the value already on
   * the wire — or two clients trade the same payload forever.
   */
  it("does not send back one it just adopted", () => {
    const realtime = store();
    latest().onopen?.();

    latest().deliver({ kind: "workload", connectionId: "them", workload: workloadAt(250) });
    realtime.getState().relayWorkload(workloadAt(250));
    vi.advanceTimersByTime(1_000);

    expect(latest().sent).toEqual([]);
    realtime.getState().disconnect();
  });

  it("still sends a change made on top of one it adopted", () => {
    const realtime = store();
    latest().onopen?.();
    latest().deliver({ kind: "workload", connectionId: "them", workload: workloadAt(250) });

    realtime.getState().relayWorkload(workloadAt(300));

    expect(latest().sent).toEqual([{ kind: "workload", workload: workloadAt(300) }]);
    realtime.getState().disconnect();
  });
});

describe("what arrives", () => {
  it("tracks cursors, and drops one when its owner leaves", () => {
    const realtime = store();
    latest().onopen?.();
    latest().deliver({
      kind: "presence",
      you: "me",
      participants: [participant("a"), participant("b")],
    });
    latest().deliver({ kind: "cursor", connectionId: "a", at: { x: 10, y: 20 } });
    latest().deliver({ kind: "cursor", connectionId: "b", at: { x: 30, y: 40 } });

    expect(realtime.getState().cursors.get("a")).toEqual({ x: 10, y: 20 });

    latest().deliver({ kind: "presence", you: "me", participants: [participant("b")] });

    expect(realtime.getState().cursors.has("a")).toBe(false);
    expect(realtime.getState().cursors.has("b")).toBe(true);
    realtime.getState().disconnect();
  });

  /**
   * A live relay carries no position, so it cannot advance `seenLogPosition` —
   * there is nothing yet to resume from. That is the whole of step 2.5's split
   * expressed in one assertion.
   */
  it("hands a live relay to the caller without logging it", () => {
    const realtime = store();
    latest().onopen?.();

    latest().deliver({
      kind: "command",
      connectionId: "other",
      ref: "ref-1",
      command: { op: "setReplicas", nodeId: "api", replicas: 4 },
      label: "scaled to 4",
    });

    expect(previewed).toEqual([{ ref: "ref-1", label: "scaled to 4" }]);
    expect(confirmed).toEqual([]);
    expect(realtime.getState().seenLogPosition).toBe(0);
    realtime.getState().disconnect();
  });

  it("advances what it has seen only once a position arrives", () => {
    const realtime = store();
    latest().onopen?.();

    latest().deliver({
      kind: "persisted",
      connectionId: "other",
      entries: [
        {
          ref: "ref-1",
          command: { op: "setReplicas", nodeId: "api", replicas: 4 },
          label: "scaled to 4",
          logPosition: 12,
          createdAt: "2026-08-12T00:00:00.000Z",
        },
      ],
    });

    expect(confirmed).toEqual([12]);
    expect(realtime.getState().seenLogPosition).toBe(12);
    realtime.getState().disconnect();
  });
});

describe("resuming", () => {
  it("asks for the gap after a drop, but not on a first connection", () => {
    const realtime = store();
    latest().onopen?.();
    expect(latest().sent).toEqual([]);

    latest().deliver({
      kind: "persisted",
      connectionId: "other",
      entries: [
        {
          ref: "ref-1",
          command: { op: "setReplicas", nodeId: "api", replicas: 2 },
          label: "scaled",
          logPosition: 7,
          createdAt: "2026-08-12T00:00:00.000Z",
        },
      ],
    });
    latest().onclose?.();
    vi.advanceTimersByTime(600);
    latest().onopen?.();

    expect(latest().sent).toEqual([{ kind: "resume", sinceLogPosition: 7 }]);
    realtime.getState().disconnect();
  });

  /**
   * The gap that used to be lost silently: join a design that already has
   * history, see nothing, sleep the laptop, come back. Keying the resume on
   * "have I seen anything" rather than "have I been connected before" asked for
   * nothing and dropped everything that happened meanwhile.
   */
  it("asks from the document's tip when it saw nothing before dropping", () => {
    const realtime = store("ws://test/rooms/d1", 41);
    latest().onopen?.();
    latest().onclose?.();
    vi.advanceTimersByTime(600);
    latest().onopen?.();

    expect(latest().sent).toEqual([{ kind: "resume", sinceLogPosition: 41 }]);
    realtime.getState().disconnect();
  });

  /** A resume returns persisted entries, so they are logged rather than previewed. */
  it("applies what it missed, in order", () => {
    const realtime = store();
    latest().onopen?.();

    latest().deliver({
      kind: "resumed",
      mustReload: false,
      entries: [8, 9].map((logPosition) => ({
        ref: `ref-${logPosition.toString()}`,
        command: { op: "setReplicas", nodeId: "api", replicas: logPosition },
        label: `scaled to ${logPosition.toString()}`,
        logPosition,
        createdAt: "2026-08-12T00:00:00.000Z",
      })),
    });

    expect(confirmed).toEqual([8, 9]);
    expect(previewed).toEqual([]);
    expect(realtime.getState().seenLogPosition).toBe(9);
    realtime.getState().disconnect();
  });

  /**
   * The fallback a bounded buffer forces, and the one the scoping insisted has
   * to be exercised rather than left as the case nobody hit locally.
   */
  it("asks the caller to reload when the gap is unservable", () => {
    const realtime = store();
    latest().onopen?.();

    latest().deliver({ kind: "resumed", mustReload: true, entries: [] });

    expect(reloads.count).toBe(1);
    expect(confirmed).toEqual([]);
    realtime.getState().disconnect();
  });
});

describe("locks", () => {
  it("tracks who holds what", () => {
    const realtime = store();
    latest().onopen?.();

    latest().deliver({ kind: "locks", held: [{ entityId: "node-a", connectionId: "other" }] });

    expect(realtime.getState().locks.get("node-a")).toBe("other");
    realtime.getState().disconnect();
  });

  /**
   * Refreshing is the SERVER's job, and this pins that it is not done here.
   *
   * It used to be: a 7s timer against a 15s lease, which Chrome throttles to
   * about once a minute the moment its tab is backgrounded — so switching tabs
   * silently dropped every lock you held while you were still connected, and
   * the next person to touch the node was granted it. The session refreshes
   * from its own heartbeat now, where no browser can stop the clock.
   */
  it("never refreshes from the browser, whatever it holds", () => {
    const realtime = store();
    latest().onopen?.();
    realtime.getState().requestLock("node-a");
    latest().deliver({ kind: "lockResult", entityId: "node-a", granted: true });

    vi.advanceTimersByTime(120_000);

    expect(latest().sent.some((each) => each.kind === "lock" && each.intent === "refresh")).toBe(
      false,
    );
    realtime.getState().disconnect();
  });

  it("tells the room when it gives one up", () => {
    const realtime = store();
    latest().onopen?.();
    realtime.getState().requestLock("node-a");
    latest().deliver({ kind: "lockResult", entityId: "node-a", granted: true });

    realtime.getState().releaseLock("node-a");

    expect(latest().sent).toContainEqual({
      kind: "lock",
      entityId: "node-a",
      intent: "release",
    });
    realtime.getState().disconnect();
  });
});

/**
 * Access taken away while the socket was open (`docs/MILESTONE-17.md`, step 10).
 *
 * The server closes behind this frame, and the frame is what stops the client
 * spending its whole retry ladder finding out — a bare close is
 * indistinguishable from a network drop, so without it the board would say
 * "reconnecting" for several seconds over something that will never succeed.
 */
describe("a room that no longer wants this connection", () => {
  const revokedStore = (onRevoked: () => void) => {
    const realtime = createRealtimeStore("ws://test/rooms/d1", {
      onCommand: () => {},
      onPersisted: () => {},
      onMustReload: () => {},
      onRevoked,
      createSocket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket as unknown as WebSocket;
      },
    });
    realtime.getState().connect();
    latest().onopen?.();
    return realtime;
  };

  it("tells the caller, so it can say so and refetch", () => {
    const told = { count: 0 };
    const realtime = revokedStore(() => (told.count += 1));

    latest().deliver({ kind: "revoked" });

    expect(told.count).toBe(1);
    realtime.getState().disconnect();
  });

  it("stops for good rather than retrying what will be refused", () => {
    const realtime = revokedStore(() => {});
    const before = sockets.length;

    latest().deliver({ kind: "revoked" });
    vi.advanceTimersByTime(60_000);

    expect(realtime.getState().status).toBe("refused");
    expect(sockets).toHaveLength(before);
  });

  it("forgets the room, so no ghost cursor or lock badge is left behind", () => {
    const realtime = revokedStore(() => {});
    latest().deliver({
      kind: "presence",
      you: "me",
      participants: [participant("me"), participant("them")],
    });
    latest().deliver({ kind: "locks", held: [{ entityId: "node-a", connectionId: "them" }] });

    latest().deliver({ kind: "revoked" });

    expect(realtime.getState().participants).toEqual([]);
    expect(realtime.getState().locks.size).toBe(0);
    realtime.getState().disconnect();
  });
});

/**
 * The window an optimistic edit lives in, which `RealtimeProvider` reads to
 * decide whether an edit may go out yet (`docs/MILESTONE-17.md`, step 5).
 *
 * The store's job is only to say truthfully what is outstanding. What that
 * gates is the provider's, and is covered where the two stores meet.
 */
describe("a claim waiting for an answer", () => {
  it("is outstanding from the moment it is asked for", () => {
    const realtime = store();
    latest().onopen?.();

    realtime.getState().requestLock("node-a");

    expect([...realtime.getState().unansweredClaims]).toEqual(["node-a"]);
    realtime.getState().disconnect();
  });

  it("is settled by a grant", () => {
    const realtime = store();
    latest().onopen?.();
    realtime.getState().requestLock("node-a");

    latest().deliver({ kind: "lockResult", entityId: "node-a", granted: true });

    expect(realtime.getState().unansweredClaims.size).toBe(0);
    realtime.getState().disconnect();
  });

  it("is settled by a refusal too", () => {
    const realtime = store();
    latest().onopen?.();
    realtime.getState().requestLock("node-a");

    latest().deliver({ kind: "lockResult", entityId: "node-a", granted: false });

    expect(realtime.getState().unansweredClaims.size).toBe(0);
    realtime.getState().disconnect();
  });

  /**
   * Still outstanding WHILE the answer is announced, and settled only after.
   *
   * The order is the mechanism, and the other way round shipped the bug the
   * gate exists to prevent. `onLockResult` is where a denial rolls the edit
   * back, and rolling back changes the document — which is what makes the
   * provider offer everything pending. Settling first meant that offer saw a
   * claim already answered and an entry not yet withdrawn, so the refused edit
   * reached the room one step before it was taken back. Found in two tabs, not
   * here: neither store can see it alone.
   */
  it("is still outstanding while the answer is being announced", () => {
    const seen: number[] = [];
    const realtime = createRealtimeStore("ws://test/rooms/d1", {
      onCommand: () => {},
      onPersisted: () => {},
      onMustReload: () => {},
      onLockResult: () => seen.push(realtime.getState().unansweredClaims.size),
      createSocket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket as unknown as WebSocket;
      },
    });
    realtime.getState().connect();
    latest().onopen?.();
    realtime.getState().requestLock("node-a");

    latest().deliver({ kind: "lockResult", entityId: "node-a", granted: false });

    expect(seen).toEqual([1]);
    expect(realtime.getState().unansweredClaims.size).toBe(0);
    realtime.getState().disconnect();
  });

  /**
   * Deselecting before the answer arrives. Nothing is waiting on it any more,
   * and an entry left behind would hold that node's edits off the socket for
   * the rest of the session.
   */
  it("is settled by giving the entity back before the answer lands", () => {
    const realtime = store();
    latest().onopen?.();
    realtime.getState().requestLock("node-a");

    realtime.getState().releaseLock("node-a");

    expect(realtime.getState().unansweredClaims.size).toBe(0);
    realtime.getState().disconnect();
  });

  /**
   * A claim that never went out is not outstanding — invariant 6, at the seam
   * where it is easiest to break: a board with no room must edit exactly as it
   * did before this phase, and a gate keyed on an answer that can never come
   * would stop relaying anything the moment the socket went.
   */
  it("is not recorded when there is no socket to carry it", () => {
    const realtime = store(null);

    realtime.getState().requestLock("node-a");

    expect(realtime.getState().unansweredClaims.size).toBe(0);
    realtime.getState().disconnect();
  });

  it("is forgotten when the socket drops, since no answer is coming", () => {
    const realtime = store();
    latest().onopen?.();
    realtime.getState().requestLock("node-a");

    latest().onclose?.();

    expect(realtime.getState().unansweredClaims.size).toBe(0);
    realtime.getState().disconnect();
  });
});

describe("reading the room", () => {
  it("leaves you out of the roster, including your other tab", () => {
    const mine = { ...participant("c1"), userId: "me" };
    const otherTab = { ...participant("c2"), userId: "me" };
    const someone = { ...participant("c3"), userId: "them" };

    expect(otherUsersInRoom([mine, otherTab, someone], "me")).toEqual([someone]);
  });
});

describe("roomUrl", () => {
  const onPage = (host: string, run: () => void) => {
    const original = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { location: { protocol: "http:", host, hostname: host.split(":")[0] } },
    });
    try {
      run();
    } finally {
      Object.defineProperty(globalThis, "window", { configurable: true, value: original });
    }
  };

  it("is this app, same origin, when no dev port is set", () => {
    onPage("example.com", () => {
      expect(roomUrl("d1", undefined)).toBe("ws://example.com/api/rooms/d1");
    });
  });

  /**
   * The hostname comes from the PAGE, never from config.
   *
   * `localhost` and `127.0.0.1` are cross-site to a `SameSite=Lax` session
   * cookie, so a page on one host connecting to a socket pinned to the other
   * sends no cookie and is refused — which silently broke the two-session
   * setup `allowedDevOrigins` exists to enable.
   */
  it("keeps the page's own hostname when a dev port is set", () => {
    onPage("127.0.0.1:3000", () => {
      expect(roomUrl("d1", "3100")).toBe("ws://127.0.0.1:3100/rooms/d1");
    });
    onPage("localhost:3000", () => {
      expect(roomUrl("d1", "3100")).toBe("ws://localhost:3100/rooms/d1");
    });
  });

  /** No window means the server, where there is nothing to connect. */
  it("is null on the server", () => {
    expect(roomUrl("d1", undefined)).toBeNull();
    expect(roomUrl("d1", "3100")).toBeNull();
  });
});
