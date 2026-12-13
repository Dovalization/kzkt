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

    signingOut.announceSignOut("1001");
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

    signingOut.announceSignOut("1001");
    await waitForMessages();
    unsubscribe();

    expect(leave).not.toHaveBeenCalled();
  });

  it("makes the tab that signs out forget its own key too", async () => {
    const tab = await openTab();
    await tab.readWorkspaceKey("1001");
    tab.announceSignOut("1001");
    await tab.readWorkspaceKey("1001");

    expect(fetchKey).toHaveBeenCalledTimes(2);
  });
});

/** The node project has no `localStorage`, so a `Map` stands in for it. */
const storeIn = (entries: Map<string, string>) => ({
  get length() {
    return entries.size;
  },
  key: (index: number) => Array.from(entries.keys())[index] ?? null,
  getItem: (name: string) => entries.get(name) ?? null,
  setItem: (name: string, value: string) => {
    entries.set(name, value);
  },
  removeItem: (name: string) => {
    entries.delete(name);
  },
});

describe("a sign-out and the names of the account's designs", () => {
  // They sit in `localStorage` unencrypted, where a signed-out reader of the profile can list them.
  const stored = new Map<string, string>();

  const openTabWithNames = async () => {
    const tab = await openTab();
    const { writeRecentDesign } = await import("@/workspace/storage/recent");
    const { writeRememberedBranch } = await import("@/workspace/storage/last-branch");
    for (const workspaceId of ["1001", "~shared"]) {
      writeRecentDesign(workspaceId, "github.com/acme/platform", "checkout", 1);
      writeRememberedBranch(
        { workspaceId, repositoryId: "github.com/acme/platform", designPath: "checkout.kzkt.yaml" },
        "spike",
      );
    }
    return tab;
  };

  beforeEach(() => {
    stored.clear();
    vi.stubGlobal("localStorage", storeIn(stored));
  });

  it("clears the account's recent designs and remembered branches, and keeps the shared store's", async () => {
    const tab = await openTabWithNames();

    tab.announceSignOut("1001");

    expect(Array.from(stored.keys()).sort()).toEqual([
      "kzkt.branch.~shared.github.com/acme/platform.checkout.kzkt.yaml",
      "kzkt.recent.~shared",
    ]);
  });

  it("clears no names for an account with no local designs", async () => {
    const tab = await openTabWithNames();

    tab.announceSignOut(null);

    expect(stored.size).toBe(4);
  });
});
