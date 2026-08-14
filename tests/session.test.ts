import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseServerMessage } from "@/realtime/message";

import type { ClientMessage, Participant, PersistedEntry, ServerMessage } from "@/realtime/message";
import type { RoomSocket } from "@/realtime/storage/session";

/**
 * One connection to a room: presence, redaction, the viewer gate, locks, the
 * heartbeat and the close.
 *
 * ── Why this file exists ─────────────────────────────────────
 *
 * It did not, through the whole of Phase 17, and that is why the ghost session
 * shipped. `openSession` heartbeated on behalf of a socket whose close event
 * never arrived, and because the presence TTL is pushed out BY the heartbeat the
 * safety net could never fire — two closed tabs sat in the roster indefinitely.
 * Nothing could have caught it: the module had no test at all, and its own
 * docblock had been arguing since it was written that a fake socket is enough.
 *
 * `room` is stubbed rather than run against Redis. That is the seam: the room
 * module is storage primitives, covered against a real server in
 * `tests/db/room.db.test.ts`, and this is the POLICY over them — who is told
 * what, which frames are refused, what a close lets go of. Answering those
 * against Redis would test the same primitives twice and none of the policy
 * once.
 */

vi.mock("@/realtime/storage/room", () => ({
  join: vi.fn(),
  leave: vi.fn(),
  heartbeat: vi.fn(),
  roster: vi.fn(),
  publish: vi.fn(),
  bufferPersisted: vi.fn(),
  replaySince: vi.fn(),
  acquireLock: vi.fn(),
  refreshLock: vi.fn(),
  releaseLock: vi.fn(),
  heldLocks: vi.fn(),
  subscribe: vi.fn(),
}));

const room = vi.mocked(await import("@/realtime/storage/room"));
const { openSession } = await import("@/realtime/storage/session");

const DESIGN = "design-1";
/** `HEARTBEAT_MS`, which the module keeps to itself. */
const BEAT = 10_000;

const editor: Participant = {
  connectionId: "conn-editor",
  userId: "user-1",
  name: "Ada",
  image: "ada.png",
  role: "editor",
};

const viewer: Participant = {
  connectionId: "conn-viewer",
  userId: "user-2",
  name: "Bob",
  image: "bob.png",
  role: "viewer",
};

/**
 * A socket that records what it was sent, and can be killed without saying so —
 * which is the whole ghost case.
 *
 * Every frame goes back through `parseServerMessage` on the way in, so a session
 * that sends something the schema rejects fails the test that sent it rather
 * than passing quietly. The socket is the boundary; this fake holds it to the
 * same contract the browser does.
 */
const fakeSocket = () => {
  const sent: ServerMessage[] = [];
  /** The house rule for genuine mutation: isolated behind a const-owned object. */
  const state = { open: true };

  const socket: RoomSocket = {
    send: (data) => {
      const message = parseServerMessage(data);
      if (message === null) throw new Error(`sent a frame the schema rejects: ${data}`);
      sent.push(message);
    },
    isOpen: () => state.open,
  };

  return {
    socket,
    sent,
    /** Gone, with no close event — a lid closing rather than a tab closing. */
    vanish: () => {
      state.open = false;
    },
    of: <TKind extends ServerMessage["kind"]>(kind: TKind) =>
      sent.filter((message): message is Extract<ServerMessage, { kind: TKind }> => {
        return message.kind === kind;
      }),
  };
};

/**
 * Opened AND joined, which is what `await openSession(...)` used to mean.
 *
 * It returns synchronously now, so an adapter can attach its message listener
 * before the join finishes — the fix for a `resume` sent on `onopen` being
 * dropped. Most cases here want the join done before they assert, and say so by
 * awaiting `ready`; the one that does not is the race itself, at the bottom.
 */
const joined = async (self: Participant, socket: RoomSocket) => {
  const session = openSession(DESIGN, self, socket);
  await session.ready;
  return session;
};

/**
 * A frame as a client would send it, TYPED on the way in.
 *
 * Not ceremony: a viewer-gate test here was passing vacuously because its
 * `workload` payload did not match `WorkloadSpec`, so `parseClientMessage`
 * dropped it and the gate under test never ran. `JSON.stringify` accepts
 * anything, which makes every `receive` a place that failure can hide. Routing
 * them through a typed parameter moves the check to compile time and closes the
 * whole class rather than the one instance.
 */
const clientFrame = (message: ClientMessage): string => JSON.stringify(message);

