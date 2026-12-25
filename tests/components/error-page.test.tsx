import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as Navigation from "next/navigation";

const { claimReloadInThisPage, requestReloadForUpdate } = vi.hoisted(() => ({
  claimReloadInThisPage: vi.fn(() => true),
  requestReloadForUpdate: vi.fn(() => Promise.resolve()),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof Navigation>()),
  usePathname: () => "/designs/local/public/checkout",
  useRouter: () => ({ back: vi.fn() }),
}));
vi.mock("@/shared/infra/app-update", () => ({ claimReloadInThisPage, requestReloadForUpdate }));

import ErrorPage from "@/app/error";

const retry = () => {};
const staleActionError = () =>
  new UnrecognizedActionError('Server Action "0081" was not found on the server.');

afterEach(() => {
  claimReloadInThisPage.mockClear();
  requestReloadForUpdate.mockClear();
});

describe("the error page", () => {
  it("shows only a quiet line while it reloads for a Server Action from an earlier deployment", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    claimReloadInThisPage.mockReturnValueOnce(true);
    render(<ErrorPage error={staleActionError()} unstable_retry={retry} reset={retry} />);

    expect(screen.getByRole("status").textContent).toBe("Reloading…");
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByText(/was not found on the server/)).toBeNull();
    expect(requestReloadForUpdate).toHaveBeenCalledTimes(1);
  });

  it("says that there is a new version, with Reload, when the reload is refused", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    claimReloadInThisPage.mockReturnValueOnce(false);
    render(<ErrorPage error={staleActionError()} unstable_retry={retry} reset={retry} />);

    expect(screen.getByRole("heading", { name: "There is a new version" })).toBeTruthy();
    expect(screen.getByText("Reload the page to continue.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Report it" })).toBeNull();
    expect(requestReloadForUpdate).not.toHaveBeenCalled();
  });

  it("reports an error with no message of it, because a message can hold a name", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(
      <ErrorPage error={new TypeError("no node boom")} unstable_retry={retry} reset={retry} />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Report it" }));

    const address = String(open.mock.calls[0]?.[0]);
    expect(address).toContain("/issues/new?");
    expect(address).toContain("TypeError");
    expect(address).not.toMatch(/boom|checkout/);
  });

  it("gives the reference of an error on the server, and not Next's words for it", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(new Error("The specific message is omitted."), { digest: "42" });
    render(<ErrorPage error={error} unstable_retry={retry} reset={retry} />);

    expect(screen.getByText("Server error")).toBeTruthy();
    expect(screen.getByText("Reference: 42")).toBeTruthy();
    expect(screen.queryByText(/omitted/)).toBeNull();
  });

  it("shows the message of any other error, and does not reload", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<ErrorPage error={new Error("boom")} unstable_retry={retry} reset={retry} />);

    expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeTruthy();
    expect(screen.getByText("Your edits are saved as you make them.")).toBeTruthy();
    expect(screen.getByText("boom")).toBeTruthy();
    expect(claimReloadInThisPage).not.toHaveBeenCalled();
    expect(requestReloadForUpdate).not.toHaveBeenCalled();
  });
});
