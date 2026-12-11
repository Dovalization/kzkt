import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/workspace/storage/workspace-key");

const KEY = Buffer.from(new Uint8Array(32).fill(9)).toString("base64url");

const fetchKey = vi.fn<typeof fetch>(() =>
  Promise.resolve(Response.json({ workspaceId: "1001", key: KEY })),
);

/** One tab: its own copy of the modules, so its keys are its own, as in a browser. */
const openTab = async () => {
  vi.resetModules();
  const keys = await import("@/workspace/storage/workspace-key");
  const signOut = await import("@/workspace/storage/sign-out");
  return { ...keys, ...signOut };
};

/** A message on a BroadcastChannel arrives in a later task. */
const waitForMessages = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  fetchKey.mockClear();
  vi.stubGlobal("fetch", fetchKey);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a sign-out in another tab", () => {
  it("makes a tab that held a key forget it and leave", async () => {
    const board = await openTab();
    const signingOut = await openTab();
    const leave = vi.fn();
    const unsubscribe = board.subscribeToSignOut(leave);
    await board.readWorkspaceKey("1001");

    signingOut.announceSignOut();
    await waitForMessages();
    unsubscribe();

    expect(leave).toHaveBeenCalledTimes(1);
    await board.readWorkspaceKey("1001");
    expect(fetchKey).toHaveBeenCalledTimes(2);
  });

  it("leaves a tab that held no key where it is", async () => {
    const list = await openTab();
    const signingOut = await openTab();
    const leave = vi.fn();
    const unsubscribe = list.subscribeToSignOut(leave);

    signingOut.announceSignOut();
    await waitForMessages();
    unsubscribe();

    expect(leave).not.toHaveBeenCalled();
  });

  it("makes the tab that signs out forget its own key too", async () => {
    const tab = await openTab();
    await tab.readWorkspaceKey("1001");
    tab.announceSignOut();
    await tab.readWorkspaceKey("1001");

    expect(fetchKey).toHaveBeenCalledTimes(2);
  });
});