/** The same, for what the channel delivers. */
const channelFrame = (message: ServerMessage): string => JSON.stringify(message);

/** The subscription callback the room was handed, so a test can push a frame down it. */
const channel: { deliver: (raw: string) => void } = { deliver: () => undefined };
const stopSubscription = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();

  room.join.mockResolvedValue(undefined);
  room.leave.mockResolvedValue(undefined);
  room.heartbeat.mockResolvedValue(undefined);
  room.publish.mockResolvedValue(undefined);
  room.bufferPersisted.mockResolvedValue(undefined);
  room.refreshLock.mockResolvedValue(true);
  room.releaseLock.mockResolvedValue(undefined);
  room.roster.mockResolvedValue([editor]);
  room.heldLocks.mockResolvedValue([]);
  room.replaySince.mockResolvedValue([]);
  room.acquireLock.mockResolvedValue({ granted: true, heldBy: "conn-editor" });
  room.subscribe.mockImplementation((_designId, onMessage) => {
    channel.deliver = onMessage;
    return stopSubscription;
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("openSession — joining", () => {
  it("joins the room and hands the joiner presence and locks, in that order", async () => {
    // Both before anything happens, because a client that has to wait for the
    // first edit to learn who is here shows an empty roster until somebody moves.
    const wire = fakeSocket();
    await joined(editor, wire.socket);

    expect(room.join).toHaveBeenCalledWith(DESIGN, editor);
    expect(wire.sent.map((message) => message.kind)).toEqual(["presence", "locks"]);
  });

  it("tells everybody else somebody arrived", async () => {
    const wire = fakeSocket();
    await joined(editor, wire.socket);

    expect(room.publish).toHaveBeenCalledWith(DESIGN, {
      kind: "presence",
      // A placeholder on the channel: one payload reaches everybody, and whose
      // connection it is differs for each of them. `forward` overwrites it.
      you: "",
      participants: [editor],
    });
  });

  it("withholds names from a viewer's own roster", async () => {
    const wire = fakeSocket();
    await joined(viewer, wire.socket);

    expect(wire.of("presence")[0]?.participants).toEqual([
      { connectionId: editor.connectionId, userId: editor.userId, role: editor.role },
    ]);
  });

  it("gives an editor the whole record", async () => {
    const wire = fakeSocket();
    await joined(editor, wire.socket);

    expect(wire.of("presence")[0]?.participants).toEqual([editor]);
  });
});

describe("openSession — the heartbeat", () => {
  it("says this connection is still here", async () => {
    const wire = fakeSocket();
    await joined(editor, wire.socket);
    await vi.advanceTimersByTimeAsync(BEAT);

    expect(room.heartbeat).toHaveBeenCalledWith(DESIGN, editor);
  });

  it("refreshes the locks this connection holds, on the same beat", async () => {
    // The client used to do this on its own timer, which Chrome throttles the
    // moment a tab is backgrounded — so switching tabs silently dropped every
    // lock you held. The server has no such problem and already knows what this
    // connection has.
    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    await session.receive(clientFrame({ kind: "lock", entityId: "node-1", intent: "acquire" }));
    room.refreshLock.mockClear();

    await vi.advanceTimersByTimeAsync(BEAT);

    expect(room.refreshLock).toHaveBeenCalledWith(DESIGN, "node-1", editor.connectionId);
  });

  it("closes a session whose socket is gone rather than speaking for it", async () => {
    /*
     * The ghost, and the reason this file exists.
     *
     * A heartbeat is the one thing that runs on its own — every other path is
     * driven by a frame from a client that is, by definition, still there. So a
     * session whose close event never arrived asserted liveness forever, and
     * since the presence TTL is pushed out BY the heartbeat, the safety net
     * meant to collect it could never fire.
     */
    const wire = fakeSocket();
    await joined(editor, wire.socket);
    wire.vanish();

    await vi.advanceTimersByTimeAsync(BEAT);

    expect(room.heartbeat).not.toHaveBeenCalled();
    expect(room.leave).toHaveBeenCalledWith(DESIGN, editor.connectionId);
  });

  it("stops beating once it has collected itself", async () => {
    const wire = fakeSocket();
    await joined(editor, wire.socket);
    wire.vanish();

    await vi.advanceTimersByTimeAsync(BEAT * 4);

    expect(room.leave).toHaveBeenCalledTimes(1);
  });
});

/**
 * Authorisation at the upgrade is a decision about a moment, and this socket
 * lasts up to thirty minutes (`docs/MILESTONE-17.md`, step 10).
 *
 * So an owner who removed a collaborator, or took a public link back to
 * private, was telling them nothing — they kept presence, cursors, locks and
 * command relay until the socket happened to drop, and their relayed commands
 * reached every other board on the way. The heartbeat asks Postgres again.
 *
 * It cannot see a sign-out: sessions are JWTs, so there is no server-side
 * record to revoke. That half is cooperative, in the client.
 */
describe("openSession — access taken away mid-session", () => {
  /** Six beats between checks, so a minute rather than every ten seconds. */
  const REVALIDATE_AFTER = BEAT * 6;

  /** What Postgres will say when the heartbeat next asks who this is. */
  const withRole = async (answer: Participant | null, socket: RoomSocket) => {
    const revalidate = vi.fn<() => Promise<Participant | null>>(() => Promise.resolve(answer));
    const session = openSession(DESIGN, editor, socket, revalidate);
    await session.ready;
    return { session, revalidate };
  };

  it("does not ask on every beat, which would be a query per connection per ten seconds", async () => {
    const wire = fakeSocket();
    const { revalidate } = await withRole(editor, wire.socket);

    await vi.advanceTimersByTimeAsync(BEAT * 5);
    expect(revalidate).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(BEAT);
    expect(revalidate).toHaveBeenCalledOnce();
  });

  it("leaves a connection whose role is unchanged alone", async () => {
    const wire = fakeSocket();
    await withRole(editor, wire.socket);

    await vi.advanceTimersByTimeAsync(REVALIDATE_AFTER);

    expect(wire.of("revoked")).toEqual([]);
    expect(room.leave).not.toHaveBeenCalled();
  });

  it("closes a connection whose role was removed, and says so first", async () => {
    const wire = fakeSocket();
    await withRole(null, wire.socket);

    await vi.advanceTimersByTimeAsync(REVALIDATE_AFTER);

    expect(wire.of("revoked")).toEqual([{ kind: "revoked" }]);
    expect(room.leave).toHaveBeenCalledWith(DESIGN, editor.connectionId);
  });

  /** A downgrade closes too — reconnecting is how the new role is picked up. */
  it("closes a connection downgraded to viewer", async () => {
    const wire = fakeSocket();
    await withRole({ ...editor, role: "viewer" }, wire.socket);

    await vi.advanceTimersByTimeAsync(REVALIDATE_AFTER);

    expect(wire.of("revoked")).toHaveLength(1);
    expect(room.leave).toHaveBeenCalledWith(DESIGN, editor.connectionId);
  });

  it("gives up the locks it was holding, like any other close", async () => {
    const wire = fakeSocket();
    const { session } = await withRole(null, wire.socket);
    await session.receive(clientFrame({ kind: "lock", entityId: "node-1", intent: "acquire" }));

    await vi.advanceTimersByTimeAsync(REVALIDATE_AFTER);

    expect(room.releaseLock).toHaveBeenCalledWith(DESIGN, "node-1", editor.connectionId);
  });

  /**
   * A failed read is not a revocation. Postgres briefly unreachable would
   * otherwise disconnect every editor in every room at once — an outage
   * amplified into a stampede, to enforce a change that probably did not happen.
   */
  it("keeps the connection when the check itself fails", async () => {
    const wire = fakeSocket();
    const revalidate = vi.fn<() => Promise<Participant | null>>(() =>
      Promise.reject(new Error("postgres is having a moment")),
    );
    const session = openSession(DESIGN, editor, wire.socket, revalidate);
    await session.ready;

    await vi.advanceTimersByTimeAsync(REVALIDATE_AFTER);

    expect(wire.of("revoked")).toEqual([]);
    expect(room.leave).not.toHaveBeenCalled();
  });

  /** An adapter that cannot ask is no worse off than before this existed. */
  it("beats on as before when no check was supplied", async () => {
    const wire = fakeSocket();
    await joined(editor, wire.socket);

    await vi.advanceTimersByTimeAsync(REVALIDATE_AFTER);

    expect(wire.of("revoked")).toEqual([]);
    expect(room.heartbeat).toHaveBeenCalled();
  });
});

describe("openSession — forwarding from the channel", () => {
  it("redacts presence on the way out, per reader", async () => {
    // One channel delivers one payload to everybody, so the rule "names only for
    // editors" cannot be expressed by what is published — each socket strips
    // what its own reader is not entitled to.
    const wire = fakeSocket();
    await joined(viewer, wire.socket);
    wire.sent.length = 0;

    channel.deliver(channelFrame({ kind: "presence", you: "", participants: [editor] }));

    expect(wire.of("presence")[0]).toEqual({
      kind: "presence",
      you: viewer.connectionId,
      participants: [
        { connectionId: editor.connectionId, userId: editor.userId, role: editor.role },
      ],
    });
  });

  it("drops a client's own cursor rather than echoing it back", async () => {
    const wire = fakeSocket();
    await joined(editor, wire.socket);
    wire.sent.length = 0;

    channel.deliver(
      channelFrame({ kind: "cursor", connectionId: editor.connectionId, at: { x: 1, y: 2 } }),
    );

    expect(wire.of("cursor")).toEqual([]);
  });

  it("forwards somebody else's cursor", async () => {
    const wire = fakeSocket();
    await joined(editor, wire.socket);

    channel.deliver(
      channelFrame({ kind: "cursor", connectionId: "conn-other", at: { x: 1, y: 2 } }),
    );

    expect(wire.of("cursor")).toHaveLength(1);
  });

  it("drops a frame the schema rejects", async () => {
    // A socket is a boundary in both directions: a payload that reached this
    // instance through a channel a half-rolled-out deploy may also be publishing
    // to is no more trusted than the browser.
    const wire = fakeSocket();
    await joined(editor, wire.socket);
    wire.sent.length = 0;

    channel.deliver('{"kind":"nonsense"}');

    expect(wire.sent).toEqual([]);
  });
});

describe("openSession — resume", () => {
  it("answers a reconnect inside the buffer with the gap", async () => {
    const missed: PersistedEntry[] = [
      {
        logPosition: 7,
        ref: "ref-1",
        label: "moved node",
        command: { op: "removeNode", nodeId: "node-1" },
        createdAt: "2026-08-13T00:00:00.000Z",
      },
    ];
    room.replaySince.mockResolvedValue(missed);

    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    await session.receive(clientFrame({ kind: "resume", sinceLogPosition: 6 }));

    expect(wire.of("resumed")[0]).toEqual({ kind: "resumed", mustReload: false, entries: missed });
  });

  it("tells a reconnect outside the buffer to reload", async () => {
    // `null` is "I cannot tell you what you missed", which is a different answer
    // from "you missed nothing" — and the only safe one is a full reload.
    room.replaySince.mockResolvedValue(null);

    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    await session.receive(clientFrame({ kind: "resume", sinceLogPosition: 1 }));

    expect(wire.of("resumed")[0]).toEqual({ kind: "resumed", mustReload: true, entries: [] });
  });
});

describe("openSession — the viewer gate", () => {
  const command = clientFrame({
    kind: "command",
    ref: "ref-1",
    label: "moved node",
    command: { op: "removeNode", nodeId: "node-1" },
  });

  it("relays an editor's command", async () => {
    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    room.publish.mockClear();

    await session.receive(command);

    expect(room.publish).toHaveBeenCalledWith(DESIGN, {
      kind: "command",
      connectionId: editor.connectionId,
      ref: "ref-1",
      label: "moved node",
      command: { op: "removeNode", nodeId: "node-1" },
    });
  });

  it("relays a viewer's command to nobody", async () => {
    // Defence in depth behind the Server Action that already refuses the write.
    const wire = fakeSocket();
    const session = await joined(viewer, wire.socket);
    room.publish.mockClear();

    await session.receive(command);

    expect(room.publish).not.toHaveBeenCalled();
  });

  it("relays a viewer's workload to nobody either", async () => {
    const wire = fakeSocket();
    const session = await joined(viewer, wire.socket);
    room.publish.mockClear();

    await session.receive(clientFrame({ kind: "workload", workload: { rps: 1000, segments: [] } }));

    expect(room.publish).not.toHaveBeenCalled();
  });

  /**
   * A viewer may still select, and selecting is what claims a node — so the
   * refusal has to be spoken rather than implied by silence. The asker holds
   * its own edits off the socket until every claim it made is settled, so a
   * dropped acquire is a claim that never resolves.
   */
  it("refuses a viewer's claim out loud rather than dropping it", async () => {
    const wire = fakeSocket();
    const session = await joined(viewer, wire.socket);
    wire.sent.length = 0;

    await session.receive(clientFrame({ kind: "lock", entityId: "node-1", intent: "acquire" }));

    expect(wire.of("lockResult")).toEqual([
      { kind: "lockResult", entityId: "node-1", granted: false },
    ]);
    expect(room.acquireLock).not.toHaveBeenCalled();
  });

  it("says nothing about a viewer's release, which claimed nothing to begin with", async () => {
    const wire = fakeSocket();
    const session = await joined(viewer, wire.socket);
    wire.sent.length = 0;

    await session.receive(clientFrame({ kind: "lock", entityId: "node-1", intent: "release" }));

    expect(wire.sent).toEqual([]);
    expect(room.releaseLock).not.toHaveBeenCalled();
  });

  it("still lets a viewer's cursor through, which is above the gate", async () => {
    const wire = fakeSocket();
    const session = await joined(viewer, wire.socket);
    room.publish.mockClear();

    await session.receive(clientFrame({ kind: "cursor", at: { x: 3, y: 4 } }));

    expect(room.publish).toHaveBeenCalledWith(DESIGN, {
      kind: "cursor",
      connectionId: viewer.connectionId,
      at: { x: 3, y: 4 },
    });
  });
});

describe("openSession — locks", () => {
  const acquire = clientFrame({ kind: "lock", entityId: "node-1", intent: "acquire" });

  it("tells the asker it was granted, and everybody the map changed", async () => {
    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    room.publish.mockClear();

    await session.receive(acquire);

    expect(wire.of("lockResult")[0]).toEqual({
      kind: "lockResult",
      entityId: "node-1",
      granted: true,
    });
    expect(room.publish).toHaveBeenCalledWith(DESIGN, { kind: "locks", held: [] });
  });

  it("tells only the asker about a denial", async () => {
    // The map did not change, so nobody else has anything to learn — but the
    // asker has to hear it, which is why the answer is not a `locks` broadcast.
    room.acquireLock.mockResolvedValue({ granted: false, heldBy: "conn-other" });

    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    room.publish.mockClear();

    await session.receive(acquire);

    expect(wire.of("lockResult")[0]?.granted).toBe(false);
    expect(room.publish).not.toHaveBeenCalled();
  });

  it("forgets a lock it was denied, so a close does not release somebody else's", async () => {
    room.acquireLock.mockResolvedValue({ granted: false, heldBy: "conn-other" });

    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    await session.receive(acquire);
    await session.close();

    expect(room.releaseLock).not.toHaveBeenCalled();
  });

  it("releases on request and says so", async () => {
    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    await session.receive(acquire);
    room.publish.mockClear();

    await session.receive(clientFrame({ kind: "lock", entityId: "node-1", intent: "release" }));

    expect(room.releaseLock).toHaveBeenCalledWith(DESIGN, "node-1", editor.connectionId);
    expect(room.publish).toHaveBeenCalledWith(DESIGN, { kind: "locks", held: [] });
  });

  it("stops refreshing a lock it has released", async () => {
    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    await session.receive(acquire);
    await session.receive(clientFrame({ kind: "lock", entityId: "node-1", intent: "release" }));
    room.refreshLock.mockClear();

    await vi.advanceTimersByTimeAsync(BEAT);

    expect(room.refreshLock).not.toHaveBeenCalled();
  });
});

describe("openSession — persisted", () => {
  it("buffers what the writer says Postgres assigned", async () => {
    const entries: PersistedEntry[] = [
      {
        logPosition: 12,
        ref: "ref-1",
        label: "moved node",
        command: { op: "removeNode", nodeId: "node-1" },
        createdAt: "2026-08-13T00:00:00.000Z",
      },
    ];

    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    await session.receive(clientFrame({ kind: "persisted", entries }));

    expect(room.bufferPersisted).toHaveBeenCalledWith(DESIGN, {
      kind: "persisted",
      connectionId: editor.connectionId,
      entries,
    });
  });

  it("buffers nothing for an empty batch", async () => {
    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    await session.receive(clientFrame({ kind: "persisted", entries: [] }));

    expect(room.bufferPersisted).not.toHaveBeenCalled();
  });
});

describe("openSession — closing", () => {
  it("lets go of every lock it holds, rather than waiting for the TTL", async () => {
    // The TTL is the safety net for a close that never fires; when one does,
    // holding somebody else's entity for fifteen more seconds is just rudeness.
    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    await session.receive(clientFrame({ kind: "lock", entityId: "node-1", intent: "acquire" }));
    await session.receive(clientFrame({ kind: "lock", entityId: "node-2", intent: "acquire" }));

    await session.close();

    expect(room.releaseLock).toHaveBeenCalledWith(DESIGN, "node-1", editor.connectionId);
    expect(room.releaseLock).toHaveBeenCalledWith(DESIGN, "node-2", editor.connectionId);
  });

  it("leaves the roster and tells the room", async () => {
    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    room.roster.mockResolvedValue([]);
    room.publish.mockClear();

    await session.close();

    expect(room.leave).toHaveBeenCalledWith(DESIGN, editor.connectionId);
    expect(room.publish).toHaveBeenCalledWith(DESIGN, {
      kind: "presence",
      you: "",
      participants: [],
    });
  });

  it("stops listening to the channel", async () => {
    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);

    await session.close();

    expect(stopSubscription).toHaveBeenCalled();
  });

  it("is idempotent, because a close can arrive twice", async () => {
    // The socket's own close event and the heartbeat's collection can both fire
    // for one session, and leaving twice would announce a departure nobody made.
    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);

    await session.close();
    await session.close();

    expect(room.leave).toHaveBeenCalledTimes(1);
  });

  it("ignores anything that arrives after it", async () => {
    const wire = fakeSocket();
    const session = await joined(editor, wire.socket);
    await session.close();
    room.publish.mockClear();

    await session.receive(clientFrame({ kind: "cursor", at: { x: 1, y: 1 } }));

    expect(room.publish).not.toHaveBeenCalled();
  });

  it("sends nothing down a socket it has already closed", async () => {
    const wire = fakeSocket();
    await joined(editor, wire.socket);
    wire.vanish();
    await vi.advanceTimersByTimeAsync(BEAT);
    wire.sent.length = 0;

    channel.deliver(
      channelFrame({ kind: "cursor", connectionId: "conn-other", at: { x: 1, y: 2 } }),
    );

    expect(wire.sent).toEqual([]);
  });
});

