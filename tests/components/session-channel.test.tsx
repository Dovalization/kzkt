import { describe, expect, it } from "vitest";

import { announceSignOut, onSignedOutElsewhere } from "@/components/auth/session-channel";

/**
 * The cooperative half of signing out (`docs/MILESTONE-17.md`, step 10).
 *
 * It can only be cooperative: a JWT session leaves nothing server-side to revoke, so
 * unlike a removed role this is not something a heartbeat could ever see.
 */

const CHANNEL = "kzkt-session";

/** `Promise.withResolvers` is ES2024; this project's lib is ES2022. */
const deferred = (): { promise: Promise<void>; settle: () => void } => {
  const gate: { settle: () => void } = { settle: () => undefined };
  const promise = new Promise<void>((resolve) => {
    gate.settle = resolve;
  });
  return { promise, settle: () => gate.settle() };
};

/** Resolves on delivery, so nothing here waits a guessed number of ticks. */
const nextSignOut = (): { heard: Promise<void>; stop: () => void } => {
  const received = deferred();
  const stop = onSignedOutElsewhere(received.settle);
  return { heard: received.promise, stop };
};

/**
 * A message that is NOT a sign-out, delivered after one that may be, so absence can be
 * asserted without a timer: the channel delivers in post order, so once this arrives
 * anything posted before it has arrived too.
 */
const postSentinel = (): { arrived: Promise<void>; stop: () => void } => {
  const received = deferred();
  const channel = new BroadcastChannel(CHANNEL);
  channel.addEventListener("message", (event: MessageEvent<unknown>) => {
    if (event.data === "sentinel") received.settle();
  });
  const poster = new BroadcastChannel(CHANNEL);
  poster.postMessage("sentinel");
  poster.close();
  return {
    arrived: received.promise,
    stop: () => channel.close(),
  };
};

describe("telling this browser's other tabs", () => {
  it("reaches a listener in another context", async () => {
    const listener = nextSignOut();

    announceSignOut();

    await listener.heard;
    listener.stop();
  });

  it("reaches every listener, since a browser may have several tabs open", async () => {
    const one = nextSignOut();
    const two = nextSignOut();

    announceSignOut();

    await Promise.all([one.heard, two.heard]);
    one.stop();
    two.stop();
  });

  it("says nothing to a listener that has stopped", async () => {
    const heard = { count: 0 };
    const stop = onSignedOutElsewhere(() => (heard.count += 1));
    stop();

    announceSignOut();
    const sentinel = postSentinel();
    await sentinel.arrived;

    expect(heard.count).toBe(0);
    sentinel.stop();
  });

  /**
   * The channel carries one name for the whole app, so a listener has to be sure what it
   * is reacting to before disconnecting a room.
   */
  it("ignores a message that is not a sign-out", async () => {
    const heard = { count: 0 };
    const stop = onSignedOutElsewhere(() => (heard.count += 1));

    const other = new BroadcastChannel(CHANNEL);
    other.postMessage("something-else");
    other.close();
    const sentinel = postSentinel();
    await sentinel.arrived;

    expect(heard.count).toBe(0);
    sentinel.stop();
    stop();
  });
});
