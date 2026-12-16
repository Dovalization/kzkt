import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";

import { render, screen } from "@testing-library/react";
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
    expect(screen.queryByText(/last value you changed/)).toBeNull();
    expect(screen.queryByText(/was not found on the server/)).toBeNull();
    expect(requestReloadForUpdate).toHaveBeenCalledTimes(1);
  });

  it("says that KZKT was updated, with Reload, when the reload is refused", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    claimReloadInThisPage.mockReturnValueOnce(false);
    render(<ErrorPage error={staleActionError()} unstable_retry={retry} reset={retry} />);

    expect(screen.getByRole("heading", { name: "KZKT was updated" })).toBeTruthy();
    expect(
      screen.getByText(/updated while this page was open\. Reload to continue\./),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload the page" })).toBeTruthy();
    expect(screen.queryByText(/last value you changed/)).toBeNull();
    expect(requestReloadForUpdate).not.toHaveBeenCalled();
  });

  it("keeps its general copy for any other error, and does not reload", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<ErrorPage error={new Error("boom")} unstable_retry={retry} reset={retry} />);

    expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeTruthy();
    expect(screen.getByText(/last value you changed/)).toBeTruthy();
    expect(claimReloadInThisPage).not.toHaveBeenCalled();
    expect(requestReloadForUpdate).not.toHaveBeenCalled();
  });
});
