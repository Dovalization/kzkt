import { describe, expect, it } from "vitest";

import { announceSignOut, onSignedOutElsewhere } from "@/components/auth/session-channel";

/**
 * The cooperative half of signing out (`docs/MILESTONE-17.md`, step 10).
 *
 * A room socket is authorised once, at the upgrade, and then lives up to thirty
 * minutes. The tab you sign out IN disconnects by unmounting; every other tab in
 * the browser has no idea, and sits in the roster relaying edits with a cookie
 * that is already gone. Two of them did that during step 8's viewer run.
 *
 * It can only be cooperative: a JWT session leaves nothing server-side to
 * revoke, so unlike a removed role this is not something a heartbeat could ever
 * see. What is pinned here is that the message crosses, and that a listener
 * which has stopped stays stopped.
 */

/** Delivery is a task, not synchronous — one turn is enough for a same-process channel. */
const delivered = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("telling this browser's other tabs", () => {
  it("reaches a listener in another context", async () => {
    const heard = { count: 0 };
    const stop = onSignedOutElsewhere(() => (heard.count += 1));

    announceSignOut();
    await delivered();

    expect(heard.count).toBe(1);
    stop();
  });

  it("reaches every listener, since a browser may have several tabs open", async () => {
    const heard: string[] = [];
    const stopOne = onSignedOutElsewhere(() => heard.push("one"));
    const stopTwo = onSignedOutElsewhere(() => heard.push("two"));

    announceSignOut();
    await delivered();

    expect([...heard].sort()).toEqual(["one", "two"]);
    stopOne();
    stopTwo();
  });

  it("says nothing to a listener that has stopped", async () => {
    const heard = { count: 0 };
    const stop = onSignedOutElsewhere(() => (heard.count += 1));
    stop();

    announceSignOut();
    await delivered();

    expect(heard.count).toBe(0);
  });

  /**
   * Nothing else on the channel counts. It is one name for the whole app, so a
   * listener has to be sure what it is reacting to before disconnecting a room.
   */
  it("ignores a message that is not a sign-out", async () => {
    const heard = { count: 0 };
    const stop = onSignedOutElsewhere(() => (heard.count += 1));

    const other = new BroadcastChannel("kzkt-session");
    other.postMessage("something-else");
    await delivered();

    expect(heard.count).toBe(0);
    other.close();
    stop();
  });
});