/**
 * The race the synchronous return exists to make unrepresentable.
 *
 * `openSession` was `async`, so an adapter could only attach its message
 * listener after the join — four Redis round trips. A client sends `resume` the
 * instant the handshake completes, and a socket with no listener yet drops the
 * event rather than queueing it, so every reconnect asked what it had missed and
 * was never heard: no gap, no `mustReload`, just a client quietly diverging.
 *
 * Found over a real socket rather than here, which is the point of the gate
 * condition that asked for both resume paths to be exercised. What these two
 * cases pin is the shape that fixed it — a frame is answered whether it arrives
 * before the join finishes or after.
 */
describe("openSession — a frame that arrives mid-join", () => {
  /** `room.join` held open, so the join is genuinely still in flight. */
  const heldJoin = () => {
    const gate: { release: () => void } = { release: () => undefined };
    room.join.mockReturnValue(
      new Promise<void>((resolve) => {
        gate.release = resolve;
      }),
    );
    return gate;
  };

  it("is answered, and after the join's own frames rather than before them", async () => {
    /*
     * One assertion rather than two, because the obvious pair does not
     * discriminate: "a `resumed` came back" passes whether or not `receive`
     * waits, since its first `await` suspends either way and the frame lands by
     * the time the test looks. The ORDER is what only the fix produces.
     *
     * And order is what a client needs: presence and locks describe the room the
     * gap is then applied to, so a `resumed` that overtook them would arrive
     * against a roster the client had not been given yet.
     */
    const gate = heldJoin();
    const wire = fakeSocket();
    const session = openSession(DESIGN, editor, wire.socket);

    const handled = session.receive(clientFrame({ kind: "resume", sinceLogPosition: 3 }));
    gate.release();
    await handled;

    expect(wire.sent.map((message) => message.kind)).toEqual(["presence", "locks", "resumed"]);
  });

  it("tears down a session closed before its join finished", async () => {
    // The other half of returning early: a socket that dies mid-setup would
    // otherwise clear a subscription and an interval that do not exist yet, and
    // the join would create both a moment later with nobody left to collect them.
    const gate = heldJoin();
    const wire = fakeSocket();
    const session = openSession(DESIGN, editor, wire.socket);

    const closing = session.close();
    gate.release();
    await closing;

    expect(stopSubscription).toHaveBeenCalled();
    expect(room.leave).toHaveBeenCalledWith(DESIGN, editor.connectionId);
  });
});
