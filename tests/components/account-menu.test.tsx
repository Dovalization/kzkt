import { Component, type ReactNode } from "react";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { signOutOfAccount } from "@/app/actions";
import { AccountMenu } from "@/components/auth/account-menu";
import { openHomeFresh } from "@/components/auth/open-home-fresh";

vi.mock("@/app/actions", () => ({ signOutOfAccount: vi.fn(() => Promise.resolve()) }));
vi.mock("@/components/auth/open-home-fresh", () => ({ openHomeFresh: vi.fn() }));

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
