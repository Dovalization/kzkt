import "fake-indexeddb/auto";

import { Component, type ReactNode } from "react";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { signOutOfAccount } from "@/app/actions";
import { AccountMenu } from "@/components/auth/account-menu";
import { openHomeFresh } from "@/components/auth/open-home-fresh";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";
import { readWorkspaceKey } from "@/workspace/storage/workspace-key";

vi.unmock("@/workspace/storage/workspace-key");
vi.mock("@/app/actions", () => ({ signOutOfAccount: vi.fn(() => Promise.resolve()) }));
vi.mock("@/components/auth/open-home-fresh", () => ({ openHomeFresh: vi.fn() }));

const KEY = Buffer.from(new Uint8Array(32).fill(9)).toString("base64url");

/** Where a page shows an error, as the error page does. */
class PageBoundary extends Component<{ children: ReactNode }, { message?: string }> {
  override state: { message?: string } = {};
  static getDerivedStateFromError = (error: Error) => ({ message: error.message });
  override render() {
    return this.state.message ?? this.props.children;
  }
}

describe("signing out from the account menu", () => {
  it("does not leave where the server cannot be reached", async () => {
    vi.mocked(signOutOfAccount).mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    const { unmount } = render(
      <PageBoundary>
        <AccountMenu name="Ada" email="ada@example.test" image={null} workspaceId="ada" />
      </PageBoundary>,
    );

    await user.click(screen.getByRole("button", { name: /^Account:/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));

    expect(await screen.findByText("offline")).toBeInTheDocument();
    expect(openHomeFresh).not.toHaveBeenCalled();
    unmount();
    vi.restoreAllMocks();
  });

  it("leaves a page that stays able to ask for the key again, and to save", async () => {
    vi.mocked(signOutOfAccount).mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchKey = vi.fn<typeof fetch>(() =>
      Promise.resolve(Response.json({ workspaceId: "ada", key: KEY })),
    );
    vi.stubGlobal("fetch", fetchKey);
    await readWorkspaceKey("ada");
    const user = userEvent.setup();
    const { unmount } = render(
      <PageBoundary>
        <AccountMenu name="Ada" email="ada@example.test" image={null} workspaceId="ada" />
      </PageBoundary>,
    );

    await user.click(screen.getByRole("button", { name: /^Account:/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    await screen.findByText("offline");

    await initRepository("ada", "local-a");
    await writeFile("ada", "local-a", "checkout.design.yaml", "title: Checkout\n");
    expect(await readFile("ada", "local-a", "checkout.design.yaml")).toBe("title: Checkout\n");
    expect(fetchKey).toHaveBeenCalledTimes(2);
    unmount();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    vi.mocked(signOutOfAccount).mockClear();
    vi.mocked(openHomeFresh).mockClear();
  });

  it("loads the start page afresh once the session has ended, as the other tabs do", async () => {
    // A client navigation kept this tab's open store and its index of the account's designs.
    const user = userEvent.setup();
    render(<AccountMenu name="Ada" email="ada@example.test" image={null} workspaceId="ada" />);

    await user.click(screen.getByRole("button", { name: /^Account:/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));

    await waitFor(() => {
      expect(openHomeFresh).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(signOutOfAccount).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(openHomeFresh).mock.invocationCallOrder[0] ?? 0,
    );
  });
});
