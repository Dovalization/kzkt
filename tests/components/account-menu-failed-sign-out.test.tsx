import { Component, type ReactNode } from "react";

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signOutOfAccount } from "@/app/actions";
import { AccountMenu } from "@/components/auth/account-menu";
import { openHomeFresh } from "@/components/auth/open-home-fresh";
import { readRecentDesigns, writeRecentDesign } from "@/workspace/storage/recent";

vi.mock("@/app/actions", () => ({ signOutOfAccount: vi.fn() }));
vi.mock("@/components/auth/open-home-fresh", () => ({ openHomeFresh: vi.fn() }));

const SIGNED_IN = { user: { name: "Ada" }, expires: "2027-01-01T00:00:00.000Z" };

/** Where a page shows an error, as the error page does. */
class PageBoundary extends Component<{ children: ReactNode }, { message?: string }> {
  override state: { message?: string } = {};
  static getDerivedStateFromError = (error: Error) => ({ message: error.message });
  override render() {
    return this.state.message ?? this.props.children;
  }
}

/** What the other tabs of this browser hear. A message arrives in a later task. */
const listenAsOtherTab = () => {
  const channel = new BroadcastChannel("kzkt-sign-out");
  const heard = vi.fn();
  channel.onmessage = heard;
  const readHeardCount = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    channel.close();
    return heard.mock.calls.length;
  };
  return { readHeardCount };
};

/** A sign-out whose request fails, with `answer` for the question about the session. */
const signOutAndFail = async (answer: typeof fetch) => {
  vi.mocked(signOutOfAccount).mockRejectedValueOnce(new Error("The answer was lost"));
  const askServer = vi.fn<typeof fetch>(answer);
  vi.stubGlobal("fetch", askServer);
  writeRecentDesign("ada", "local-a", "checkout", 1);
  const otherTab = listenAsOtherTab();
  const user = userEvent.setup();
  render(
    <PageBoundary>
      <AccountMenu name="Ada" email="ada@example.test" image={null} workspaceId="ada" />
    </PageBoundary>,
  );

  await user.click(screen.getByRole("button", { name: /^Account:/ }));
  await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
  return { otherTab, askServer };
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(openHomeFresh).mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The last case leaves the page, which takes no press after it, so it stays last. */
describe("a sign-out from the account menu whose request fails", () => {
  it("stays with the error and tells no tab, where the session is still there", async () => {
    const { otherTab, askServer } = await signOutAndFail(() =>
      Promise.resolve(Response.json(SIGNED_IN)),
    );

    expect(await screen.findByText("The answer was lost")).toBeInTheDocument();
    expect(await otherTab.readHeardCount()).toBe(0);
    expect(openHomeFresh).not.toHaveBeenCalled();
    expect(readRecentDesigns("ada", 1)).toEqual([]);
    expect(askServer).toHaveBeenCalledTimes(1);
  });

  it("stays with the error and tells no tab, where the question gets no answer either", async () => {
    const { otherTab } = await signOutAndFail(() => Promise.reject(new TypeError("offline")));

    expect(await screen.findByText("The answer was lost")).toBeInTheDocument();
    expect(await otherTab.readHeardCount()).toBe(0);
    expect(openHomeFresh).not.toHaveBeenCalled();
  });

  it("does not wait for ever for that answer", async () => {
    const limit = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    const { otherTab, askServer } = await signOutAndFail(
      (_address, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new TypeError("too late")));
        }),
    );
    await waitFor(() => {
      expect(askServer).toHaveBeenCalled();
    });

    limit.abort();

    expect(await screen.findByText("The answer was lost")).toBeInTheDocument();
    expect(await otherTab.readHeardCount()).toBe(0);
  });

  it("is done where the session is gone: it tells the tabs and loads the start page", async () => {
    const { otherTab } = await signOutAndFail(() => Promise.resolve(Response.json(null)));

    await waitFor(() => {
      expect(openHomeFresh).toHaveBeenCalledTimes(1);
    });
    expect(await otherTab.readHeardCount()).toBe(1);
    expect(screen.queryByText("The answer was lost")).toBeNull();
    expect(readRecentDesigns("ada", 1)).toEqual([]);
  });
});
