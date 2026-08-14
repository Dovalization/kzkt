import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRealtimeStore } from "@/realtime/store";

/**
 * Trying again the moment a condition changes, rather than waiting out a
 * backoff (`docs/MILESTONE-17.md`, step 11).
 *
 * **In the jsdom project rather than beside the rest of the store's tests**,
 * which run under `node` — `online` is a `window` event and visibility is a
 * `document` one, and the store's own guard makes both a no-op where neither
 * exists. That guard is right for SSR and it is also why this cannot live in
 * `tests/realtime-store.test.ts`: the listeners would never be registered and
 * every case here would pass for the wrong reason.
 *
 * The slow retry is thirty seconds. That is the right cadence for waiting on an
 * outage and the wrong one for a laptop that just woke or a network that just
 * came back — both are moments when the answer has almost certainly changed,
 * and both are announced.
 */

class FakeSocket {
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  send() {}
  close() {}
}

const sockets: FakeSocket[] = [];

/** The ramp itself, so a failure is advanced by exactly the delay it schedules. */
const RAMP_DELAYS_MS = [500, 1_000, 2_000, 5_000, 10_000];

const latest = () => {
  const socket = sockets.at(-1);
  if (!socket) throw new Error("no socket was opened");
  return socket;
};

/**
 * A store that has failed its way past the fast ramp, which is the only state
 * re-arming is about: inside the ramp it is already retrying within a second.
 */
const stranded = async (refused: boolean) => {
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
  for (const delay of RAMP_DELAYS_MS) {
    latest().onclose?.();
    await vi.advanceTimersByTimeAsync(delay);
  }
  // One more failure, the first past the ramp: this is the one that asks whether
  // the room is refusing. Flushed but not advanced, so no slow retry fires yet.
  latest().onclose?.();
  await vi.advanceTimersByTimeAsync(0);
  return realtime;
};

beforeEach(() => {
  vi.useFakeTimers();
  sockets.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a stranded connection, when something changes", () => {
  it("tries at once when the network comes back", async () => {
    const realtime = await stranded(false);
    expect(realtime.getState().status).toBe("reconnecting");
    const spent = sockets.length;

    window.dispatchEvent(new Event("online"));

    expect(sockets).toHaveLength(spent + 1);
    realtime.getState().disconnect();
  });

  it("tries at once when the tab is looked at again", async () => {
    const realtime = await stranded(false);
    const spent = sockets.length;

    document.dispatchEvent(new Event("visibilitychange"));

    expect(sockets).toHaveLength(spent + 1);
    realtime.getState().disconnect();
  });

  /** A backgrounded tab is not a reason to try; being LOOKED at is. */
  it("does nothing when the tab is merely hidden", async () => {
    const realtime = await stranded(false);
    const spent = sockets.length;

    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));

    expect(sockets).toHaveLength(spent);
    vi.restoreAllMocks();
    realtime.getState().disconnect();
  });

  /**
   * Coming back online grants nobody a role. `"refused"` is now reached only by
   * asking and being told no, so it is genuinely terminal.
   */
  it("stays refused, because nothing about a refusal changed", async () => {
    const realtime = await stranded(true);
    expect(realtime.getState().status).toBe("refused");
    const spent = sockets.length;

    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));

    expect(sockets).toHaveLength(spent);
    expect(realtime.getState().status).toBe("refused");
    realtime.getState().disconnect();
  });

  it("stops listening once disconnected, so a woken tab opens nothing", async () => {
    const realtime = await stranded(false);
    realtime.getState().disconnect();
    const spent = sockets.length;

    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));

    expect(sockets).toHaveLength(spent);
  });

  /** Back to the top of the ramp, not a continuation of the last failure. */
  it("starts the ramp again rather than resuming the slow cadence", async () => {
    const realtime = await stranded(false);
    window.dispatchEvent(new Event("online"));
    const afterRearm = sockets.length;

    latest().onclose?.();
    await vi.advanceTimersByTimeAsync(500);

    expect(sockets).toHaveLength(afterRearm + 1);
    realtime.getState().disconnect();
  });
});
