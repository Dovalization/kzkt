import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/workspace/storage/workspace-key");
const openMenuFresh = vi.fn();
vi.mock("@/components/auth/open-menu-fresh", () => ({
  openMenuFresh: () => openMenuFresh(),
}));

const KEY = Buffer.from(new Uint8Array(32).fill(9)).toString("base64url");
const SESSION = { user: { name: "Ada" }, expires: "2027-01-01T00:00:00.000Z" };

const answerFetch = vi.fn<typeof fetch>((address) =>
  Promise.resolve(
    Response.json(address === "/api/workspace-key" ? { workspaceId: "1001", key: KEY } : SESSION),
  ),
);

const signOutInAnotherTab = async () => {
  const channel = new BroadcastChannel("kzkt-sign-out");
  channel.postMessage("another page");
  channel.close();
  await new Promise((resolve) => setTimeout(resolve, 20));
};

/** What every page of the app mounts, and what a page adds when it shows the account. */
const openTab = async ({ isForAccount }: { isForAccount: boolean }) => {
  // A page leaves once, so each test has its own copy of the modules.
  vi.resetModules();
  const { SessionWatch } = await import("@/components/auth/session-watch");
  const { SignOutListener } = await import("@/components/auth/sign-out-listener");
  render(
    <>
      {isForAccount && <SessionWatch workspaceId="1001" />}
      <SignOutListener />
    </>,
  );
  return await import("@/workspace/storage/workspace-key");
};

beforeEach(() => {
  openMenuFresh.mockClear();
  vi.stubGlobal("fetch", answerFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a tab, when another tab signs out", () => {
  it("leaves where it shows the account, also with no key, as Connections has none", async () => {
    await openTab({ isForAccount: true });

    await signOutInAnotherTab();

    expect(openMenuFresh).toHaveBeenCalled();
  });

  it("leaves where it holds a key and does not show the account, as an error page", async () => {
    const { holdsWorkspaceKey, readWorkspaceKey } = await openTab({ isForAccount: false });
    await readWorkspaceKey("1001");

    await signOutInAnotherTab();

    expect(openMenuFresh).toHaveBeenCalled();
    expect(holdsWorkspaceKey()).toBe(false);
  });

  // A sign-out whose answer was lost tells no tab, though the session can be gone.
  it("that heard nothing leaves when it is next shown, where its session is gone", async () => {
    const { holdsWorkspaceKey, readWorkspaceKey } = await openTab({ isForAccount: true });
    await readWorkspaceKey("1001");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(openMenuFresh).not.toHaveBeenCalled();
    answerFetch.mockImplementationOnce(() => Promise.resolve(Response.json(null)));

    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(openMenuFresh).toHaveBeenCalled();
    expect(holdsWorkspaceKey()).toBe(false);
  });

  it("stays where it is for a visitor, whose designs are not the account's", async () => {
    await openTab({ isForAccount: false });

    await signOutInAnotherTab();

    expect(openMenuFresh).not.toHaveBeenCalled();
  });
});
