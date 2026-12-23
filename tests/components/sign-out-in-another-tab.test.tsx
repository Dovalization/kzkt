import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openHomeFresh } from "@/components/auth/open-home-fresh";
import { SessionWatch } from "@/components/auth/session-watch";
import { SignOutListener } from "@/components/auth/sign-out-listener";
import { clearWorkspaceKeys, readWorkspaceKey } from "@/workspace/storage/workspace-key";

vi.unmock("@/workspace/storage/workspace-key");
vi.mock("@/components/auth/open-home-fresh", () => ({ openHomeFresh: vi.fn() }));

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
const openTab = ({ isForAccount }: { isForAccount: boolean }) =>
  render(
    <>
      {isForAccount && <SessionWatch workspaceId="1001" />}
      <SignOutListener />
    </>,
  );

beforeEach(() => {
  clearWorkspaceKeys();
  vi.mocked(openHomeFresh).mockClear();
  vi.stubGlobal("fetch", answerFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a tab, when another tab signs out", () => {
  it("leaves where it shows the account, also with no key, as Connections has none", async () => {
    openTab({ isForAccount: true });

    await signOutInAnotherTab();

    expect(openHomeFresh).toHaveBeenCalled();
  });

  it("leaves where it holds a key and does not show the account, as an error page", async () => {
    openTab({ isForAccount: false });
    await readWorkspaceKey("1001");

    await signOutInAnotherTab();

    expect(openHomeFresh).toHaveBeenCalled();
    expect(clearWorkspaceKeys()).toBe(false);
  });

  it("stays where it is for a visitor, whose designs are not the account's", async () => {
    openTab({ isForAccount: false });

    await signOutInAnotherTab();

    expect(openHomeFresh).not.toHaveBeenCalled();
  });
});
